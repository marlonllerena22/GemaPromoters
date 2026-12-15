import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initFinanceDb} from '../src/finance-db.js';
import {importSale} from '../src/finance-service.js';
import {initRetail,retailReport,retailPeriod,retailSettings,saveRetailDetails,saveRetailSettings,retailAttendance,retailEntry,editRetailExpense} from '../src/finance-retail.js';
import {normalizeAlfaBusinessSale} from '../src/finance-alfabusiness.js';
import {defaultRetailSettings,tierCommission,allocateCents} from '../../shared/finance-retail.mjs';
import {retailMonthlyPdf} from '../src/finance-retail-pdf.js';
import {financeSupportCheck} from '../src/finance-support-check.js';
import {initFinanceOperationsDb} from '../src/finance-operations-db.js';
import {encryptDocument,decryptDocument} from '../src/finance-ai.js';
import crypto from 'node:crypto';
const owner={username:'marlon',name:'Marlon',role:'owner',business_ids:['marjorie'],unit_ids:[]};
const more={...owner,username:'morelia',role:'collector'},staff={...owner,username:'selena',role:'collector',unit_ids:['marjorie-sur']};
const day='2026-10-10';
function fixture(t){const db=new Database(':memory:');initFinanceDb(db);initRetail(db);t.after(()=>db.close());let n=0;
 const sale=(quantity,price=7000,unit='marjorie-sur',extra={})=>{const body={external_id:String(++n),source_system:'alfabusiness',business_id:'marjorie',unit_id:unit,day,total_cents:quantity*price,refunded_cents:0,state:'active',source_updated_at:'2026-10-10T20:00:00Z',payments:[{method:'cash',amount_cents:quantity*price}],...extra};const result=importSale(db,body);return {id:result.id,body};};
 const detail=(s,quantity,price=7000,extra={})=>saveRetailDetails(db,owner,s.id,{items:[{quantity,unit_price_cents:price,product:'Botín',seller:'Selena',producalza:true,...extra}]});
 const report=(user=owner,mode='month',unit='marjorie-sur')=>retailReport(db,user,{day,mode,unit_id:unit});return {db,sale,detail,report};}

test('canonical local allows a descriptive branch name; all four invoice routes retain details and idempotency',t=>{
 const f=fixture(t);
 for(const [i,unit] of ['marjorie-norte','marjorie-sur','marjorie-valle','marjorie-bosque'].entries()){
  const payload={event:'sale.upserted',unit_id:unit,local:unit,sale:{id:8000+i,total:70,invoice_number:'INV-'+i,branch_name:'Nombre comercial distinto '+i,updated_at:'2026-10-10T20:00:00Z',sold_at:'2026-10-10T12:00:00-05:00',status:{is_voided:false,invoice_status:'invoiced'},payments:[],payment_methods:[{method:'tarjeta',amount:70}],retail:{items:[{product:'Botín',sku:'RS600',size:'36',quantity:1,unit_price_cents:7000,seller:'Nayely'}]}}};
  const normalized=normalizeAlfaBusinessSale(payload);assert.equal(normalized.unit_id,unit);
  importSale(f.db,normalized);assert.equal(importSale(f.db,normalized).ignored,true);
  const s=f.report(owner,'day',unit).stores[0];assert.equal(s.sales.count,1);assert.equal(s.sales.entries[0].items[0].size,'36');assert.equal(s.invoicing.missing_details,0);assert.equal(s.invoicing.missing_documents,0);assert.equal(s.invoicing.payment_mismatches,0);
  assert.throws(()=>normalizeAlfaBusinessSale({...payload,local:unit==='marjorie-valle'?'marjorie-sur':'marjorie-valle'}),/diferentes/);
  assert.throws(()=>normalizeAlfaBusinessSale({...payload,unit_id:'no-existe'}),/Local no reconocido/);
 }
});
test('report distinguishes a store without a feed from a period without sales and never exposes feed/management data to staff',t=>{
 const f=fixture(t);f.sale(1);
 const report=f.report(owner,'day','all');assert.equal(report.stores.find(s=>s.unit_id==='marjorie-valle').invoicing.state,'awaiting_first_sale');
 const next=retailReport(f.db,owner,{day:'2026-10-11',mode:'day',unit_id:'marjorie-sur'}).stores[0];assert.equal(next.sales.count,0);assert.equal(next.invoicing.received_sales,1);
 const mine=f.report(staff,'day','marjorie-sur').stores[0];assert.equal(mine.invoicing,undefined);assert.equal(mine.management,undefined);assert.equal(mine.cash.hidden,true);
});

