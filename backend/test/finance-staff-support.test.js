import test from 'node:test';import assert from 'node:assert/strict';import crypto from 'node:crypto';import Database from 'better-sqlite3';
import {initFinanceDb,passwordHash,passwordMatches,financeDay} from '../src/finance-db.js';
import {initFinanceOperationsDb} from '../src/finance-operations-db.js';import {initProfileAccess} from '../src/finance-profile-access.js';
import {recoverStaffAccess,applyPrivateArrivals} from '../src/finance-staff-support.js';
import {initStaffClock,correctEmployeeArrival,clockRange} from '../src/finance-staff-clock.js';import {encryptDocument} from '../src/finance-ai.js';
import {registerPaidCheck,registerMissingChecks,registerPaidChecks} from '../src/finance-check-support.js';
import {recordedAccountBalance} from '../src/finance-check-ledger.js';
import {initRetail} from '../src/finance-retail.js';
function fixture(t){process.env.FINANCE_DOCUMENT_KEY='staff-support-fixture-key-32characters';process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT='2026-11-10T09:00:00-05:00';const db=new Database(':memory:');initFinanceDb(db);initFinanceOperationsDb(db);initProfileAccess(db,{seedAccounts:false});for(const [name,role] of [['marlon','owner'],['belen','collector']])db.prepare('INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,?,?,?)').run(name,name,passwordHash('OldPass8'),role,'["marjorie"]','["marjorie-bosque"]');t.after(()=>{db.close();delete process.env.FINANCE_DOCUMENT_KEY;delete process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT;});return db;}
const job=()=>({kind:'staff-access-recovery-v1',id:crypto.randomUUID(),owner:'marlon',username:'belen',password:'NewPass89',expires_at:new Date(Date.now()+60000).toISOString()});

test('paid batch debits exactly once, preserves future due dates and rolls back on a conflicting cheque',t=>{
 const db=fixture(t),id=Number(db.prepare("INSERT INTO finance_accounts(name,bank,kind,last_four,opening_cents,opening_date) VALUES ('Guayaquil · Corriente','Guayaquil','bank','969',200000,'2026-01-01')").run().lastInsertRowid);
 const j={kind:'paid-check-batch-v1',id:crypto.randomUUID(),owner:'marlon',expires_at:new Date(Date.now()+60000).toISOString(),account_id:id,account_suffix:'969',debit_balance:true,checks:[{number:'226',payee:'Persona',amount_cents:32000,due_day:'2099-12-20'},{number:'227',payee:'Persona',amount_cents:69675,due_day:'2026-12-13'}]};
 registerMissingChecks(db,{...j,id:crypto.randomUUID(),kind:'missing-check-registration-v1',debit_balance:false});
 assert.throws(()=>registerPaidChecks(db,{...j,checks:[j.checks[0],{...j.checks[1],amount_cents:69676}]}));assert.ok(db.prepare('SELECT status FROM finance_checks').all().every(c=>c.status==='pending'));assert.equal(recordedAccountBalance(db,db.prepare('SELECT * FROM finance_accounts WHERE id=?').get(id)),200000);
 const r=registerPaidChecks(db,j);assert.equal(r.delta_cents,-101675);assert.equal(r.balance_after_cents,98325);assert.ok(r.checks.every(c=>c.status==='cleared'));assert.equal(r.checks[0].due_day,'2099-12-20');assert.equal(r.checks[0].manual_cleared_day,financeDay());assert.equal(registerPaidChecks(db,j).duplicate,true);assert.equal(registerPaidChecks(db,{...j,id:crypto.randomUUID()}).delta_cents,0);
});

test('missing paper checks are added once without clearing or changing balances and existing checks',t=>{
 const db=fixture(t),id=Number(db.prepare("INSERT INTO finance_accounts(name,bank,kind,last_four,opening_cents,opening_date) VALUES ('Guayaquil · Corriente','Guayaquil','bank','0969',100000,'2026-01-01')").run().lastInsertRowid);
 const j={kind:'missing-check-registration-v1',id:crypto.randomUUID(),owner:'marlon',expires_at:new Date(Date.now()+60000).toISOString(),account_id:id,account_suffix:'0969',debit_balance:false,checks:[{number:'222',payee:'Persona A',amount_cents:32796,due_day:'2026-11-22',status:'cleared'},{number:'229',payee:'Persona B',amount_cents:69676,due_day:'2027-02-14'}]};
 const r=registerMissingChecks(db,j);assert.equal(r.added.length,2);assert.equal(r.delta_cents,0);assert.equal(r.balance_after_cents,100000);assert.ok(r.added.every(c=>c.status==='pending'));assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);
 assert.equal(registerMissingChecks(db,j).duplicate,true);
 db.prepare("UPDATE finance_checks SET status='cleared' WHERE number='222'").run();const before=db.prepare('SELECT * FROM finance_checks ORDER BY number').all();
 const replay=registerMissingChecks(db,{...j,id:crypto.randomUUID(),checks:[{...j.checks[0],number:'000222',amount_cents:1},j.checks[1]]});assert.equal(replay.added.length,0);assert.equal(replay.conflicts.length,1);assert.equal(replay.existing.length,1);assert.deepEqual(db.prepare('SELECT * FROM finance_checks ORDER BY number').all(),before);
 assert.throws(()=>registerMissingChecks(db,{...j,id:crypto.randomUUID(),debit_balance:true}));assert.throws(()=>registerMissingChecks(db,{...j,id:crypto.randomUUID(),owner:'belen'}));assert.throws(()=>registerMissingChecks(db,{...j,id:crypto.randomUUID(),account_suffix:'9999'}));assert.throws(()=>registerMissingChecks(db,{...j,id:crypto.randomUUID(),checks:[j.checks[0],{...j.checks[0],number:'00222'}]}));
 assert.throws(()=>registerMissingChecks(db,{...j,id:crypto.randomUUID(),checks:[{...j.checks[0],number:'230'},{...j.checks[1],number:'231',amount_cents:-1}]}));assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_checks').get().n,2);
});

