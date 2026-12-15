import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {tierCommission} from '../../shared/finance-retail.mjs';

const sum=(xs,key)=>xs.reduce((n,x)=>n+(x[key]||0),0);
// Deliberate allowlist: this shareable sheet contains no bank balances, cash
// balance, supplier cost, salaries, margins or management-only fields.
export function dailySheetModel(report,note={},roster=[]){
 if(report.period.mode!=='day'||report.stores.length!==1)throw Object.assign(new Error('Selecciona un local y un día'),{status:400});
 const s=report.stores[0];
 const rows=s.notebook.rows.map(r=>({product:r.product,size:r.size,seller:r.seller,quantity:r.quantity,document:r.document_number||r.external_id,
  cash:r.cash,transfer:r.transfer,card:r.card,other:(r.payphone||0)+(r.other||0),unpaid:r.unpaid_cents,total:r.total_cents,
  commission:r.quantity===0?0:r.complete&&r.quantity!==null&&r.unit_price_cents!==null?r.quantity*tierCommission(r.unit_price_cents,s.unit_id==='marjorie-bosque'):null}));
 const sellers=[...new Set([...roster,...rows.map(r=>r.seller)].filter(Boolean))].map(name=>({name,commission:rows.filter(r=>r.seller===name).some(r=>r.commission===null)?null:sum(rows.filter(r=>r.seller===name),'commission')}));
 const expenses=s.expenses.filter(c=>c.group!=='personal').flatMap(c=>c.entries.map(e=>({description:e.description||c.label,category:c.label,amount_cents:e.amount_cents})));
 const remittances=s.remittances.map(e=>({description:[e.counterparty,e.description].filter(Boolean).join(' · ')||'Entrega desde caja',amount_cents:e.amount_cents}));
 const totals={sales:s.sales.net_cents,quantity:s.notebook.totals.quantity,cash:s.notebook.totals.cash,transfer:s.notebook.totals.transfer,card:s.notebook.totals.card,
  other:(s.notebook.totals.payphone||0)+(s.notebook.totals.other||0),unpaid:s.notebook.totals.unpaid_cents,
  expenses:sum(expenses,'amount_cents'),remittances:sum(remittances,'amount_cents'),commission:rows.some(r=>r.commission===null)?null:sum(rows,'commission')};
 const threshold=s.sales.thresholds[0];
 const warnings=[];
 if(rows.some(r=>r.commission===null))warnings.push('Hay productos o vendedoras por completar. Las comisiones son parciales.');
 if(totals.unpaid)warnings.push('Los cobros no coinciden con la venta total; revisa los importes por cobrar o por conciliar.');
 if(s.pending_expenses)warnings.push(`${s.pending_expenses} gasto(s) pendiente(s) de confirmar, aún no incluidos en el total.`);
 return {unit_id:s.unit_id,name:s.name,day:report.period.day,rows,sellers,expenses,remittances,totals,warnings,
  commission_rule:threshold?.eligible?'Meta mensual alcanzada: comisión habilitada para pago.':`Comisión calculada; se habilita al alcanzar ${threshold?.target||60} pares en el mes.`,
  note:note.note||'',note_version:note.version||0,generated_at:new Date().toISOString()};
}