test('commission is visible per pair and seller before the target, without adding it to payroll or costs',t=>{
 const f=fixture(t),a=f.sale(2);f.detail(a,2);
 let r=f.report().stores[0],n=r.notebook;
 assert.equal(n.totals.calculated_commission_cents,200);
 assert.equal(n.totals.pending_commission_cents,200);
 assert.equal(n.totals.commission_cents,0);
 assert.equal(r.management.commission_cents,0);
 assert.equal(n.totals.margin_cents,14000-7600);
 assert.deepEqual(n.commissions.sellers,[{name:'Selena',pairs:2,calculated_cents:200,earned_cents:0,pending_cents:200}]);
 const b=f.sale(57);f.detail(b,57,7000,{seller:'Yamileth'});
 assert.equal(f.report().stores[0].notebook.totals.commission_cents,0);
 const c=f.sale(1,7000,'marjorie-sur',{payments:[{method:'card',amount_cents:7000}]});f.detail(c,1);
 r=f.report().stores[0];n=r.notebook;
 assert.equal(n.totals.calculated_commission_cents,6000);
 assert.equal(n.totals.commission_cents,6000);
 assert.equal(n.totals.pending_commission_cents,0);
 assert.equal(r.management.commission_cents,6000);
 assert.equal(n.commissions.sellers.find(x=>x.name==='Selena').earned_cents,300);
 assert.equal(n.commissions.sellers.find(x=>x.name==='Yamileth').earned_cents,5700);
 assert.equal(n.totals.margin_cents,420000-228000-609-6000);
});

test('daily estimate deducts calculated commission and card fee, leaving product costs to monthly management',t=>{
 const f=fixture(t),a=f.sale(1,18800,'marjorie-bosque',{payments:[{method:'card',amount_cents:18800}]});
 f.detail(a,1,18800,{seller:'Belén'});
 let r=f.report(owner,'day','marjorie-bosque');
 assert.equal(r.stores[0].notebook.rows[0].card_fee_cents,1636);
 assert.equal(r.stores[0].notebook.rows[0].after_fees_cents,16864);
 assert.equal(r.stores[0].notebook.totals.after_fees_cents,16864);
 assert.equal(r.stores[0].management.commission_cents,0); // payroll still requires 60 pairs
 assert.equal(f.report(owner,'month','marjorie-bosque').stores[0].management.producalza_cents,3800);
 // An unknown supplier cost cannot prevent calculating commission and bank fee.
 const b=f.sale(1,7000,'marjorie-sur',{retail:{items:[{product:'Botín',seller:'Selena',quantity:1,unit_price_cents:7000}]},payments:[{method:'transfer',amount_cents:7000}]});
 r=f.report(owner,'day');assert.equal(r.stores[0].notebook.totals.cost_cents,null);
 assert.equal(r.stores[0].notebook.rows.find(x=>x.sale_id===b.id).after_fees_cents,6900);
});

test('financial detail is server-private for all store staff in every report mode',t=>{
 const f=fixture(t),a=f.sale(1);f.detail(a,1);
 const privateKeys=['commission_cents','calculated_commission_cents','pending_commission_cents','commission_eligible','card_fee_cents','after_fees_cents','cost_cents','unit_cost_cents','margin_cents'];
 for(const username of ['selena','belen','lili','martha','yamileth','nayeli','yajaira'])for(const mode of ['day','week','month']){
  const r=f.report({...staff,username},mode).stores[0],n=r.notebook;
  assert.equal('management' in r,false);assert.equal('commissions' in n,false);
  for(const key of privateKeys){assert.ok(n.rows.every(x=>!(key in x)),username+': '+key);assert.equal(key in n.totals,false);}
  assert.equal(n.totals.total_cents,7000);
 }
 for(const user of [owner,more,{...owner,username:'german',role:'viewer'}]){
  const n=f.report(user,'day').stores[0].notebook;
  assert.equal(n.totals.after_fees_cents,6900);assert.equal(n.commissions.calculated_cents,100);
 }
});