test('individual historical arrival preserves exit and other staff, recomputes lateness and runs once',t=>{
 const db=fixture(t);initRetail(db);initStaffClock(db);const day='2026-11-26',owner={username:'marlon',role:'owner'},now=new Date('2026-11-27T16:00:00Z');
 for(const employee of ['Belén','Martha'])db.prepare('INSERT INTO finance_staff_schedule VALUES (?,?,?,?,?)').run(day,employee,'marjorie-bosque',0,'morelia');
 const original={in_at:'2026-11-26T16:00:00Z',out_at:'2026-11-26T23:00:00Z',late_minutes:57,review:null,late_waived:false,policy:{hours:{start:'10:00',end:'18:00'},tolerance_minutes:3,late_fine_cents:200}};
 for(const employee of ['Belén','Martha'])db.prepare('INSERT INTO finance_staff_clock VALUES (?,?,?,?)').run(day,employee,'marjorie-bosque',JSON.stringify(original));
 const j={kind:'employee-arrival-v1',id:crypto.randomUUID(),owner:'marlon',employee:'Belén',unit_id:'marjorie-bosque',day,time:'09:30',reason:'Marlon confirma entrada de ayer',expires_at:new Date(Date.now()+60000).toISOString()};
 assert.throws(()=>correctEmployeeArrival(db,{role:'collector'},j,now),e=>e.status===403);
 assert.throws(()=>correctEmployeeArrival(db,owner,{...j,day:'2026-11-28'},now));
 assert.throws(()=>correctEmployeeArrival(db,owner,{...j,time:'19:00'},now),e=>e.status===409);
 assert.throws(()=>correctEmployeeArrival(db,owner,{...j,unit_id:'marjorie-sur'},now),e=>e.status===409);
 const payload=encryptDocument(Buffer.from(JSON.stringify(j))).toString('base64'),r=applyPrivateArrivals(db,payload);
 assert.equal(r.entries[0].in_at,day+'T14:30:00.000Z');assert.equal(r.entries[0].out_at,original.out_at);assert.equal(r.entries[0].charges.amount_cents,0);
 assert.deepEqual(JSON.parse(db.prepare("SELECT data_json FROM finance_staff_clock WHERE employee='Martha'").get().data_json),original);
 assert.equal(clockRange(db,day,day,now).find(r=>r.employee==='Belén').status,'worked');
 db.prepare("UPDATE finance_staff_clock SET data_json=json_set(data_json,'$.reason','Later correction') WHERE employee='Belén'").run();
 applyPrivateArrivals(db,payload);assert.equal(JSON.parse(db.prepare("SELECT data_json FROM finance_staff_clock WHERE employee='Belén'").get().data_json).reason,'Later correction');
});
test('encrypted arrival correction runs once and preserves later edits',t=>{const db=fixture(t);initStaffClock(db);const day=financeDay();db.prepare('INSERT INTO finance_staff_schedule VALUES (?,?,?,?,?)').run(day,'Belén','marjorie-bosque',0,'morelia');const j={kind:'scheduled-arrivals-v1',id:crypto.randomUUID(),owner:'marlon',day,time:'00:00',reason:'Authorized fixture',employees:['Belén'],expires_at:new Date(Date.now()+60000).toISOString()},payload=encryptDocument(Buffer.from(JSON.stringify(j))).toString('base64');assert.equal(applyPrivateArrivals(db,payload).entries[0].in_at,day+'T05:00:00.000Z');db.prepare("UPDATE finance_staff_clock SET data_json=json_set(data_json,'$.reason','Later edit')").run();assert.equal(applyPrivateArrivals(db,payload).entries.length,1);assert.equal(JSON.parse(db.prepare('SELECT data_json FROM finance_staff_clock').get().data_json).reason,'Later edit');});

