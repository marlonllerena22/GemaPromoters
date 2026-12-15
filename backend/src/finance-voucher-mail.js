import crypto from 'node:crypto';
import {encryptDocument,decryptDocument} from './finance-ai.js';
import {privateSetting,putPrivateSetting} from './finance-operations.js';
import {fail} from './finance-service.js';
import {audit} from './finance-db.js';

export const VOUCHER_MAILBOXES=Object.freeze({
 'sebastians-bosque':Object.freeze({id:'gmail:sebastians-bosque',email:'sebastiansbosque@gmail.com',unit_id:'marjorie-bosque',label:'Vouchers de Sebastián’s'}),
});
export function voucherMailbox(key){if(!Object.hasOwn(VOUCHER_MAILBOXES,key))fail('Correo de vouchers no configurado',400);return VOUCHER_MAILBOXES[key];}
const setting=(key,suffix)=>'voucher-mail:'+key+':'+suffix;
const decode=value=>JSON.parse(decryptDocument(value).toString());
const jobs=new WeakMap();
const QUERY='-in:spam -in:trash {voucher boucher datafast medianet datalink liquidacion liquidación "cierre de lote" recap}';
const MAX_PDF=8*1024*1024;
const header=(m,k)=>m.payload?.headers?.find(h=>h.name.toLowerCase()===k)?.value||'';
function pdfParts(part,result=[]){
 if(part&&(part.mimeType==='application/pdf'||/\.pdf$/i.test(part.filename||'')))result.push(part);
 for(const child of part?.parts||[])pdfParts(child,result);
 return result;
}
function mailText(part){
 const text=part?.mimeType==='text/plain'&&part.body?.data?Buffer.from(part.body.data,'base64url').toString().slice(0,30000):'';
 return [text,...(part?.parts||[]).map(mailText)].filter(Boolean).join('\n').slice(0,30000);
}
export function voucherMailStatus(db,key){
 const box=voucherMailbox(key),row=db.prepare('SELECT updated_at FROM finance_mail_oauth WHERE id=?').get(box.id);
 const count=db.prepare('SELECT COUNT(*) n FROM finance_voucher_mail WHERE mailbox=?').get(key).n;
 const files=db.prepare('SELECT COUNT(*) n FROM finance_voucher_attachments WHERE mailbox=?').get(key).n;
 return {key,...box,connected:!!row,connected_at:row?.updated_at||null,configured:!!(process.env.FINANCE_GMAIL_CLIENT_ID&&process.env.FINANCE_GMAIL_CLIENT_SECRET&&process.env.FINANCE_GMAIL_REDIRECT_URI),last_sync:privateSetting(db,setting(key,'last_sync')),last_error:privateSetting(db,setting(key,'error')),message_count:count,pdf_count:files,has_more:!!privateSetting(db,setting(key,'cursor'))?.page,read_only:true,automatic_posting:false};
}
export function syncVoucherMail(db,key,api){
 voucherMailbox(key);let running=jobs.get(db);if(!running){running=new Map();jobs.set(db,running);}
 if(running.has(key))return running.get(key);
 const task=performSync(db,key,api).finally(()=>running.delete(key));running.set(key,task);return task;
}
async function performSync(db,key,{oauthToken,gmail}){
 const box=voucherMailbox(key),row=db.prepare('SELECT * FROM finance_mail_oauth WHERE id=?').get(box.id);
 if(!row)fail('Conecta el correo de Sebastián’s con Google',409);
 const stillConnected=()=>db.prepare('SELECT 1 FROM finance_mail_oauth WHERE id=? AND encrypted=?').get(box.id,row.encrypted);
 const check=()=>{if(!stillConnected())fail('La conexión cambió; vuelve a actualizar',409);};
 try{
  const saved=decode(row.encrypted);if(saved.email.toLowerCase()!==box.email)fail('El correo conectado no coincide con el local',403);
  const token=await oauthToken({grant_type:'refresh_token',refresh_token:saved.refresh_token});check();
  const cursor=privateSetting(db,setting(key,'cursor')),started=cursor?.started||new Date().toISOString();
  const watermark=privateSetting(db,setting(key,'watermark'));
  const since=cursor?.since??(watermark?Math.floor(Date.parse(watermark)/1000)-86400:Math.floor(Date.now()/1000)-45*86400);
  const params=new URLSearchParams({q:QUERY+' after:'+since,maxResults:'20'});if(cursor?.page)params.set('pageToken',cursor.page);
  const list=await gmail(token.access_token,'messages?'+params);check();let imported=0,pdfs=0;
  for(const message of list.messages||[]){
   if(db.prepare('SELECT 1 FROM finance_voucher_mail WHERE mailbox=? AND message_id=?').get(key,message.id))continue;
   const full=await gmail(token.access_token,'messages/'+encodeURIComponent(message.id)+'?format=full');check();
   const candidates=pdfParts(full.payload).slice(0,12),files=[],warnings=[];
   for(const [index,part] of candidates.entries()){
    if((part.body?.size||0)>MAX_PDF){warnings.push('PDF mayor a 8 MB: '+String(part.filename||'documento').slice(0,100));continue;}
    let body=part.body;
    if(body?.attachmentId){body=await gmail(token.access_token,'messages/'+encodeURIComponent(message.id)+'/attachments/'+encodeURIComponent(body.attachmentId));check();}
    const bytes=Buffer.from(body?.data||'','base64url');
    if(!bytes.length||bytes.length>MAX_PDF||!bytes.subarray(0,1024).includes(Buffer.from('%PDF-'))){warnings.push('No se pudo validar un adjunto PDF');continue;}
    files.push({part_id:String(part.partId||index),name:String(part.filename||'voucher.pdf').slice(0,150),bytes,hash:crypto.createHash('sha256').update(bytes).digest('hex')});
   }
   const received=Number(full.internalDate);if(!Number.isFinite(received)||received<=0)fail('El correo no incluye una fecha válida',502);
   const content={from:header(full,'from').slice(0,500),subject:header(full,'subject').slice(0,500),authentication:header(full,'authentication-results').slice(0,2000),text:mailText(full.payload),snippet:String(full.snippet||'').slice(0,1000),warnings};
   check();db.transaction(()=>{
    db.prepare('INSERT INTO finance_voucher_mail(mailbox,message_id,received_at,encrypted,created_at) VALUES (?,?,?,?,?)').run(key,message.id,new Date(received).toISOString(),encryptDocument(Buffer.from(JSON.stringify(content))),new Date().toISOString());
    for(const file of files)db.prepare('INSERT INTO finance_voucher_attachments(mailbox,message_id,part_id,sha256,encrypted) VALUES (?,?,?,?,?)').run(key,message.id,file.part_id,file.hash,encryptDocument(Buffer.from(JSON.stringify({name:file.name,data:file.bytes.toString('base64')}))));
   })();imported++;pdfs+=files.length;
  }
  check();putPrivateSetting(db,setting(key,'cursor'),list.nextPageToken?{page:list.nextPageToken,since,started}:null);
  if(!list.nextPageToken)putPrivateSetting(db,setting(key,'watermark'),started);
  putPrivateSetting(db,setting(key,'last_sync'),new Date().toISOString());putPrivateSetting(db,setting(key,'error'),null);
  console.info('[finance] Voucher mailbox synchronized '+JSON.stringify({mailbox:key,imported,pdfs,has_more:!!list.nextPageToken}));
  return {imported,pdfs,has_more:!!list.nextPageToken};
 }catch(error){if(stillConnected())putPrivateSetting(db,setting(key,'error'),error.status?error.message:'No se pudo leer el correo de vouchers. Reintenta.');throw error;}
}
export function registerVoucherMailRoutes(app,db,{route,owner,...api}){
 app.get('/api/finance/voucher-mail',route((req,res)=>{owner(req);res.json({mailboxes:Object.keys(VOUCHER_MAILBOXES).map(key=>voucherMailStatus(db,key))});}));
 app.post('/api/finance/voucher-mail/:key/sync',route(async(req,res)=>{owner(req);res.json(await syncVoucherMail(db,req.params.key,api));}));
 app.post('/api/finance/voucher-mail/:key/disconnect',route((req,res)=>{owner(req);const box=voucherMailbox(req.params.key);db.prepare('DELETE FROM finance_mail_oauth WHERE id=?').run(box.id);putPrivateSetting(db,setting(req.params.key,'error'),null);audit(db,req.financeUser.username,'voucher_mail.disconnected','integration',box.id);res.json({ok:true});}));
 app.get('/api/finance/voucher-mail/:key/messages',route((req,res)=>{owner(req);voucherMailbox(req.params.key);const rows=db.prepare('SELECT * FROM finance_voucher_mail WHERE mailbox=? ORDER BY received_at DESC LIMIT 30').all(req.params.key).map(row=>{const p=decode(row.encrypted);return {id:row.message_id,received_at:row.received_at,subject:p.subject,from:p.from,warnings:p.warnings,attachments:db.prepare('SELECT id,encrypted FROM finance_voucher_attachments WHERE mailbox=? AND message_id=?').all(req.params.key,row.message_id).map(a=>({id:a.id,name:decode(a.encrypted).name}))};});res.json({messages:rows});}));
 app.get('/api/finance/voucher-mail/:key/attachments/:id',route((req,res)=>{owner(req);voucherMailbox(req.params.key);const row=db.prepare('SELECT encrypted FROM finance_voucher_attachments WHERE id=? AND mailbox=?').get(req.params.id,req.params.key);if(!row)fail('PDF no encontrado',404);const p=decode(row.encrypted);res.set('Cache-Control','no-store').set('Content-Type','application/pdf').set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(p.name)).send(Buffer.from(p.data,'base64'));}));
 if(process.env.NODE_ENV!=='test'&&process.env.FINANCE_DEMO!=='1'){
  const timer=setInterval(()=>{for(const [key,box] of Object.entries(VOUCHER_MAILBOXES))if(db.prepare('SELECT 1 FROM finance_mail_oauth WHERE id=?').get(box.id))syncVoucherMail(db,key,api).catch(()=>console.warn('[finance] Voucher mailbox needs reconnection or retry: '+key));},120000);timer.unref();
 }
}