const esc=s=>String(s??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const money=n=>n===null||n===undefined?'Pendiente':'$'+(n/100).toLocaleString('es-EC',{minimumFractionDigits:2,maximumFractionDigits:2});
const smallMoney=n=>n===0?'—':money(n);
const charWidth=c=>/[MW@%]/.test(c)?.88:/[ilI.,:;'!| ]/.test(c)?.29:/[A-Z0-9ÁÉÍÓÚÑ]/.test(c)?.66:.57;
function lines(text,width,size){
 const result=[];for(const paragraph of String(text||'').split(/\r?\n/)){
  let line='',used=0;for(const word of paragraph.split(/\s+/).filter(Boolean)){
   const weight=[...word].reduce((n,c)=>n+charWidth(c)*size,0);
   if(line&&used+size*.29+weight>width){result.push(line);line='';used=0;}
   for(const c of (line?' ':'')+word){const w=charWidth(c)*size;if(used+w>width&&line){result.push(line);line='';used=0;}line+=c;used+=w;}
  }result.push(line);
 }return result;
}
export function dailySheetSvg(d,{logo}={}){
 const extras=[...(d.totals.other?[{key:'other',label:'Otros'}]:[]),...(d.totals.unpaid?[{key:'unpaid',label:'Por cobrar'}]:[])];
 const cols=[{key:'quantity',label:'Cant.',width:80},{key:'size',label:'Talla',width:85},{key:'cash',label:'Efectivo',width:145},{key:'transfer',label:'Transfer.',width:145},{key:'card',label:'Tarjeta',width:145},...extras.map(c=>({...c,width:145})),...d.sellers.map((s,i)=>({key:'seller-'+i,label:s.name,width:140,seller:s.name}))];
 const width=Math.max(1440,570+cols.reduce((n,c)=>n+c.width,0)+112),margin=56,body=width-margin*2,productWidth=body-cols.reduce((n,c)=>n+c.width,0);
 let x=margin+productWidth;for(const c of cols){c.x=x;c.center=x+c.width/2;x+=c.width;}
 const out=[],green='#244d3e',ink='#24392f',muted='#5b6d63',line='#dce5df';
 const rect=(x,y,w,h,fill,r=0)=>out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
 const text=(s,x,y,{size=26,color=ink,bold=false,anchor='start'}={})=>out.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}" text-anchor="${anchor}">${esc(s)}</text>`);
 const wrapped=(s,x,y,w,{size=26,color=ink,bold=false}={})=>{const ls=lines(s,w,size);ls.forEach((v,i)=>text(v,x,y+i*(size+8),{size,color,bold}));return ls.length*(size+8);};
 const rule=y=>out.push(`<path d="M${margin} ${y}H${width-margin}" stroke="${line}"/>`);
 rect(0,0,width,12,green);text('REPORTE DIARIO',margin,75,{size:22,color:muted,bold:true});
 text(d.name,margin,135,{size:48,bold:true});
 const date=new Intl.DateTimeFormat('es-EC',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d.day+'T12:00:00Z'));
 text(date,margin,182,{size:25,color:muted});
 if(logo)out.push(`<image x="${width-292}" y="46" width="220" height="105" href="${logo}"/>`);
 else text(d.unit_id==='marjorie-bosque'?'SEBASTIÁN’S':'MARJORIE BOTAS',width-margin,70,{size:22,color:green,bold:true,anchor:'end'});
 const cardW=(body-36)/3;
 [['VENTA TOTAL',money(d.totals.sales)],['PRODUCTOS',d.totals.quantity??'Por completar'],['COMISIÓN CALCULADA',money(d.totals.commission)]].forEach(([label,value],i)=>{const cx=margin+i*(cardW+18);rect(cx,221,cardW,122,i===0?green:'#f0f5f1',16);text(label,cx+23,258,{size:20,color:i===0?'#dbe9e0':muted,bold:true});text(value,cx+23,313,{size:39,bold:true,color:i===0?'white':green});});
 let y=390;text('VENTAS · DETALLE POR PRODUCTO',margin,y,{size:23,bold:true});y+=23;
 rect(margin,y,body,62,green,7);text('Producto',margin+16,y+40,{color:'white',size:23,bold:true});
 for(const c of cols)text(c.label,c.center,y+40,{color:'white',size:22,bold:true,anchor:'middle'});y+=62;
 if(!d.rows.length){rect(margin,y,body,76,'#f7f9f7');text('Sin ventas registradas para este día.',margin+16,y+47,{color:muted});y+=76;}
 d.rows.forEach((r,i)=>{
  const product=lines(r.product,productWidth-34,26),sizes=lines(r.size||'—',65,22),h=Math.max(68,product.length*34+22,sizes.length*30+22);
  rect(margin,y,body,h,i%2?'#fff':'#f3f6f3');product.forEach((s,j)=>text(s,margin+16,y+37+j*34,{size:26}));
  for(const c of cols){
   if(c.key==='size'){sizes.forEach((s,j)=>text(s,c.center,y+37+j*30,{size:22,anchor:'middle'}));continue;}
   const value=c.seller?(r.seller===c.seller?smallMoney(r.commission):'—'):c.key==='quantity'?(r.quantity??'—'):smallMoney(r[c.key]);
   text(value,c.center,y+37,{size:23,anchor:'middle',color:c.seller?green:ink,bold:!!c.seller});
  }
  y+=h;rule(y);
 });
 rect(margin,y,body,66,'#e5eee5',6);text('TOTAL',margin+16,y+42,{bold:true});
 for(const c of cols){const value=c.key==='size'?'':c.seller?money(d.sellers.find(s=>s.name===c.seller).commission):c.key==='quantity'?(d.totals.quantity??'—'):money(d.totals[c.key]);text(value,c.center,y+42,{size:23,anchor:'middle',bold:true});}y+=100;
 y+=wrapped(d.commission_rule,margin,y,body,{size:22,color:muted});
 if(d.totals.other)y+=wrapped('Otros agrupa PayPhone y otros medios de pago registrados.',margin,y+5,body,{size:22,color:muted});
 y+=24;
 const section=(title,rows,total)=>{
  rect(margin,y,body,49,'#eef3ed',7);text(title,margin+16,y+33,{size:23,bold:true});text(money(total),width-margin-16,y+33,{size:24,bold:true,anchor:'end'});y+=68;
  if(!rows.length){text('Sin registros.',margin+16,y+15,{size:24,color:muted});y+=45;}
  for(const r of rows){const h=wrapped(r.description,margin+16,y+15,body-235,{size:25});text(money(r.amount_cents),width-margin-16,y+15,{size:25,anchor:'end'});y+=Math.max(44,h+12);rule(y-13);}
  y+=20;
 };
 section('GASTOS REGISTRADOS',d.expenses,d.totals.expenses);
 section('ENTREGAS / DEPÓSITOS DESDE CAJA',d.remittances,d.totals.remittances);
 y+=wrapped('Las entregas son informativas: no se descuentan otra vez de las ventas.',margin,y,body,{size:22,color:muted});y+=22;
 rect(margin,y,body,94,'#f0f5f1',12);text('VENTA MENOS GASTOS REGISTRADOS',margin+22,y+36,{size:21,bold:true});text(money(d.totals.sales-d.totals.expenses),width-margin-22,y+61,{size:39,color:green,bold:true,anchor:'end'});text('No es utilidad ni saldo de caja.',margin+22,y+69,{size:22,color:muted});y+=137;
 text('OBSERVACIONES',margin,y,{size:23,bold:true});y+=38;y+=wrapped(d.note||'Sin observaciones.',margin,y,body,{size:25,color:d.note?ink:muted});
 if(d.warnings.length){y+=25;for(const w of d.warnings)y+=wrapped(w,margin,y,body,{size:23,color:'#805620'});}
 y+=75;const height=Math.max(Math.round(width*1.414),y+65);
 if(width*height>30000000)throw Object.assign(new Error('El reporte es demasiado extenso para una imagen legible. Contacta a administración para revisar el detalle.'),{status:422});
 rule(height-82);text('GEMA FINANZAS · Según los registros disponibles',margin,height-43,{size:20,color:muted});
 const stamp=new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(d.generated_at));
 text('Generado '+stamp,width-margin,height-43,{size:20,color:muted,anchor:'end'});
 return {width,height,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="white"/><g font-family="DejaVu Sans,Arial,sans-serif">${out.join('')}</g></svg>`};
}
const logos=new Map();
async function brandLogo(unit){
 const brand=unit==='marjorie-bosque'?'bosque':'marjorie';if(logos.has(brand))return logos.get(brand);
 try{const path=brand==='bosque'?'../../frontend/public/content-studio/brands/sebastians-transparent.png':'../../frontend/public/marjorie-botas-logo-transparent.png';const bytes=await readFile(new URL(path,import.meta.url));const png=await sharp(bytes).trim().resize(440,210,{fit:'inside'}).png().toBuffer();const value='data:image/png;base64,'+png.toString('base64');logos.set(brand,value);return value;}catch{return null;}
}
export async function dailySheetPng(model){const rendered=dailySheetSvg(model,{logo:await brandLogo(model.unit_id)});return sharp(Buffer.from(rendered.svg)).png().toBuffer();}
