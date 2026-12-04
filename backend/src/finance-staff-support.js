import {decryptDocument,encryptDocument} from './finance-ai.js';
import {audit,financeDay,passwordHash,validateFinancePassword} from './finance-db.js';
import {effectiveMember} from './finance-profile-access.js';
import {staffNames,YAJAIRA_UNITS} from '../../shared/finance-access.mjs';
import {privateSetting,putPrivateSetting} from './finance-operations.js';
import {setScheduledArrivals,correctEmployeeArrival} from './finance-staff-clock.js';

// Owner-authorized onboarding, delivered encrypted through hosting. Creates only
// the requested new collector; never changes an existing account or its password.
export function provisionYajaira(db,job,now=new Date()){
 if(job.kind!=='yajaira-onboarding-v1'||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<+now||Date.parse(job.expires_at)>+now+2*3600000)throw new Error('Invalid onboarding job');
 const key='staff-onboarding:'+job.id,previous=privateSetting(db,key);if(previous)return {...previous,duplicate:true};
 const password=validateFinancePassword(job.password);
 return db.transaction(()=>{
  const owner=db.prepare("SELECT * FROM finance_members WHERE username=? AND role='owner' AND active=1").get(job.owner);
  if(!owner||job.owner!=='marlon'||db.prepare("SELECT 1 FROM finance_members WHERE username='yajaira'").get())throw new Error('Onboarding needs access review');
  const row=db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids,work_view) VALUES ('Yajaira','yajaira',?,'collector',?,?,0)").run(passwordHash(password),JSON.stringify(['marjorie']),JSON.stringify(YAJAIRA_UNITS));
  const result={id:Number(row.lastInsertRowid),username:'yajaira',role:'collector',unit_ids:YAJAIRA_UNITS,completed_at:now.toISOString()};
  audit(db,owner.username,'member.created','member',result.id,null,{name:'Yajaira',role:'collector',business_ids:['marjorie'],unit_ids:YAJAIRA_UNITS,temporary_password:true},'marjorie');
  putPrivateSetting(db,key,result);return result;
 })();
}
export function applyPrivateStaffOnboarding(db,payload=process.env.FINANCE_STAFF_ONBOARDING_JOB){
 if(!payload)return null;
 try{const job=JSON.parse(decryptDocument(Buffer.from(payload,'base64')).toString()),result=provisionYajaira(db,job);console.info('[finance] Staff onboarding completed '+result.username+' id='+result.id);return result;}
 catch{console.error('[finance] Staff onboarding stopped: review encrypted job and existing account');return {failed:true};}
}

