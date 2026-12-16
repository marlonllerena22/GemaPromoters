import {decryptDocument,encryptDocument} from './finance-ai.js';
import {effectiveMember} from './finance-profile-access.js';
import {privateSetting,putPrivateSetting} from './finance-operations.js';
import {saveCheck} from './finance-funding.js';
import {declareCheck,recordedAccountBalance} from './finance-check-ledger.js';
import crypto from 'node:crypto';

export function registerPaidChecks(db,job,now=new Date()){
 if(job.kind!=='paid-check-batch-v1'||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<+now||Date.parse(job.expires_at)>+now+2*3600000||job.debit_balance!==true||!Array.isArray(job.checks)||!job.checks.length||job.checks.length>20)throw new Error('Invalid paid checks batch');
 const numbers=job.checks.map(c=>String(c.number).replace(/^0+(?=\d)/,''));if(new Set(numbers).size!==numbers.length)throw new Error('Duplicate check in batch');
 const key='paid-check-batch:'+job.id,previous=privateSetting(db,key);if(previous)return {...previous,duplicate:true};
 return db.transaction(()=>{
  const results=job.checks.map(c=>registerPaidCheck(db,{kind:'paid-check-registration-v1',id:crypto.randomUUID(),owner:job.owner,expires_at:job.expires_at,account_id:job.account_id,account_suffix:job.account_suffix,debit_balance:true,number:c.number,payee:c.payee,amount_cents:c.amount_cents,due_day:c.due_day},now));
  const result={checks:results.map(r=>r.check),balance_before_cents:results[0].balance_before_cents,balance_after_cents:results.at(-1).balance_after_cents,delta_cents:results.reduce((n,r)=>n+r.delta_cents,0),completed_at:now.toISOString()};
  putPrivateSetting(db,key,result);return result;
 })();
}

// Adds only missing checks from an owner-reviewed list. Existing records and
// balances stay untouched; a red mark on a paper sheet is not a bank debit.
export function registerMissingChecks(db,job,now=new Date()){
 if(job.kind!=='missing-check-registration-v1'||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<+now||Date.parse(job.expires_at)>+now+2*3600000||job.debit_balance!==false||!Array.isArray(job.checks)||!job.checks.length||job.checks.length>100)throw new Error('Invalid missing checks job');
 const numbers=job.checks.map(c=>String(c.number).replace(/^0+(?=\d)/,''));
 if(numbers.some(n=>!/^\d{1,20}$/.test(n))||new Set(numbers).size!==numbers.length)throw new Error('Duplicate or invalid check numbers');
 const key='missing-check-registration:'+job.id,previous=privateSetting(db,key);if(previous)return {...previous,duplicate:true};
 return db.transaction(()=>{
  const owner=db.prepare("SELECT * FROM finance_members WHERE username=? AND role='owner' AND active=1").get(job.owner);
  const account=db.prepare('SELECT * FROM finance_accounts WHERE id=? AND active=1').get(job.account_id);
  if(!owner||!account||!/guayaquil/i.test(account.bank)||!/corriente/i.test(account.name)||account.last_four!==job.account_suffix)throw new Error('Check account mismatch');
  const user=effectiveMember(db,owner),before=recordedAccountBalance(db,account),added=[],existing=[],conflicts=[];
  for(const [index,input] of job.checks.entries()){
   const number=numbers[index],matches=db.prepare("SELECT * FROM finance_checks WHERE account_id=? AND ltrim(number,'0')=ltrim(?,'0')").all(account.id,number);
   if(matches.length){
    const c=matches[0];
    if(matches.length!==1||c.amount_cents!==input.amount_cents||c.due_day!==input.due_day||c.payee!==input.payee)conflicts.push({number,reason:'Existing details differ; unchanged'});
    else existing.push({number,status:c.status});
    continue;
   }
   // Do not accept status, clearing fields or balance instructions from a job.
   const c=saveCheck(db,user,{account_id:account.id,number,payee:input.payee,amount_cents:input.amount_cents,due_day:input.due_day});
   added.push({id:c.id,number:c.number,payee:c.payee,due_day:c.due_day,amount_cents:c.amount_cents,status:c.status});
  }
  const after=recordedAccountBalance(db,account);if(after!==before)throw new Error('Unexpected balance change');
  const result={added,existing,conflicts,balance_before_cents:before,balance_after_cents:after,delta_cents:0,completed_at:now.toISOString()};
  putPrivateSetting(db,key,result);return result;
 })();
}

// An owner-approved registration through the same validated check workflow as the UI.
export function registerPaidCheck(db,job,now=new Date()){
 if(job.kind!=='paid-check-registration-v1'||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<+now||Date.parse(job.expires_at)>+now+2*3600000||job.debit_balance!==true)throw new Error('Invalid paid check job');
 const key='paid-check-registration:'+job.id,previous=privateSetting(db,key);if(previous)return {...previous,duplicate:true};
 return db.transaction(()=>{
  const owner=db.prepare("SELECT * FROM finance_members WHERE username=? AND role='owner' AND active=1").get(job.owner);if(!owner)throw new Error('Owner not found');
  const user=effectiveMember(db,owner),account=db.prepare("SELECT * FROM finance_accounts WHERE id=? AND active=1").get(job.account_id);
  if(!account||!/guayaquil/i.test(account.bank)||!/corriente/i.test(account.name)||account.last_four!==job.account_suffix)throw new Error('Check account mismatch');
  const before=recordedAccountBalance(db,account),existing=db.prepare('SELECT * FROM finance_checks WHERE account_id=? AND number=?').get(account.id,String(job.number));
  if(existing&&(existing.payee!==job.payee||existing.amount_cents!==job.amount_cents||existing.due_day!==job.due_day||existing.needs_review))throw new Error('Check already exists with different details');
  const check=existing||saveCheck(db,user,{account_id:account.id,number:job.number,payee:job.payee,amount_cents:job.amount_cents,due_day:job.due_day});
  if(check.status!=='cleared')declareCheck(db,user,check.id,{cleared:true,version:check.version,request_key:job.id});
  const updated=db.prepare('SELECT * FROM finance_checks WHERE id=?').get(check.id),after=recordedAccountBalance(db,account);
  const result={check:updated,balance_before_cents:before,balance_after_cents:after,delta_cents:after-before,existing:Boolean(existing)};
  putPrivateSetting(db,key,{...result,completed_at:now.toISOString()});return result;
 })();
}
export function applyPrivatePaidCheck(db,payload=process.env.FINANCE_PAID_CHECK_JOB){
 if(!payload)return null;
 try{const job=JSON.parse(decryptDocument(Buffer.from(payload,'base64')).toString()),result=job.kind==='missing-check-registration-v1'?registerMissingChecks(db,job):job.kind==='paid-check-batch-v1'?registerPaidChecks(db,job):registerPaidCheck(db,job);console.info('[finance] Paid check result '+job.id+'|'+encryptDocument(Buffer.from(JSON.stringify(result))).toString('base64'));return result;}
 catch{console.error('[finance] Paid check registration stopped: review encrypted job and existing check');return {failed:true};}
}
