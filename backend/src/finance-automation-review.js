import sharp from 'sharp';
import {gzipSync} from 'node:zlib';
import {decryptDocument,encryptDocument} from './finance-ai.js';
import {privateSetting,putPrivateSetting} from './finance-operations.js';

// Read-only operator audit: financial records are never changed. Diagnostic
// contents are encrypted, and image previews are bounded rather than originals.
export async function reviewFinanceAutomation(db,job){
 const key=`support-check:${job.id}:automation-review-v1`;if(privateSetting(db,key))return null;
 const parse=s=>{try{return JSON.parse(s);}catch{return null;}},decode=b=>parse(decryptDocument(b).toString());
 const evidence=db.prepare('SELECT id,business_id,unit_id,name,mime,bytes,created_by,analysis,created_at FROM finance_evidence ORDER BY id').all().map(e=>({...e,analysis:parse(e.analysis)}));
 const movements=db.prepare('SELECT id,kind,business_id,unit_id,account_id,amount_cents,day,status,counterparty,reference,description,evidence_id,created_by,created_at,is_payment_request,hidden_at,review_note FROM finance_movements WHERE evidence_id IS NOT NULL ORDER BY id').all();
 const notifications=db.prepare('SELECT * FROM finance_notification_events ORDER BY id').all().map(({encrypted,...n})=>({...n,parsed:decode(encrypted)}));
 const mail=db.prepare('SELECT * FROM finance_mail_messages ORDER BY received_at').all().map(({encrypted,...m})=>{const p=decode(encrypted);return {...m,parsed:p?{...p,body:String(p.body||'').slice(0,6500),html:undefined,raw:undefined}:null};});
 const photos=[];
 for(const e of evidence.filter(e=>e.mime.startsWith('image/'))){
  if(job.photos===false||photos.length>=150)break;
  try{const b=db.prepare('SELECT encrypted FROM finance_evidence WHERE id=?').get(e.id);const img=await sharp(decryptDocument(b.encrypted)).rotate().resize({width:700,height:1100,fit:'inside',withoutEnlargement:true}).jpeg({quality:65}).toBuffer();photos.push({id:e.id,mime:'image/jpeg',base64:img.toString('base64')});}catch{photos.push({id:e.id,error:'preview_unavailable'});}
 }
 const result={job_id:job.id,checked_at:new Date().toISOString(),evidence,movements,notifications,mail,photos,
  accounts:db.prepare('SELECT id,name,bank,last_four,holder_key,active,verified_at FROM finance_accounts').all(),
  allocations:db.prepare('SELECT * FROM finance_allocations').all(),confirmations:db.prepare('SELECT * FROM finance_receipt_confirmations').all(),
  store_confirmations:db.prepare('SELECT * FROM finance_store_confirmations').all(),payments:db.prepare('SELECT id,request_id,movement_id,amount_cents,evidence_id,account_id,paid_day,reference,voided_at FROM finance_payments').all(),
  devices:db.prepare('SELECT id,member_id,apps_json,last_seen,expires_at,revoked FROM finance_notification_devices').all(),
  device_health:db.prepare('SELECT * FROM finance_notification_device_health').all(),
  mail_status:{connected:Boolean(db.prepare("SELECT 1 FROM finance_mail_oauth WHERE id='gmail'").get()),last_sync:privateSetting(db,'mail_last_sync'),error:privateSetting(db,'mail_sync_error')},
  members:db.prepare('SELECT username,name,role,active,unit_ids FROM finance_members').all(),
 };
 const chunks=encryptDocument(gzipSync(Buffer.from(JSON.stringify(result)))).toString('base64').match(/.{1,3500}/g);
 chunks.forEach((chunk,index)=>console.info(`[finance] Automation review ${job.id}|${index}|${chunks.length}|${chunk}`));
 putPrivateSetting(db,key,{completed_at:result.checked_at,evidence:evidence.length,notifications:notifications.length,photos:photos.length});
 return {completed:true};
}