test('calculated commission uses Sebastian tiers, counts card sales, and stays unknown when detail is missing',t=>{
 const f=fixture(t),a=f.sale(1,18800,'marjorie-bosque',{payments:[{method:'card',amount_cents:18800}]});f.detail(a,1,18800,{seller:'Belén'});
 let n=f.report(owner,'day','marjorie-bosque').stores[0].notebook;
 assert.equal(n.rows[0].calculated_commission_cents,300);assert.equal(n.rows[0].commission_cents,0);
 assert.equal(n.commissions.sellers[0].name,'Belén');assert.equal(n.commissions.complete,true);
 const b=f.sale(1,7000,'marjorie-bosque');
 n=f.report(owner,'month','marjorie-bosque').stores[0].notebook;
 assert.equal(n.totals.calculated_commission_cents,null);assert.equal(n.commissions.complete,false);
 assert.equal(n.commissions.calculated_cents,300);assert.equal(n.commissions.earned_cents,0);
 assert.equal(n.commissions.sellers[0].calculated_cents,300);
 assert.equal(n.rows.find(x=>x.sale_id===b.id).calculated_commission_cents,null);
 // A different store reaching 60 cannot enable Bosque commissions.
 const c=f.sale(60);f.detail(c,60);
 assert.equal(f.report(owner,'month','marjorie-bosque').stores[0].notebook.rows[0].commission_cents,0);
 assert.equal(f.report(owner,'month','marjorie-bosque').stores[0].sales.thresholds[0].pairs,1);
 const next=retailReport(f.db,owner,{day:'2026-11-01',mode:'month',unit_id:'marjorie-bosque'}).stores[0];
 assert.equal(next.notebook.totals.calculated_commission_cents,0);
});

