import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import {initFinanceDb} from '../src/finance-db.js';
import {importSale} from '../src/finance-service.js';
import {initRetail,retailDailySheet,saveRetailDailyNote,retailEntry,retailReport} from '../src/finance-retail.js';
import {dailySheetSvg,dailySheetPng} from '../src/finance-retail-daily-sheet.js';
const owner={username:'marlon',name:'Marlon',role:'owner',business_ids:['marjorie'],unit_ids:[]};
const day='2026-12-12',unit='marjorie-bosque',staff={...owner,username:'belen',name:'Belén',role:'collector',unit_ids:[unit]};
function fixture(t){const db=new Database(':memory:');initFinanceDb(db);initRetail(db);t.after(()=>db.close());
 let n=0;const sale=(price,seller='Belén',method='card',product='Bota cuero negro')=>importSale(db,{external_id:'sheet-'+(++n),source_system:'alfabusiness',business_id:'marjorie',unit_id:unit,day,total_cents:price,refunded_cents:0,state:'active',document_number:'FACT-'+n,source_updated_at:day+'T20:00:00Z',payments:[{method,amount_cents:price}],retail:{items:[{product,size:'38',quantity:1,seller,unit_price_cents:price}]}});
 return {db,sale,model:()=>retailDailySheet(db,staff,{day,unit_id:unit})};}
test('one local image keeps per-seller commissions, every payment, expenses and informational remittances separate',async t=>{
 const f=fixture(t);for(const [p,s,m] of [[3900,'Belén','card'],[13800,'Belén','card'],[12000,'Martha','cash'],[14800,'Belén','transfer'],[7400,'Belén','transfer'],[9800,'Martha','card'],[4900,'Martha','card'],[3800,'Martha','card'],[11200,'Martha','card'],[7000,'Martha','card']])f.sale(p,s,m);
 for(const [category,amount,description] of [['internet',4798,'Internet'],['otros',413,'Caramelos']])retailEntry(f.db,staff,{unit_id:unit,day,kind:'expense',amount_cents:amount,description,category,request_id:description});
 retailEntry(f.db,staff,{unit_id:unit,day,kind:'remittance',amount_cents:10000,description:'Entrega a Marlon',request_id:'entrega'});
 retailEntry(f.db,owner,{unit_id:unit,day,kind:'opening',amount_cents:648,description:'Fondo reservado',request_id:'fondo'});
 const d=f.model();assert.equal(d.totals.sales,88600);assert.equal(d.totals.expenses,5211);assert.equal(d.totals.sales-d.totals.expenses,83389);assert.equal(d.totals.remittances,10000);
 assert.equal(d.totals.cash,12000);assert.equal(d.totals.transfer,22200);assert.equal(d.totals.card,54400);assert.equal(d.rows.length,10);
 assert.deepEqual(d.sellers,[{name:'Belén',commission:525},{name:'Martha',commission:575}]);
 assert.equal(d.totals.commission,1100);assert.match(d.commission_rule,/60 pares/);
 const json=JSON.stringify(d);for(const key of ['balance_cents','opening_cents','unit_cost_cents','salary_cents','margin_cents','card_fee_cents'])assert.equal(json.includes(key),false);
 assert.equal(retailReport(f.db,staff,{day,unit_id:unit,mode:'day'}).stores[0].notebook.commissions,undefined);
 const {svg,width,height}=dailySheetSvg(d);assert.match(svg,/Belén/);assert.match(svg,/Martha/);assert.equal(svg.includes('Fondo reservado'),false);
 const png=await dailySheetPng(d),meta=await sharp(png).metadata();assert.equal(meta.format,'png');assert.equal(meta.width,width);assert.equal(meta.height,height);
});
test('all seven staff can export only their authorized local; no aggregate export or manager data',t=>{
 const f=fixture(t);f.sale(7000);
 for(const username of ['belen','martha','lili','nayeli','yamileth','selena','yajaira']){
  const u={...staff,username};assert.equal(retailDailySheet(f.db,u,{day,unit_id:unit}).rows.length,1);
  assert.throws(()=>retailDailySheet(f.db,u,{day,unit_id:'marjorie-sur'}),/acceso/);
  assert.throws(()=>retailDailySheet(f.db,u,{day,unit_id:'all'}),/local/);
 }
 assert.equal(JSON.stringify(retailDailySheet(f.db,owner,{day,unit_id:unit})).includes('balance_cents'),false);
});
test('observations are scoped, versioned, bounded, escaped and never create money',t=>{
 const f=fixture(t);f.sale(10360);const note='Entregar <script> & revisar "pedido"\nCliente volverá mañana.';
 const saved=saveRetailDailyNote(f.db,staff,{unit_id:unit,day,note,version:0});assert.equal(saved.version,1);
 assert.equal(f.model().note,note);assert.match(dailySheetSvg(f.model()).svg,/&lt;script&gt;/);assert.doesNotMatch(dailySheetSvg(f.model()).svg,/<script>/);
 assert.throws(()=>saveRetailDailyNote(f.db,staff,{unit_id:unit,day,note:'Sobrescribir',version:0}),/Otra persona/);
 assert.throws(()=>saveRetailDailyNote(f.db,staff,{unit_id:'marjorie-sur',day,note:'No',version:0}),/acceso/);
 assert.throws(()=>saveRetailDailyNote(f.db,staff,{unit_id:unit,day,note:'a'.repeat(1201),version:1}),/1.200/);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_movements').get().n,0);
 assert.equal(retailDailySheet(f.db,staff,{day:'2026-12-11',unit_id:unit}).note,'');
});
test('long days stay in a single image with all rows; empty and missing-detail days are explicit',t=>{
 const f=fixture(t);assert.match(dailySheetSvg(f.model()).svg,/Sin ventas registradas/);
 for(let i=0;i<80;i++)f.sale(7000,i%2?'Martha':'Belén','card','Producto '+i+' modelo con descripción larga y material cuero negro');
 const d=f.model(),r=dailySheetSvg(d);assert.equal(d.rows.length,80);assert.match(r.svg,/Producto 79/);assert.ok(r.height>6000);assert.equal((r.svg.match(/<svg /g)||[]).length,1);
 importSale(f.db,{external_id:'missing',source_system:'alfabusiness',business_id:'marjorie',unit_id:unit,day,total_cents:5000,state:'active',source_updated_at:day+'T22:00:00Z',payments:[{method:'cash',amount_cents:5000}]});
 assert.equal(f.model().totals.commission,null);assert.match(f.model().warnings.join(' '),/por completar/);
});