test('batch arrival correction is atomic and applies only the specified days',t=>{
 const db=fixture(t);initStaffClock(db);const today=financeDay(),yesterday=financeDay(new Date(Date.now()-86400000));
 for(const day of [yesterday,today])db.prepare('INSERT INTO finance_staff_schedule VALUES (?,?,?,?,?)').run(day,'Belén','marjorie-bosque',0,'morelia');
 const j={kind:'employee-arrivals-v1',id:crypto.randomUUID(),owner:'marlon',expires_at:new Date(Date.now()+60000).toISOString(),entries:[yesterday,today].map(day=>({day,employee:'Belén',unit_id:'marjorie-bosque',time:'00:00',reason:'Owner confirmed arrival'}))};
 const seal=j=>encryptDocument(Buffer.from(JSON.stringify(j))).toString('base64');
 assert.equal(applyPrivateArrivals(db,seal({...j,entries:[j.entries[0],{...j.entries[1],unit_id:'marjorie-sur'}]})).failed,true);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_staff_clock').get().n,0);
 const result=applyPrivateArrivals(db,seal(j));assert.deepEqual(result.entries.map(e=>e.in_at),[yesterday,today].map(day=>day+'T05:00:00.000Z'));
 assert.equal(applyPrivateArrivals(db,seal(j)).entries.length,2);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_staff_clock').get().n,2);
});
test('staff recovery preserves permissions and schedule, revokes sessions and never resets twice',t=>{const db=fixture(t),j=job(),m=db.prepare("SELECT * FROM finance_members WHERE username='belen'").get();db.prepare('INSERT INTO finance_sessions(token_hash,member_id,expires_at,created_at,last_seen) VALUES (?,?,?,?,?)').run('test-session',m.id,Date.now()+60000,Date.now(),Date.now());db.prepare('INSERT INTO finance_staff_schedule VALUES (?,?,?,?,?)').run('2026-11-13','Belén','marjorie-bosque',0,'morelia');const schedule=db.prepare('SELECT * FROM finance_staff_schedule').all();const r=recoverStaffAccess(db,j);assert.equal(r.store_staff,true);assert.equal(r.request_payments,false);assert.equal(r.password_change_required,true);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_sessions').get().n,0);assert.deepEqual(db.prepare('SELECT * FROM finance_staff_schedule').all(),schedule);assert.ok(passwordMatches(j.password,db.prepare('SELECT password_hash FROM finance_members WHERE id=?').get(m.id).password_hash));db.prepare('UPDATE finance_members SET password_hash=? WHERE id=?').run(passwordHash('Personal9'),m.id);assert.equal(recoverStaffAccess(db,j).duplicate,true);assert.ok(passwordMatches('Personal9',db.prepare('SELECT password_hash FROM finance_members WHERE id=?').get(m.id).password_hash));});
test('staff recovery rejects owner accounts, MFA bypass, expired jobs and nonowner actors',t=>{const db=fixture(t);assert.throws(()=>recoverStaffAccess(db,{...job(),password:'short'}));assert.throws(()=>recoverStaffAccess(db,{...job(),password:'x'.repeat(257)}));assert.throws(()=>recoverStaffAccess(db,{...job(),username:'marlon'}));assert.throws(()=>recoverStaffAccess(db,{...job(),owner:'belen'}));assert.throws(()=>recoverStaffAccess(db,{...job(),expires_at:'2020-01-01'}));db.prepare("UPDATE finance_members SET mfa_enabled=1 WHERE username='belen'").run();assert.throws(()=>recoverStaffAccess(db,job()));assert.ok(passwordMatches('OldPass8',db.prepare("SELECT password_hash FROM finance_members WHERE username='belen'").get().password_hash));});
test('paid check registration debits once, preserves grouping and refuses conflicting duplicates',t=>{
 const db=fixture(t);const id=Number(db.prepare("INSERT INTO finance_accounts(name,bank,kind,last_four,opening_cents,opening_date) VALUES ('Guayaquil · Corriente','Guayaquil','bank','0969',100000,'2026-01-01')").run().lastInsertRowid);
 const j={kind:'paid-check-registration-v1',id:crypto.randomUUID(),owner:'marlon',expires_at:new Date(Date.now()+60000).toISOString(),account_id:id,account_suffix:'0969',number:'186',payee:'Beneficiario de prueba',amount_cents:27436,due_day:'2026-11-08',debit_balance:true};
 const r=registerPaidCheck(db,j);assert.equal(r.check.status,'cleared');assert.equal(r.check.due_day,'2026-11-08');assert.equal(r.delta_cents,-27436);assert.equal(r.balance_after_cents,72564);assert.equal(registerPaidCheck(db,j).duplicate,true);
 assert.equal(registerPaidCheck(db,{...j,id:crypto.randomUUID()}).delta_cents,0);assert.throws(()=>registerPaidCheck(db,{...j,id:crypto.randomUUID(),amount_cents:27437}));assert.throws(()=>registerPaidCheck(db,{...j,id:crypto.randomUUID(),account_suffix:'9999'}));assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_checks').get().n,1);assert.equal(recordedAccountBalance(db,db.prepare('SELECT * FROM finance_accounts WHERE id=?').get(id)),72564);
});