test('commission support check is encrypted, expiring, once-only and does not write financial records',t=>{
 const f=fixture(t);initFinanceOperationsDb(f.db);
 f.db.prepare('INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,?,?,?)').run('Marlon','marlon','not-a-login','owner','["marjorie"]','[]');
 const a=f.sale(1);f.detail(a,1);
 const before=f.db.prepare('SELECT * FROM finance_sales').all(),old=process.env.FINANCE_DOCUMENT_KEY;
 process.env.FINANCE_DOCUMENT_KEY='retail-support-fixture-key-32characters';
 t.after(()=>{if(old===undefined)delete process.env.FINANCE_DOCUMENT_KEY;else process.env.FINANCE_DOCUMENT_KEY=old;});
 const logs=[];t.mock.method(console,'info',s=>logs.push(s));t.mock.method(console,'warn',()=>{});
 const job={kind:'retail-commissions-v1',id:crypto.randomUUID(),day,expires_at:new Date(Date.now()+60000).toISOString()};
 const seal=j=>encryptDocument(Buffer.from(JSON.stringify(j))).toString('base64'),payload=seal(job);
 assert.deepEqual(financeSupportCheck(f.db,payload),{completed:true});
 assert.equal(financeSupportCheck(f.db,payload),null);
 const result=JSON.parse(decryptDocument(Buffer.from(logs.map(x=>x.split('|')[3]).join(''),'base64')).toString());
 assert.equal(result.stores.find(s=>s.unit_id==='marjorie-sur').calculated_cents,100);
 assert.equal('bankAccounts' in result,false);
 assert.deepEqual(f.db.prepare('SELECT * FROM finance_sales').all(),before);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);
 assert.deepEqual(financeSupportCheck(f.db,seal({...job,id:crypto.randomUUID(),expires_at:'2020-01-01'})),{completed:false});
});
test('monthly threshold is by pairs, retroactive, and commission is per pair including cards',t=>{const f=fixture(t);const a=f.sale(59);f.detail(a,59);assert.equal(f.report().stores[0].management.commission_cents,0);const b=f.sale(1,7000,'marjorie-sur',{payments:[{method:'card',amount_cents:7000}]});f.detail(b,1);const r=f.report().stores[0];assert.equal(r.management.commission_cents,6000);assert.equal(r.management.producalza_cents,60*3800);assert.equal(r.management.card_fee_cents,609);assert.equal(r.sales.breakdown.cash,59*7000);assert.equal(r.sales.breakdown.card,7000);assert.equal(tierCommission(18800,true),300);assert.equal(tierCommission(7000),100);});
test('net result stays incomplete with missing items; other suppliers are excluded from Producalza',t=>{const f=fixture(t),s=f.sale(1);assert.equal(f.report().total.net_cents,null);f.detail(s,1,7000,{producalza:false,unit_cost_cents:2200});const r=f.report().stores[0];assert.equal(r.management.producalza_cents,0);assert.equal(r.management.other_products_cents,2200);assert.throws(()=>f.detail(s,2),/coincidir/);});
test('salary splits across all stores by days, conserving cents; cannot double-book a day',t=>{const f=fixture(t),s=defaultRetailSettings();s.staff=s.staff.map(x=>({...x,salary_cents:x.name==='Martha'?10001:0}));saveRetailSettings(f.db,more,{month:'2026-10',settings:s});for(const [d,unit] of [['01','marjorie-norte'],['02','marjorie-norte'],['03','marjorie-bosque']])retailAttendance(f.db,more,{day:'2026-10-'+d,unit_id:unit,employee:'Martha',weight:1});assert.throws(()=>retailAttendance(f.db,more,{day:'2026-10-01',unit_id:'marjorie-sur',employee:'Martha',weight:1}),/otro local/);const r=f.report(owner,'month','all');assert.equal(r.stores.reduce((n,x)=>n+x.management.salary_cents,0),10001);assert.deepEqual(allocateCents(10001,[2,1]),[6667,3334]);});
test('cash counts only cash sales and spent cash, remittances are not expenses; retry cannot double-post',t=>{const f=fixture(t);const post=(kind,amount,id,extra={})=>retailEntry(f.db,owner,{request_id:id,unit_id:'marjorie-sur',day,kind,amount_cents:amount,description:'Verificado',counterparty:'Marlon',...extra});post('opening',2000,'opening');f.sale(1,10000);f.sale(1,3000,'marjorie-sur',{payments:[{method:'transfer',amount_cents:3000}]});post('expense',500,'expense',{category:'servientrega'});post('remittance',4000,'remit');post('funding',1000,'fund');const repeat=post('expense',500,'expense',{category:'servientrega'});assert.equal(repeat.duplicate,true);assert.throws(()=>post('expense',600,'expense',{category:'servientrega'}),/otros datos/);const r=f.report().stores[0];assert.equal(r.cash.balance_cents,8500);assert.equal(r.management.operating_cents,500);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);});
test('fixed forecast is replaced by actual expense, payroll advances do not double-reduce profit',t=>{const f=fixture(t),s=defaultRetailSettings();s.fixed=[{unit_id:'marjorie-sur',category:'internet',amount_cents:5300,description:'Internet'}];saveRetailSettings(f.db,owner,{month:'2026-10',settings:s});assert.equal(f.report().stores[0].management.fixed_pending_cents,5300);for(const [id,category,value] of [['internet','internet',5000],['advance','adelantos',2000]])retailEntry(f.db,owner,{request_id:id,unit_id:'marjorie-sur',day,kind:'expense',amount_cents:value,category,description:'Pago real'});const r=f.report().stores[0].management;assert.equal(r.fixed_pending_cents,0);assert.equal(r.operating_cents,5000);});
test('authorization is enforced server-side: own store only, profit hidden, Morelia edit and German read',t=>{const f=fixture(t),s=f.sale(1);f.detail(s,1);const r=f.report(staff);assert.equal('management' in r.stores[0],false);assert.equal('settings' in r,false);assert.equal('unit_cost_cents' in r.stores[0].sales.entries[0].items[0],false);assert.throws(()=>f.report(staff,'month','marjorie-bosque'),e=>e.status===403);assert.throws(()=>saveRetailDetails(f.db,staff,s.id,{}),e=>e.status===403);assert.throws(()=>retailReport(f.db,{...staff,business_ids:['producalza']},{}),e=>e.status===403);assert.equal(f.report(more).can_edit,true);const german={...owner,role:'viewer',username:'german'};assert.equal(f.report(german).can_manage,true);assert.throws(()=>saveRetailSettings(f.db,german,{month:'2026-10'}),e=>e.status===403);});
test('daily commission uses the full month threshold, settings inherit without changing past month',t=>{const f=fixture(t);const a=f.sale(1);f.detail(a,1);const b=f.sale(59,7000,'marjorie-sur',{day:'2026-10-15'});f.detail(b,59);assert.equal(f.report(owner,'day').stores[0].management.commission_cents,100);const s=defaultRetailSettings();s.card_fee_bps=1000;saveRetailSettings(f.db,owner,{month:'2026-11',settings:s});assert.equal(f.report().settings.card_fee_bps,870);assert.deepEqual(retailPeriod({day:'2026-11-01',mode:'week'}),{mode:'week',day:'2026-11-01',from:'2026-10-26',to:'2026-11-01'});});
test('source retail metadata is accepted, invoice payment labels normalized, stale manual items invalidated',t=>{const f=fixture(t);const body={event:'sale.upserted',unit_id:'marjorie-sur',sale:{id:555,total:70,updated_at:'2026-10-10T20:00:00Z',sold_at:'2026-10-10T12:00:00-05:00',status:{is_voided:false,invoice_status:'invoiced'},returns:[],payments:[],payment_methods:[{method:'SIN UTILIZACION DEL SISTEMA FINANCIERO',amount:70}],retail:{items:[{quantity:1,unit_price_cents:7000,seller:'Selena',product:'Botín',producalza:true}]}}};const normalized=normalizeAlfaBusinessSale(body);assert.equal(normalized.payments[0].method,'cash');const r=importSale(f.db,normalized);assert.equal(f.report().stores[0].sales.pairs,1);f.detail({id:r.id},1);importSale(f.db,{...normalized,source_updated_at:'2026-10-11T00:00:00Z',retail:undefined});assert.equal(f.report().stores[0].sales.entries[0].items,null);});
test('correcting a cash expense updates it once, does not create another bank entry, and preserves audit',t=>{const f=fixture(t);retailEntry(f.db,staff,{request_id:'edit-expense',unit_id:'marjorie-sur',day,kind:'expense',amount_cents:500,category:'otros',description:'Compra'});const m=f.db.prepare('SELECT * FROM finance_movements').get();editRetailExpense(f.db,more,m.id,{category:'aseo',amount_cents:700,description:'Desinfectante'});assert.equal(f.report().stores[0].management.operating_cents,700);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_movements').get().n,1);assert.throws(()=>editRetailExpense(f.db,staff,m.id,{category:'aseo',amount_cents:900,description:'Cambio'}),e=>e.status===403);});
test('new cash baselines do not erase historical opening balances',t=>{const f=fixture(t);for(const [d,v] of [['2026-09-01',1000],['2026-10-01',2000]])retailEntry(f.db,owner,{request_id:d,unit_id:'marjorie-sur',day:d,kind:'opening',amount_cents:v,description:'Fondo inicial'});const report=d=>retailReport(f.db,owner,{day:d,mode:'day',unit_id:'marjorie-sur'}).stores[0].cash.balance_cents;assert.equal(report('2026-09-10'),1000);assert.equal(report('2026-10-10'),2000);});
test('extras increase earned salary; deductions and advances only reduce payable',t=>{const f=fixture(t),s=defaultRetailSettings();s.staff=s.staff.map(p=>({...p,salary_cents:p.name==='Selena'?50000:0,extras_cents:p.name==='Selena'?3000:0,deductions_cents:p.name==='Selena'?1000:0}));saveRetailSettings(f.db,owner,{month:'2026-10',settings:s});retailAttendance(f.db,owner,{day,unit_id:'marjorie-sur',employee:'Selena',weight:1});retailEntry(f.db,owner,{request_id:'advance-selena',unit_id:'marjorie-sur',day,kind:'expense',amount_cents:10000,category:'adelantos',counterparty:'Selena',description:'Adelanto de sueldo'});const p=f.report().stores[0].management.personnel.find(p=>p.name==='Selena');assert.equal(p.salary_cents,53000);assert.equal(p.payable_cents,42000);assert.equal(f.report().stores[0].management.operating_cents,0);});
test('next month inherits base salary but not variable extras or deductions',t=>{const f=fixture(t),s=defaultRetailSettings();s.staff[0]={...s.staff[0],salary_cents:55000,extras_cents:3000,deductions_cents:1000};s.attendance_complete=true;saveRetailSettings(f.db,owner,{month:'2026-10',settings:s});const next=retailSettings(f.db,'2026-11');assert.equal(next.staff[0].salary_cents,55000);assert.equal(next.staff[0].extras_cents,0);assert.equal(next.staff[0].deductions_cents,0);assert.equal(next.attendance_complete,false);assert.equal(retailSettings(f.db,'2026-10').staff[0].extras_cents,3000);});

test('notebook mixed payments preserve row and column cents, with costs only for management',t=>{
 const f=fixture(t),s=f.sale(3,4001,'marjorie-sur',{payments:[{method:'cash',amount_cents:4000},{method:'transfer',amount_cents:4000},{method:'card',amount_cents:4003}]});
 saveRetailDetails(f.db,owner,s.id,{items:[0,1,2].map(i=>({product:'Par '+i,size:'37',quantity:1,unit_price_cents:4001,seller:'Selena',producalza:true}))});
 const n=f.report().stores[0].notebook;for(const r of n.rows)assert.equal(r.cash+r.transfer+r.card+r.unpaid_cents,r.total_cents);
 assert.equal(n.totals.cash,4000);assert.equal(n.totals.transfer,4000);assert.equal(n.totals.card,4003);assert.equal(n.totals.card_fee_cents,348);assert.equal(n.totals.cost_cents,11400);assert.equal(n.totals.margin_cents,255);
 const privateKeys=['cost_cents','unit_cost_cents','margin_cents','card_fee_cents'];const publicN=f.report(staff).stores[0].notebook;for(const key of privateKeys){assert.ok(publicN.rows.every(r=>!(key in r)));assert.equal(key in publicN.totals,false);}
});

test('daily and weekly include only real expenses, never owner remittances; seven dates including zeros',t=>{
 const f=fixture(t),s=f.sale(1,10000);f.detail(s,1,10000);for(const [kind,value] of [['expense',500],['remittance',4000]])retailEntry(f.db,owner,{request_id:kind,unit_id:'marjorie-sur',day,kind,amount_cents:value,category:'servientrega',description:kind});
 const d=f.report(owner,'day').stores[0].notebook;assert.equal(d.after_expenses_cents,9500);
 const w=f.report(owner,'week').stores[0].notebook;assert.equal(w.days.length,7);assert.equal(w.days.reduce((n,x)=>n+x.sales_cents,0),10000);assert.equal(w.days.reduce((n,x)=>n+x.expenses_cents,0),500);assert.equal(w.days.find(x=>x.day===day).after_expenses_cents,9500);
});

test('rents carry forward by store while keeping earlier configuration and PDF uses report data',async t=>{
 const f=fixture(t),s=defaultRetailSettings();s.fixed=[{unit_id:'marjorie-sur',category:'arriendo',amount_cents:28750,description:'Arriendo mensual'}];saveRetailSettings(f.db,owner,{month:'2026-10',settings:s});
 assert.equal(retailSettings(f.db,'2026-11').fixed[0].amount_cents,28750);s.fixed[0].amount_cents=30000;saveRetailSettings(f.db,owner,{month:'2026-11',settings:s});assert.equal(retailSettings(f.db,'2026-10').fixed[0].amount_cents,28750);assert.equal(retailSettings(f.db,'2027-01').fixed[0].amount_cents,30000);
 const pdf=await retailMonthlyPdf(f.report());assert.equal(pdf.subarray(0,4).toString(),'%PDF');assert.ok(pdf.length>2000);
});


test('external sales need no supplier/cost, and local settings survive unchanged-line replays',t=>{
 const f=fixture(t),item={quantity:60,unit_price_cents:7000,seller:'Selena',product:'Botín',size:'37'};
 const body={external_id:'cost-local',unit_id:'marjorie-sur',day,total_cents:420000,refunded_cents:0,state:'active',source_updated_at:'2026-10-10T20:00:00Z',payments:[{method:'cash',amount_cents:420000}],retail:{items:[item]}};
 const incoming=normalizeAlfaBusinessSale(body);assert.equal(incoming.retail.items[0].producalza,null);assert.equal(incoming.retail.items[0].unit_cost_cents,null);
 const spoof=normalizeAlfaBusinessSale({...body,retail:{items:[{...item,producalza:true,unit_cost_cents:1}]}});assert.equal(spoof.retail.items[0].producalza,null);
 const sale=importSale(f.db,incoming);let r=f.report().stores[0];assert.equal(r.sales.pairs,60);assert.equal(r.management.commission_cents,6000);assert.equal(r.notebook.totals.cost_cents,null);assert.equal(r.notebook.totals.margin_cents,null);assert.ok(r.warnings.some(w=>w.includes('proveedor y costo')));
 assert.throws(()=>saveRetailDetails(f.db,owner,sale.id,{items:[item]}),/proveedor/);
 saveRetailDetails(f.db,owner,sale.id,{items:[{...item,producalza:false,unit_cost_cents:2200}]});r=f.report().stores[0];assert.equal(r.management.other_products_cents,132000);assert.equal(r.management.producalza_cents,0);
 const updated={...body,source_updated_at:'2026-10-11T00:00:00Z',document_number:'invoice-late'};importSale(f.db,normalizeAlfaBusinessSale(updated));r=f.report().stores[0];assert.equal(r.management.other_products_cents,132000);assert.equal(r.sales.count,1);
 const changed={...updated,source_updated_at:'2026-10-12T00:00:00Z',retail:{items:[{...item,product:'Otro producto'}]}};importSale(f.db,normalizeAlfaBusinessSale(changed));assert.equal(f.report().stores[0].notebook.totals.cost_cents,null);
});
