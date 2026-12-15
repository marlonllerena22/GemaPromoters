import assert from 'node:assert/strict';
import {importSale} from '../src/finance-service.js';
// Isolated UX regression: in-memory database and local HTTP server only.
import fs from 'node:fs';import express from 'express';import Database from 'better-sqlite3';
import {chromium} from '../data/ui-tools/node_modules/playwright/index.mjs';
import {initFinanceDb,financeDay,passwordHash} from '../src/finance-db.js';import {seedFinanceDemo} from '../src/finance-demo.js';import {registerFinanceRoutes} from '../src/finance-routes.js';import {initProfileAccess} from '../src/finance-profile-access.js';
process.env.NODE_ENV='test';process.env.FINANCE_DEMO='0';process.env.FINANCE_INTERNAL_SYNC_ENABLED='0';process.env.FINANCE_DOCUMENT_KEY='ux-isolated-fixture-key-at-least-32-characters';delete process.env.FINANCE_ADMIN_PASSWORD;delete process.env.OPENAI_API_KEY;
const db=new Database(':memory:');initFinanceDb(db);seedFinanceDemo(db);const app=express();app.use(express.json({limit:'10mb'}));registerFinanceRoutes(app,db);initProfileAccess(db,{seedAccounts:true});app.use(express.static('frontend/dist'));app.get('/finanzas/*',(_,r)=>r.sendFile(process.cwd()+'/frontend/dist/index.html'));const server=app.listen(4203,'127.0.0.1');
const profiles=[['marlon','Marlon','owner'],['morelia','Morelia','collector'],['german','Germán','viewer'],['normita','Normita','collector'],['ana','Bodega','collector'],['lili','Liliana','collector','norte'],['belen','Belén','collector','bosque'],['selena','Selena','collector','sur'],['martha','Martha','collector','norte'],['nayeli','Nayely','collector','valle'],['yamileth','Yamileth','collector','valle']];
for(const [username,name,role,unit] of profiles){db.prepare('DELETE FROM finance_members WHERE username=?').run(username);db.prepare('INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids,work_view) VALUES (?,?,?,?,?,?,?)').run(name,username,passwordHash('Fixture8'),role,'["marjorie","producalza","gemashow","personal"]',JSON.stringify(unit?['marjorie-'+unit]:[]),username==='german'?1:0);if(unit)db.prepare('INSERT OR REPLACE INTO finance_staff_schedule VALUES (?,?,?,0,?)').run(financeDay(),name,'marjorie-'+unit,'fixture');}

db.prepare('DELETE FROM finance_sales').run();
for(const [i,unit] of ['marjorie-norte','marjorie-sur','marjorie-bosque'].entries()){
 importSale(db,{external_id:'retail-fixture-'+i,source_system:'alfabusiness',business_id:'marjorie',unit_id:unit,day:financeDay(),total_cents:(i+1)*18800,refunded_cents:0,state:'active',document_number:'FACT-'+i,source_updated_at:new Date().toISOString(),payments:[{method:i===0?'cash':i===1?'transfer':'card',amount_cents:(i+1)*18800}],retail:{items:[{quantity:i+1,unit_price_cents:18800,product:'Bota de prueba',size:'38',seller:i===0?'Liliana':i===1?'Selena':'Belén'}]}});
}
const out='backend/data/ux-audit/retail-dec15';fs.mkdirSync(out,{recursive:true});
const axe=fs.readFileSync('backend/data/ui-tools/node_modules/axe-core/axe.min.js','utf8');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});const results=[],errors=[];
async function inspect(page,id){
 await page.addScriptTag({content:axe});const violations=await page.evaluate(async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})));
 const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,tableBottom:document.querySelector('.gr-compare-board')?.getBoundingClientRect().bottom,viewport:innerHeight}));
 await page.screenshot({path:out+'/'+id+'.png'});results.push({id,layout,violations});console.log(id,JSON.stringify({layout,violations}));assert.equal(layout.overflow,false);assert.deepEqual(violations,[]);
}
try{
 for(const username of ['marlon','morelia','german','selena']){
  const context=await browser.newContext({bypassCSP:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  await context.request.post('http://127.0.0.1:4203/api/finance/login',{headers:{'X-Finance-Request':'1'},data:{username,password:'Fixture8'}});await page.goto('http://127.0.0.1:4203/finanzas/locales');
  if(username==='selena'){
   await page.locator('.gr-local-sheet').waitFor();assert.equal(await page.getByRole('region',{name:'Comparación de locales'}).count(),0);assert.equal(await page.getByText('Neto estimado',{exact:true}).count(),0);await inspect(page,'staff-local');
  }else{
   await page.getByRole('region',{name:'Comparación de locales'}).waitFor();await inspect(page,username+'-overview');
   assert.equal(await page.getByRole('button',{name:/Ver reporte de/}).count(),4);
   await page.getByRole('button',{name:'Resultado',exact:true}).click();await inspect(page,username+'-result');
   await page.getByRole('button',{name:'Formas de pago',exact:true}).click();assert.equal(await page.locator('.gr-compare-table tbody tr').count(),4);
   if(username==='marlon'){
    await page.getByRole('button',{name:'Semanal',exact:true}).click();await page.getByRole('region',{name:'Comparación de locales'}).waitFor();await page.getByRole('button',{name:'Ventas',exact:true}).click();await page.getByLabel('Comparar venta menos gastos').check();await page.getByRole('button',{name:'Ver día a día',exact:true}).click();assert.equal(await page.locator('.gr-compare-days tbody tr').count(),7);
    await page.getByRole('button',{name:'Ver reporte de Sur',exact:true}).click();await page.locator('.gr-week-sheet').waitFor();await page.getByRole('button',{name:'Locales',exact:true}).click();await page.getByRole('region',{name:'Comparación de locales'}).waitFor();assert.equal(await page.getByRole('button',{name:'Semanal',exact:true}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Mensual',exact:true}).click();await page.getByRole('button',{name:'PDF mensual',exact:true}).waitFor();await inspect(page,'monthly');
    const download=page.waitForEvent('download');await page.getByRole('button',{name:'PDF mensual',exact:true}).click();assert.match((await download).suggestedFilename(),/reporte-locales/);
    await page.getByRole('button',{name:'Diario',exact:true}).click();await page.getByRole('region',{name:'Comparación de locales'}).waitFor();await page.setViewportSize({width:844,height:390});await inspect(page,'landscape');await page.setViewportSize({width:1440,height:1000});await inspect(page,'desktop');
   }
  }
  await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{fs.writeFileSync(out+'/results.json',JSON.stringify({results,errors},null,2));await browser.close();server.closeAllConnections();server.close();db.close();}
