import crypto from 'node:crypto';
import {audit,financeDay} from './finance-db.js';
import {createMovement,reconcile,fail} from './finance-service.js';

// User-confirmed total charge, effective in Ecuador on this day. Not a tariff lookup.
export const SERVICE_FEE_START='2026-12-15';
export const SERVICE_FEE_CENTS=31;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function servicePaymentKind({request_kind,category,description,counterparty}={}){
 const cat=norm(category).trim(),body=norm([description,counterparty].filter(Boolean).join(' '));
 if(request_kind==='iess'||cat==='iess'||/\biess\b|instituto ecuatoriano de seguridad social/.test(body))return 'iess';
 if(['servicios basicos','luz','agua','internet','telefono','telefonia','alarmas'].includes(cat))return 'basic-service';
 if(/\bpago\s+(?:de\s+)?(?:servicios basicos\b|luz\b|agua\b|energia electrica\b|telefono\b|internet\b)/.test(body))return 'basic-service';
 if(/\b(?:cnel|eeq|epmaps|interagua|cnt|netlife|starlink)\b|empresa electrica/.test(body)&&/\bpago\b|pagaste|debit/.test(body))return 'basic-service';
 return null;
}
const feeText=row=>/comision|tarifa|cargo por servicio|iva cobrado/.test(norm(row.description));
export function serviceFeeEvidenceDescription(p){
 const body=norm([p.title,p.subject,p.body].filter(Boolean).join(' '));
 if(![31,27,4].includes(p.amount_cents)||!/comision|iva cobrado/.test(body))return null;
 return p.amount_cents===4?'IVA cobrado de comisión de servicio':'Comisión de servicio';
}
function samePayment(row,parent){
 const ref=String(row.reference||'');
 if(ref&&parent.reference&&(ref===parent.reference||ref===parent.reference+'-SERVICE-FEE'))return true;
 // Conflicting references must not be joined merely because they are near in time.
 if(ref&&parent.reference)return false;
 return Boolean(row.occurred_at&&parent.occurred_at&&Math.abs(Date.parse(row.occurred_at)-Date.parse(parent.occurred_at))<=120000);
}
function allocateFee(db,user,fee,parent,options){
 if(!fee.bank_transaction_id||!options.business_id)return;
 const parts=db.prepare('SELECT b.id,b.amount_cents FROM finance_service_fee_parts p JOIN finance_bank_transactions b ON b.id=p.bank_transaction_id WHERE p.fee_id=?').all(fee.principal_bank_id);
 // Existing bank expenses remain the accounting representation of their parts.
 const free=parts.filter(p=>!db.prepare('SELECT 1 FROM finance_allocations WHERE bank_transaction_id=?').get(p.id));
 if(!free.length)return;
 const total=free.reduce((n,p)=>n-p.amount_cents,0);
 const movement=createMovement(db,user,{business_id:options.business_id,unit_id:options.unit_id||null,kind:'expense',amount_cents:total,day:parent.day,category:'Comisiones bancarias',counterparty:parent.bank,description:'Comisión de pago '+(fee.kind==='iess'?'IESS':'de servicios básicos'),account_id:parent.account_id,allow_cross_account:true,reference:parent.reference+'-SERVICE-FEE',payment_method:'transfer'});
 db.prepare("UPDATE finance_movements SET status='reported' WHERE id=?").run(movement.id);
 for(const part of free)reconcile(db,user,{movement_id:movement.id,bank_transaction_id:part.id,amount_cents:-part.amount_cents});
}
export function applyServiceFee(db,user,parentId,options={}){
 const parent=db.prepare('SELECT b.*,a.bank,a.kind account_kind FROM finance_bank_transactions b JOIN finance_accounts a ON a.id=b.account_id WHERE b.id=?').get(parentId);
 if(!parent||parent.amount_cents>=0||parent.day<SERVICE_FEE_START||parent.account_kind!=='bank'||feeText(parent))return null;
 const kind=options.kind||servicePaymentKind(parent);
 if(!['iess','basic-service'].includes(kind))return null;
 return db.transaction(()=>{
  let fee=db.prepare('SELECT * FROM finance_service_fees WHERE principal_bank_id=?').get(parentId);
  if(fee){allocateFee(db,user,fee,parent,options);return fee;}
  if(db.prepare('SELECT 1 FROM finance_transfer_fees WHERE principal_bank_id=?').get(parentId))fail('Este pago ya tiene una comisión interbancaria; revisa su clasificación antes de agregar otra',409);
  const amount=SERVICE_FEE_CENTS;
  // A bank line may arrive before the principal or be in the same statement batch.
  const existing=db.prepare('SELECT b.* FROM finance_bank_transactions b WHERE account_id=? AND day=? AND amount_cents IN (-31,-27,-4) AND id<>? AND NOT EXISTS(SELECT 1 FROM finance_service_fee_parts f WHERE f.bank_transaction_id=b.id)').all(parent.account_id,parent.day,parent.id).filter(b=>feeText(b)&&samePayment(b,parent)&&(-b.amount_cents!==4||/iva/.test(norm(b.description))));
  const recorded=existing.reduce((n,b)=>n-b.amount_cents,0);
  if(recorded>amount||new Set(existing.map(b=>b.amount_cents)).size!==existing.length)fail('Hay varias comisiones de servicio posibles para este pago',409);
  const parts=existing.map(b=>b.id);
  if(recorded<amount){
   const key='service-fee:'+parentId;
   parts.push(Number(db.prepare('INSERT INTO finance_bank_transactions(account_id,day,amount_cents,reference,description,fingerprint,batch_id,created_by,import_source,occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(parent.account_id,parent.day,-(amount-recorded),parent.reference?parent.reference+'-SERVICE-FEE':'','Comisión de pago '+(kind==='iess'?'IESS':'de servicios básicos')+' · calculada',crypto.createHash('sha256').update(key).digest('hex'),key,user.username,'service-fee',parent.occurred_at).lastInsertRowid));
  }
  db.prepare('INSERT INTO finance_service_fees(principal_bank_id,bank_transaction_id,amount_cents,estimated,kind,created_at) VALUES (?,?,?,?,?,?)').run(parentId,parts[0],amount,recorded===amount?0:1,kind,new Date().toISOString());
  for(const id of parts)db.prepare('INSERT INTO finance_service_fee_parts(fee_id,bank_transaction_id) VALUES (?,?)').run(parentId,id);
  for(const b of existing)db.prepare('INSERT INTO finance_service_fee_evidence(fee_id,identity,component,amount_cents) VALUES (?,?,?,?)').run(parentId,'bank:'+b.id,b.amount_cents===-31?'total':b.amount_cents===-27?'base':'tax',-b.amount_cents);
  fee=db.prepare('SELECT * FROM finance_service_fees WHERE principal_bank_id=?').get(parentId);
  allocateFee(db,user,fee,parent,options);
  audit(db,user.username,'service.fee_recorded','bank_transaction',parentId,null,fee,options.business_id||null);
  return fee;
 })();
}

// Later notifications/mail/statement lines corroborate the one existing debit.
export function matchServiceFeeEvidence(db,row,source){
 if(source==='assistant'||row.day<SERVICE_FEE_START||row.amount_cents>=0||!feeText(row))return null;
 const value=-row.amount_cents,desc=norm(row.description);
 const component=value===31?'total':value===4&&/iva/.test(desc)?'tax':value===27&&/comision/.test(desc)?'base':null;
 if(!component)return null;
 const candidates=db.prepare('SELECT f.*,p.reference,p.occurred_at FROM finance_service_fees f JOIN finance_bank_transactions p ON p.id=f.principal_bank_id WHERE p.account_id=? AND p.day=?').all(row.account_id,row.day).filter(f=>samePayment(row,f));
 if(candidates.length>1)fail('Hay varias comisiones de servicio posibles; falta identificar el pago',409);
 if(!candidates.length)return null;
 const fee=candidates[0],identity=source+':'+(row.external_id||JSON.stringify([row.day,row.reference,row.amount_cents,desc]));
 db.prepare('INSERT OR IGNORE INTO finance_service_fee_evidence(fee_id,identity,component,amount_cents) VALUES (?,?,?,?)').run(fee.principal_bank_id,identity,component,value);
 const parts=db.prepare('SELECT DISTINCT component FROM finance_service_fee_evidence WHERE fee_id=?').all(fee.principal_bank_id).map(x=>x.component);
 if(parts.includes('total')||(parts.includes('base')&&parts.includes('tax')))db.prepare('UPDATE finance_service_fees SET estimated=0 WHERE principal_bank_id=?').run(fee.principal_bank_id);
 return db.prepare('SELECT * FROM finance_bank_transactions WHERE id=?').get(fee.bank_transaction_id);
}

// Catch already-settled payments from the effective date, without inventing
// movements from pending requests. Original bank times preserve manual balances.
export function applyRecordedServiceFees(db){
 const user={role:'owner',username:'system:service-fees',business_ids:['personal','producalza','marjorie','gemashow'],unit_ids:[]};
 const rows=db.prepare("SELECT b.* FROM finance_bank_transactions b WHERE b.day>=? AND b.day<=? AND b.amount_cents<0 AND b.import_source<>'service-fee' AND NOT EXISTS(SELECT 1 FROM finance_service_fees f WHERE f.principal_bank_id=b.id) ORDER BY b.id LIMIT 1000").all(SERVICE_FEE_START,financeDay());
 const result={applied:0,needs_review:[]};
 for(const bank of rows){
  const movements=db.prepare("SELECT m.* FROM finance_allocations a JOIN finance_movements m ON m.id=a.movement_id WHERE a.bank_transaction_id=? AND m.kind='expense' AND m.status='reconciled'").all(bank.id);
  const movement=movements.find(m=>servicePaymentKind(m)),kind=servicePaymentKind(movement||bank);
  if(!kind)continue;
  try{if(applyServiceFee(db,user,bank.id,{kind,business_id:movement?.business_id||null,unit_id:movement?.unit_id||null}))result.applied++;}catch{result.needs_review.push(bank.id);}
 }
 return result;
}
