import {PDFParse} from 'pdf-parse';
import {gzipSync} from 'node:zlib';
import {encryptDocument,decryptDocument} from './finance-ai.js';
import {privateSetting,putPrivateSetting} from './finance-operations.js';
import {voucherMailbox,voucherMailStatus} from './finance-voucher-mail.js';

// Bounded, read-only operator diagnosis. Uses the existing expiring encrypted
// support job mechanism; no public route, plaintext logs or ledger mutations.
export async function reviewVoucherMail(db,job,{extractText,emit=console.info}={}){
 const mailbox=job.mailbox||'sebastians-bosque',box=voucherMailbox(mailbox);
 const marker=`support-check:${job.id}:voucher-review-v1`;if(privateSetting(db,marker))return null;
 const decode=b=>JSON.parse(decryptDocument(b).toString());
 const messages=db.prepare('SELECT * FROM finance_voucher_mail WHERE mailbox=? ORDER BY received_at DESC LIMIT 400').all(mailbox).map(({encrypted,...m})=>({...m,...decode(encrypted)}));
 const files=[];let sampleBytes=0;
 const extract=extractText|| (async bytes=>{const p=new PDFParse({data:bytes});try{return (await p.getText()).text;}finally{await p.destroy();}});
 for(const m of messages){
  if(Date.parse(job.expires_at)<Date.now())throw new Error('Review expired');
  for(const a of db.prepare('SELECT * FROM finance_voucher_attachments WHERE mailbox=? AND message_id=? ORDER BY id LIMIT 12').all(mailbox,m.message_id)){
   if(files.length>=400)break;
   const p=decode(a.encrypted),bytes=Buffer.from(p.data,'base64');
   const file={id:a.id,message_id:m.message_id,name:p.name,sha256:a.sha256};
   try{file.text=String(await extract(bytes)).slice(0,24000);}catch{file.error='pdf_text_unavailable';}
   if(job.samples===true&&files.length<3&&sampleBytes+bytes.length<=400000){file.base64=p.data;sampleBytes+=bytes.length;}
   files.push(file);
  }
 }
 const since=messages.at(-1)?.received_at?.slice(0,10)||new Date().toISOString().slice(0,10);
 const sales=db.prepare('SELECT id,external_id,document_number,day,total_cents,refunded_cents,state,payments_json,payload_json,source_updated_at FROM finance_sales WHERE unit_id=? AND day>=? ORDER BY day DESC LIMIT 500').all(box.unit_id,since);
 const credits=db.prepare("SELECT b.id,b.day,b.amount_cents,b.reference,b.description,a.bank,a.name account FROM finance_bank_transactions b JOIN finance_accounts a ON a.id=b.account_id WHERE b.day>=? AND b.amount_cents>0 ORDER BY b.day DESC LIMIT 500").all(since);
 const result={job_id:job.id,checked_at:new Date().toISOString(),status:voucherMailStatus(db,mailbox),messages,files,sales,credits};
 const chunks=encryptDocument(gzipSync(Buffer.from(JSON.stringify(result)))).toString('base64').match(/.{1,3500}/g);
 chunks.forEach((c,i)=>emit(`[finance] Voucher review ${job.id}|${i}|${chunks.length}|${c}`));
 putPrivateSetting(db,marker,{completed_at:result.checked_at,messages:messages.length,pdfs:files.length});
 return {completed:true,messages:messages.length,pdfs:files.length};
}
