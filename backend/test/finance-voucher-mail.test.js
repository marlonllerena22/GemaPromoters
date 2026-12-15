import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {reviewVoucherMail} from '../src/finance-voucher-review.js';
import express from 'express';
import Database from 'better-sqlite3';
import {initFinanceDb} from '../src/finance-db.js';
import {encryptDocument,decryptDocument} from '../src/finance-ai.js';
import {registerGmailPublic,registerGmailRoutes} from '../src/finance-gmail.js';
import {syncVoucherMail,voucherMailStatus} from '../src/finance-voucher-mail.js';
process.env.NODE_ENV='test';process.env.FINANCE_DOCUMENT_KEY='voucher-mail-test-key-32-characters-fixture';
const key='sebastians-bosque',email='sebastiansbosque@gmail.com';
function fixture(t){const db=new Database(':memory:');initFinanceDb(db);t.after(()=>db.close());return db;}
test('voucher diagnosis exports encrypted bounded evidence once without financial mutations',async t=>{
 const db=fixture(t),logs=[];
 db.prepare('INSERT INTO finance_voucher_mail VALUES (?,?,?,?,?)').run(key,'review-fixture','2026-12-15T12:00:00Z',encryptDocument(Buffer.from(JSON.stringify({subject:'Private voucher'}))),'2026-12-15T12:00:00Z');
 db.prepare('INSERT INTO finance_voucher_attachments(mailbox,message_id,part_id,sha256,encrypted) VALUES (?,?,?,?,?)').run(key,'review-fixture','1','hash',encryptDocument(Buffer.from(JSON.stringify({name:'voucher.pdf',data:Buffer.from('%PDF fixture').toString('base64')}))));
 const job={id:crypto.randomUUID(),mailbox:key,samples:true,expires_at:new Date(Date.now()+60000).toISOString()};
 const options={extractText:async()=> 'VENTA DIFERIDA 3 MESES USD 188.00',emit:s=>logs.push(s)};
 assert.equal((await reviewVoucherMail(db,job,options)).pdfs,1);
 assert.equal(logs.some(x=>x.includes('VENTA')||x.includes('Private voucher')),false);
 const result=JSON.parse(gunzipSync(decryptDocument(Buffer.from(logs.map(x=>x.split('|')[3]).join(''),'base64'))));
 assert.equal(result.files[0].text,'VENTA DIFERIDA 3 MESES USD 188.00');assert.ok(result.files[0].base64);
 assert.equal(await reviewVoucherMail(db,job,options),null);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_sales').get().n,0);
 await assert.rejects(reviewVoucherMail(db,{...job,id:crypto.randomUUID(),expires_at:'2000-01-01'},options),/expired/);
});
function token(db,id='gmail:sebastians-bosque',address=email){db.prepare('INSERT OR REPLACE INTO finance_mail_oauth VALUES (?,?,?)').run(id,encryptDocument(Buffer.from(JSON.stringify({email:address,refresh_token:'test-refresh-'+id}))),new Date().toISOString());}
test('voucher sync encrypts PDF and mail, is idempotent and cannot change bank or sales ledgers',async t=>{
 const db=fixture(t);token(db);token(db,'gmail','owner@example.com');const old=db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted;
 const pdf=Buffer.from('%PDF-1.4\nfixture voucher\n%%EOF');
 const api={oauthToken:async p=>{assert.equal(p.refresh_token,'test-refresh-gmail:sebastians-bosque');return {access_token:'voucher-access'};},gmail:async(access,path)=>{assert.equal(access,'voucher-access');if(path.startsWith('messages?'))return {messages:[{id:'abc'}]};if(path.includes('/attachments/'))return {data:pdf.toString('base64url')};return {id:'abc',internalDate:Date.now().toString(),payload:{headers:[{name:'Subject',value:'Voucher 188'},{name:'From',value:'sistema@datafast.com.ec'}],parts:[{partId:'1',mimeType:'application/pdf',filename:'voucher.pdf',body:{attachmentId:'file',size:pdf.length}},{partId:'2',mimeType:'application/javascript',filename:'other.js',body:{data:Buffer.from('alert(1)').toString('base64url')}}]}};}};
 const [a,b]=await Promise.all([syncVoucherMail(db,key,api),syncVoucherMail(db,key,api)]);assert.deepEqual(a,b);assert.equal(a.imported,1);assert.equal(a.pdfs,1);
 assert.equal((await syncVoucherMail(db,key,api)).imported,0);
 const file=db.prepare('SELECT * FROM finance_voucher_attachments').get();assert.equal(file.encrypted.includes(pdf),false);
 const value=JSON.parse(decryptDocument(file.encrypted));assert.equal(value.data,pdf.toString('base64'));
 assert.equal(voucherMailStatus(db,key).pdf_count,1);assert.equal(voucherMailStatus(db,key).automatic_posting,false);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_sales').get().n,0);
 assert.deepEqual(db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted,old);
});
test('disconnect during a sync cancels storage and stale errors cannot resurrect a connection',async t=>{
 const db=fixture(t);token(db);
 await assert.rejects(syncVoucherMail(db,key,{oauthToken:async()=>({access_token:'fixture'}),gmail:async()=>{db.prepare('DELETE FROM finance_mail_oauth').run();return {messages:[{id:'stale'}]};}}),/conexión cambió/);
 assert.equal(voucherMailStatus(db,key).connected,false);assert.equal(voucherMailStatus(db,key).last_error,null);assert.equal(voucherMailStatus(db,key).message_count,0);
});
test('invalid PDF is flagged and another mailbox cannot be selected',async t=>{
 const db=fixture(t);token(db);
 await syncVoucherMail(db,key,{oauthToken:async()=>({access_token:'fixture'}),gmail:async(a,p)=>p.startsWith('messages?')?{messages:[{id:'html'}]}:{internalDate:String(Date.now()),payload:{mimeType:'application/pdf',filename:'fake.pdf',body:{data:Buffer.from('<script>fake</script>').toString('base64url')}}}});
 assert.equal(voucherMailStatus(db,key).pdf_count,0);const row=db.prepare('SELECT encrypted FROM finance_voucher_mail').get();assert.equal(JSON.parse(decryptDocument(row.encrypted)).warnings.length,1);
 assert.throws(()=>syncVoucherMail(db,'unconfigured',{}),/no configurado/);
});
test('OAuth is bound to the second mailbox; wrong identity cannot replace bank token; owner-only read-only access',async t=>{
 const db=fixture(t);token(db,'gmail','owner@example.com');const old=db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted;
 const id=Number(db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids) VALUES ('Owner','owner','unused','owner','[]')").run().lastInsertRowid);
 const vars=['FINANCE_GMAIL_CLIENT_ID','FINANCE_GMAIL_CLIENT_SECRET','FINANCE_GMAIL_REDIRECT_URI','FINANCE_GMAIL_ADDRESS'];const before=Object.fromEntries(vars.map(k=>[k,process.env[k]]));Object.assign(process.env,{FINANCE_GMAIL_CLIENT_ID:'fixture-client',FINANCE_GMAIL_CLIENT_SECRET:'fixture-secret',FINANCE_GMAIL_REDIRECT_URI:'https://example.test/api/finance/integrations/gmail/callback',FINANCE_GMAIL_ADDRESS:'owner@example.com'});
 t.after(()=>{for(const k of vars)if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];});
 const app=express();app.use(express.json());app.use((req,res,next)=>{req.financeUser={id,username:'owner',role:req.get('x-role')||'owner'};next();});const route=fn=>(req,res)=>Promise.resolve().then(()=>fn(req,res)).catch(e=>res.status(e.status||500).json({message:e.message}));const owner=req=>{if(req.financeUser.role!=='owner')throw Object.assign(new Error('Propietario requerido'),{status:403});};
 registerGmailPublic(app,db,{route});registerGmailRoutes(app,db,{route,owner});const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port,real=globalThis.fetch;let address='wrong@example.com',listCalls=0;
 globalThis.fetch=async(url,options)=>{if(String(url).startsWith(base))return real(url,options);if(String(url).includes('oauth2.googleapis.com'))return new Response(JSON.stringify({access_token:'fixture-access',refresh_token:'second-refresh'}));if(String(url).endsWith('/profile'))return new Response(JSON.stringify({emailAddress:address}));if(String(url).includes('/messages?')){listCalls++;return new Response(JSON.stringify({messages:[]}));}throw new Error('Unexpected external call');};t.after(()=>{globalThis.fetch=real;});
 const start=async(mailbox=key,role='owner')=>real(base+'/api/finance/integrations/gmail/start',{method:'POST',headers:{'content-type':'application/json','x-role':role},body:JSON.stringify({mailbox})});
 assert.equal((await start(key,'collector')).status,403);assert.equal((await start('other')).status,400);
 const first=new URL((await(await start()).json()).url);assert.equal(first.searchParams.get('login_hint'),email);assert.equal(first.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.readonly');assert.equal(first.searchParams.get('code_challenge_method'),'S256');
 const callback=state=>real(base+'/api/finance/integrations/gmail/callback?code=fixture&state='+state,{redirect:'manual'});
 assert.equal((await callback(first.searchParams.get('state'))).status,403);assert.equal(voucherMailStatus(db,key).connected,false);assert.deepEqual(db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted,old);
 const next=new URL((await(await start()).json()).url);address=email;assert.equal((await callback(next.searchParams.get('state'))).status,302);
 for(let n=0;n<20&&!listCalls;n++)await new Promise(r=>setTimeout(r,5));await new Promise(r=>setTimeout(r,10));
 assert.equal(voucherMailStatus(db,key).connected,true);assert.deepEqual(db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted,old);
 assert.equal((await callback(next.searchParams.get('state'))).status,400);
 assert.equal((await real(base+'/api/finance/voucher-mail',{headers:{'x-role':'collector'}})).status,403);
 const disconnect=await real(base+'/api/finance/voucher-mail/'+key+'/disconnect',{method:'POST'});assert.equal(disconnect.status,200);assert.equal(voucherMailStatus(db,key).connected,false);assert.deepEqual(db.prepare("SELECT encrypted FROM finance_mail_oauth WHERE id='gmail'").get().encrypted,old);
 // Legacy bank OAuth states remain usable after deploying the second mailbox.
 const state=crypto.randomBytes(32).toString('base64url');db.prepare('INSERT INTO finance_oauth_states VALUES (?,?,?,?)').run(crypto.createHash('sha256').update(state).digest('hex'),id,encryptDocument(Buffer.from('legacy-verifier')),Date.now()+60000);address='owner@example.com';assert.equal((await callback(state)).status,302);
});
