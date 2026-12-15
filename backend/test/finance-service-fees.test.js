import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initFinanceDb} from '../src/finance-db.js';
import {importBank,createMovement,reconcile} from '../src/finance-service.js';
import {applyServiceFee,servicePaymentKind,applyRecordedServiceFees} from '../src/finance-service-fees.js';
import {applyTransferFee} from '../src/finance-transfer-fees.js';
import {recordedAccountBalance} from '../src/finance-check-ledger.js';
const owner={role:'owner',username:'marlon',business_ids:['personal','marjorie'],unit_ids:[]};
function fixture(t){
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-16T12:00:00Z')});
 const db=new Database(':memory:');initFinanceDb(db);t.after(()=>db.close());
 const account=Number(db.prepare("INSERT INTO finance_accounts(bank,name,kind,last_four,opening_cents,opening_date) VALUES ('Produbanco','Personal','bank','2542',100000,'2026-01-01')").run().lastInsertRowid);
 const row={day:'2026-12-15',occurred_at:'2026-12-15T15:00:00Z',amount_cents:-5000,reference:'PAGO-1',description:'Pago de servicio IESS',external_id:'pago1'};
 const post=(rows,source='bank-email')=>importBank(db,owner,{account_id:account,source_system:source,rows});
 const balance=()=>recordedAccountBalance(db,db.prepare('SELECT * FROM finance_accounts WHERE id=?').get(account));
 return {db,account,row,post,balance};
}
test('IESS principal and 31-cent fee debit once from effective day; retries and proof reuse fee',t=>{
 const f=fixture(t),id=f.post([f.row]).transaction_ids[0];
 assert.equal(f.balance(),94969);f.post([f.row]);
 applyServiceFee(f.db,owner,id,{kind:'iess',business_id:'personal'});
 applyServiceFee(f.db,owner,id,{kind:'iess',business_id:'personal'});
 assert.equal(f.balance(),94969);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_service_fees').get().n,1);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM finance_movements WHERE category='Comisiones bancarias'").get().n,1);
 assert.equal(applyTransferFee(f.db,owner,id,{destination_bank:'Pichincha'}),null);
});
test('services classification on reconciled expense charges the bank but a pending expense cannot',t=>{
 const f=fixture(t),m=createMovement(f.db,owner,{business_id:'personal',kind:'expense',day:f.row.day,amount_cents:5000,category:'Luz',counterparty:'Empresa eléctrica',description:'Planilla diciembre',account_id:f.account});
 assert.equal(f.balance(),100000);
 const id=f.post([{...f.row,description:'Pago confirmado'}]).transaction_ids[0];assert.equal(f.balance(),95000);
 f.db.prepare("UPDATE finance_movements SET status='reported' WHERE id=?").run(m.id);
 reconcile(f.db,owner,{movement_id:m.id,bank_transaction_id:id,amount_cents:5000});assert.equal(f.balance(),94969);
});
test('before effective day, bank credits, wallets and ordinary suppliers do not receive service fee',t=>{
 const f=fixture(t);f.post([{...f.row,day:'2026-12-14',occurred_at:'2026-12-14T15:00:00Z'}]);assert.equal(f.balance(),95000);
 f.post([{...f.row,external_id:'credit',amount_cents:5000}]);assert.equal(f.balance(),100000);
 f.post([{...f.row,external_id:'supplier',description:'Compra materiales'}]);assert.equal(f.balance(),95000);
 f.db.prepare("UPDATE finance_accounts SET kind='wallet' WHERE id=?").run(f.account);
 f.post([{...f.row,external_id:'wallet'}]);assert.equal(f.balance(),90000);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_service_fees').get().n,0);
 assert.equal(servicePaymentKind({category:'Arriendo',description:'Servicio de mantenimiento'}),null);
 assert.equal(servicePaymentKind({description:'Pago de servicios profesionales abogado'}),null);
 assert.equal(servicePaymentKind({description:'Pago de servicio CNT'}),'basic-service');
});
for(const order of ['before','batch','after'])test('explicit bank fee '+order+' principal does not add another 31 cents',t=>{
 const f=fixture(t),fee={...f.row,amount_cents:-31,description:'Comisión pago IESS',external_id:'fee1'};
 if(order==='before'){f.post([fee]);f.post([f.row]);}
 if(order==='batch')f.post([f.row,fee]);
 if(order==='after'){f.post([f.row]);f.post([fee]);}
 assert.equal(f.balance(),94969);f.post([fee],'bank-notification');assert.equal(f.balance(),94969);
 assert.equal(f.db.prepare('SELECT estimated FROM finance_service_fees').get().estimated,0);
});
test('later split commission and IVA corroborate one total, not extra debits',t=>{
 const f=fixture(t);f.post([f.row]);
 f.post([{...f.row,external_id:'base',amount_cents:-27,description:'Comisión de servicio'},{...f.row,external_id:'tax',amount_cents:-4,description:'IVA cobrado'}]);
 assert.equal(f.balance(),94969);assert.equal(f.db.prepare('SELECT estimated FROM finance_service_fees').get().estimated,0);
});
for(const first of ['base','both'])test('split bank fee arrives before principal: '+first,t=>{
 const f=fixture(t),base={...f.row,external_id:'base-first',amount_cents:-27,description:'Comisión de servicio'},tax={...f.row,external_id:'tax-first',amount_cents:-4,description:'IVA cobrado'};
 f.post(first==='both'?[base,tax]:[base]);const id=f.post([f.row]).transaction_ids[0];
 applyServiceFee(f.db,owner,id,{kind:'iess',business_id:'personal'});assert.equal(f.balance(),94969);
 f.post([tax]);assert.equal(f.balance(),94969);
 assert.equal(f.db.prepare('SELECT estimated FROM finance_service_fees').get().estimated,0);
 assert.equal(f.db.prepare("SELECT SUM(amount_cents) total FROM finance_movements WHERE category='Comisiones bancarias'").get().total,31);
});
test('two equal service payments each get one fee; contradictory references stay separate',t=>{
 const f=fixture(t);f.post([f.row,{...f.row,external_id:'pago2',reference:'PAGO-2'}]);assert.equal(f.balance(),89938);
 f.post([{...f.row,external_id:'fee2',reference:'PAGO-2',amount_cents:-31,description:'Comisión de servicio'}]);assert.equal(f.balance(),89938);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_service_fees WHERE estimated=0').get().n,1);
});
test('late classification retains principal timestamp across manual balance checkpoint',t=>{
 const f=fixture(t),id=f.post([{...f.row,description:'Pago confirmado'}]).transaction_ids[0];
 f.db.prepare('INSERT INTO finance_balance_checkpoints(account_id,as_of_at,balance_cents,created_by,source_hash,created_at) VALUES (?,?,?,?,?,?)').run(f.account,'2026-12-15T16:00:00Z',95000,'marlon','test-checkpoint','2026-12-15T16:00:00Z');
 applyServiceFee(f.db,owner,id,{kind:'iess'});assert.equal(f.balance(),95000);
 const fee=f.db.prepare("SELECT occurred_at FROM finance_bank_transactions WHERE import_source='service-fee'").get();assert.equal(fee.occurred_at,'2026-12-15T15:00:00.000Z');
});
test('startup catches already settled services from effective date once, preserving old payments',t=>{
 const f=fixture(t);
 f.post([{...f.row,description:'Pago registrado'},{...f.row,external_id:'old',day:'2026-12-14',description:'Pago IESS'}]);
 f.db.prepare("UPDATE finance_bank_transactions SET description='Pago IESS' WHERE day='2026-12-15'").run();
 assert.equal(applyRecordedServiceFees(f.db).applied,1);assert.equal(applyRecordedServiceFees(f.db).applied,0);
 assert.equal(f.balance(),89969);
});
