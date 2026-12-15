import assert from 'node:assert/strict';
import fs from 'node:fs';import express from 'express';import Database from 'better-sqlite3';import sharp from 'sharp';
import {chromium} from '../data/ui-tools/node_modules/playwright/index.mjs';
import {initFinanceDb,financeDay,passwordHash} from '../src/finance-db.js';import {seedFinanceDemo} from '../src/finance-demo.js';import {registerFinanceRoutes} from '../src/finance-routes.js';import {initProfileAccess} from '../src/finance-profile-access.js';
import {importSale} from '../src/finance-service.js';import {retailEntry} from '../src/finance-retail.js';
process.env.NODE_ENV='test';process.env.FINANCE_DEMO='0';process.env.FINANCE_INTERNAL_SYNC_ENABLED='0';process.env.FINANCE_DOCUMENT_KEY='ux-fixture-daily-sheet-only-at-least-32-characters';delete process.env.FINANCE_ADMIN_PASSWORD;delete process.env.OPENAI_API_KEY;
const db=new Database(':memory:');initFinanceDb(db);seedFinanceDemo(db);const app=express();app.use(express.json({limit:'10mb'}));registerFinanceRoutes(app,db);initProfileAccess(db,{seedAccounts:true});app.use(express.static('frontend/dist'));app.get('/finanzas/*',(_,r)=>r.sendFile(process.cwd()+'/frontend/dist/index.html'));const server=app.listen(4205,'127.0.0.1');
const profiles=[['marlon','Marlon','owner'],['belen','Belén','collector','bosque'],['martha','Martha','collector','bosque'],['lili','Liliana','collector','norte'],['selena','Selena','collector','sur'],['nayeli','Nayely','collector','valle'],['yamileth','Yamileth','collector','valle'],['yajaira','Yajaira','collector','norte']];
for(const [username,name,role,unit] of profiles){db.prepare('DELETE FROM finance_members WHERE username=?').run(username);db.prepare('INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,?,?,?)').run(name,username,passwordHash('Fixture8'),role,'["marjorie"]',JSON.stringify(unit?['marjorie-'+unit]:[]));if(unit)db.prepare('INSERT OR REPLACE INTO finance_staff_schedule VALUES (?,?,?,0,?)').run(financeDay(),name,'marjorie-'+unit,'fixture');}
db.prepare('DELETE FROM finance_sales').run();let id=0;
for(const [price,seller,method,product,size] of [[3900,'Belén','card','3B prensado negro','35'],[13800,'Belén','card','A1 230 cuero negro','36'],[12000,'Martha','cash','LP 239 cuero café','39'],[14800,'Belén','transfer','RS 238 cuero café','37'],[7400,'Belén','transfer','TD 113 miel / negro','37'],[9800,'Martha','card','L15 cuero negro','38'],[4900,'Martha','card','MY 22 suiza café','38'],[3800,'Martha','card','Caña gamuza',''],[11200,'Martha','card','PS 244 negro gamuza','37'],[7000,'Martha','card','TD 050 rojo','36']])importSale(db,{external_id:'fixture-'+(++id),source_system:'alfabusiness',business_id:'marjorie',unit_id:'marjorie-bosque',day:financeDay(),total_cents:price,state:'active',source_updated_at:new Date().toISOString(),document_number:'FACT-'+id,payments:[{method,amount_cents:price}],retail:{items:[{product,size,seller,quantity:1,unit_price_cents:price}]}});
const owner={username:'marlon',name:'Marlon',role:'owner',business_ids:['marjorie'],unit_ids:[]};
for(const [category,amount,description] of [['internet',4798,'Pago de internet'],['otros',413,'Caramelos']])retailEntry(db,owner,{unit_id:'marjorie-bosque',day:financeDay(),kind:'expense',amount_cents:amount,description,category,request_id:description});
const out='backend/data/ux-audit/daily-sheet';fs.mkdirSync(out,{recursive:true});
const axe=fs.readFileSync('backend/data/ui-tools/node_modules/axe-core/axe.min.js','utf8'),browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}),errors=[];
try{
 for(const [username,,,unit] of profiles.filter(p=>p[3])){
  const context=await browser.newContext({bypassCSP:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await context.request.post('http://127.0.0.1:4205/api/finance/login',{headers:{'X-Finance-Request':'1'},data:{username,password:'Fixture8'}});await page.goto('http://127.0.0.1:4205/finanzas/locales');await page.getByRole('button',{name:'Reporte en una imagen',exact:true}).click();
  await page.getByRole('img',{name:/Reporte diario completo/}).waitFor();
  const forbidden=await context.request.get('http://127.0.0.1:4205/api/finance/retail/daily-sheet.png?unit_id='+(unit==='bosque'?'marjorie-sur':'marjorie-bosque')+'&day='+financeDay());assert.equal(forbidden.status(),403);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.addScriptTag({content:axe});const violations=await page.evaluate(async()=> (await axe.run('.gr-sheet-modal',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})));assert.deepEqual(violations,[]);
  if(username==='belen'){
   await page.getByLabel('Observaciones del día').fill('Favor fabricar RS 238. Cliente regresa el miércoles.');assert.equal(await page.getByRole('button',{name:'Compartir imagen',exact:true}).count(),0);
   await page.getByRole('button',{name:'Actualizar imagen',exact:true}).click();await page.getByRole('button',{name:'Compartir imagen',exact:true}).waitFor();
   const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Guardar imagen',exact:true}).click();const file=await dl;await file.saveAs(out+'/reporte-demo.png');assert.match(file.suggestedFilename(),/\.png$/);const meta=await sharp(out+'/reporte-demo.png').metadata();assert.ok(meta.width>=1440);assert.ok(meta.height>=2000);
   await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sharedReport={name:data.files[0].name,type:data.files[0].type,size:data.files[0].size};}});});
   await page.getByRole('button',{name:'Compartir imagen',exact:true}).click();assert.equal((await page.evaluate(()=>window.sharedReport)).type,'image/png');
   await page.screenshot({path:out+'/mobile-preview.png'});await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();await page.getByRole('button',{name:'Reporte en una imagen',exact:true}).click();await page.getByRole('img',{name:/Reporte diario completo/}).waitFor();assert.match(await page.getByLabel('Observaciones del día').inputValue(),/RS 238/);
  }
  console.log(username+': image, local access, no overflow, axe OK');await context.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.closeAllConnections();server.close();db.close();}