// Short-lived hosting job for an owner-requested staff credential recovery.
// No public endpoint, no owner recovery, no MFA bypass and no attendance writes.
export function recoverStaffAccess(db,job,now=new Date()){
 if(job.kind!=='staff-access-recovery-v1'||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<+now||Date.parse(job.expires_at)>+now+2*3600000||!staffNames[job.username])throw new Error('Invalid staff recovery job');
 const key='staff-access-recovery:'+job.id,previous=privateSetting(db,key);if(previous)return {...previous.result,duplicate:true};
 // An owner-specified recovery password may exceed the eight-character UI
 // policy. Use the login hasher's 8–256-character bounds without truncation.
 const recoveryHash=passwordHash(job.password);
 return db.transaction(()=>{
  const owner=db.prepare("SELECT * FROM finance_members WHERE username=? AND role='owner' AND active=1").get(job.owner);
  const member=db.prepare('SELECT * FROM finance_members WHERE username=?').get(job.username);
  if(!owner||!member||member.role!=='collector'||member.mfa_enabled||!JSON.parse(member.business_ids).includes('marjorie'))throw new Error('Staff recovery needs access review');
  db.prepare('UPDATE finance_members SET active=1,password_hash=?,password_policy_completed=NULL,password_changed_at=? WHERE id=?').run(recoveryHash,now.toISOString(),member.id);
  db.prepare('DELETE FROM finance_sessions WHERE member_id=?').run(member.id);
  const updated=effectiveMember(db,db.prepare('SELECT * FROM finance_members WHERE id=?').get(member.id));
  const result={username:updated.username,active:updated.active,store_staff:updated.store_staff,request_payments:updated.request_payments,assigned_unit_ids:updated.assigned_unit_ids,password_change_required:updated.password_change_required};
  audit(db,owner.username,'member.staff_access_recovered','member',member.id,{active:member.active},{active:true,temporary_password:true,sessions_revoked:true},'marjorie');
  putPrivateSetting(db,key,{completed_at:now.toISOString(),before:{active:member.active,password_hash:member.password_hash,password_policy_completed:member.password_policy_completed,password_changed_at:member.password_changed_at},result});
  return result;
 })();
}
export function applyPrivateStaffRecovery(db,payload=process.env.FINANCE_STAFF_RECOVERY_JOB){
 if(!payload)return null;
 try{
  const job=JSON.parse(decryptDocument(Buffer.from(payload,'base64')).toString()),result=recoverStaffAccess(db,job);
  const day=financeDay(),staff=db.prepare('SELECT * FROM finance_members').all().filter(m=>staffNames[m.username]).map(m=>{const u=effectiveMember(db,m);return {username:u.username,active:u.active,store_staff:u.store_staff,request_payments:u.request_payments,assigned_unit_ids:u.assigned_unit_ids,shift_off:u.shift_off,password_change_required:u.password_change_required};});
  const checks=db.prepare("SELECT c.* FROM finance_checks c WHERE number=? OR due_day=?").all('186','2026-11-08');
  const accounts=db.prepare("SELECT id,name,bank,last_four,opening_cents,opening_date,verified_at FROM finance_accounts WHERE bank LIKE '%Guayaquil%' AND lower(name) LIKE '%corriente%'").all();
  const attendance=db.prepare('SELECT day,employee,unit_id,data_json FROM finance_staff_clock WHERE day=?').all(day);
  const sealed=encryptDocument(Buffer.from(JSON.stringify({job_id:job.id,result,day,staff,checks,accounts,attendance}))).toString('base64');
  console.info('[finance] Staff recovery result '+job.id+'|'+sealed);
  return result;
 }catch{console.error('[finance] Staff recovery stopped: review encrypted job and staff access');return {failed:true};}
}
export function applyPrivateArrivals(db,payload=process.env.FINANCE_ARRIVAL_CORRECTION_JOB){
 if(!payload)return null;
 try{
  const job=JSON.parse(decryptDocument(Buffer.from(payload,'base64')).toString());
  if(!['scheduled-arrivals-v1','employee-arrival-v1','employee-arrivals-v1'].includes(job.kind)||!/^[a-f0-9-]{36}$/.test(job.id)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<Date.now()||Date.parse(job.expires_at)>Date.now()+2*3600000)throw new Error('Invalid arrival job');
  if(job.kind==='employee-arrivals-v1'&&(!Array.isArray(job.entries)||!job.entries.length||job.entries.length>31||new Set(job.entries.map(e=>e.day+e.employee)).size!==job.entries.length))throw new Error('Invalid arrival entries');
  const key='scheduled-arrivals:'+job.id;let result=privateSetting(db,key);
  if(!result){const owner=db.prepare("SELECT * FROM finance_members WHERE username=? AND role='owner' AND active=1").get(job.owner);if(!owner)throw new Error('Owner not found');db.transaction(()=>{const actor=effectiveMember(db,owner);result={day:job.day,entries:job.kind==='employee-arrivals-v1'?job.entries.map(e=>correctEmployeeArrival(db,actor,e)):job.kind==='employee-arrival-v1'?[correctEmployeeArrival(db,actor,job)]:setScheduledArrivals(db,actor,job)};putPrivateSetting(db,key,result);})();}
  console.info('[finance] Arrival correction '+job.id+'|'+encryptDocument(Buffer.from(JSON.stringify(result))).toString('base64'));return result;
 }catch{console.error('[finance] Arrival correction stopped: review calendar and existing punches');return {failed:true};}
}
