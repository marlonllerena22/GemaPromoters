// Isolated UX regression: in-memory database and local HTTP server only.
import fs from 'node:fs';import express from 'express';import Database from 'better-sqlite3';
import {chromium} from '../data/ui-tools/node_modules/playwright/index.mjs';
import {initFinanceDb,financeDay,passwordHash} from '../src/finance-db.js';import {seedFinanceDemo} from '../src/finance-demo.js';import {registerFinanceRoutes} from '../src/finance-routes.js';import {initProfileAccess} from '../src/finance-profile-access.js';
process.env.NODE_ENV='test';process.env.FINANCE_DEMO='0';process.env.FINANCE_INTERNAL_SYNC_ENABLED='0';process.env.FINANCE_DOCUMENT_KEY='ux-isolated-fixture-key-at-least-32-characters';delete process.env.FINANCE_ADMIN_PASSWORD;delete process.env.OPENAI_API_KEY;
const db=new Database(':memory:');initFinanceDb(db);seedFinanceDemo(db);const app=express();app.use(express.json({limit:'10mb'}));registerFinanceRoutes(app,db);initProfileAccess(db,{seedAccounts:true});app.use(express.static('frontend/dist'));app.get('/finanzas/*',(_,r)=>r.sendFile(process.cwd()+'/frontend/dist/index.html'));const server=app.listen(4217,'127.0.0.1');
const profiles=[['marlon','Marlon','owner'],['morelia','Morelia','collector'],['german','Germán','viewer'],['normita','Normita','collector'],['ana','Bodega','collector'],['lili','Liliana','collector','norte'],['belen','Belén','collector','bosque'],['selena','Selena','collector','sur'],['martha','Martha','collector','norte'],['nayeli','Nayely','collector','valle'],['yamileth','Yamileth','collector','valle']];
for(const [username,name,role,unit] of profiles){db.prepare('DELETE FROM finance_members WHERE username=?').run(username);db.prepare('INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids,work_view) VALUES (?,?,?,?,?,?,?)').run(name,username,passwordHash('Fixture8'),role,'["marjorie","producalza","gemashow","personal"]',JSON.stringify(unit?['marjorie-'+unit]:[]),username==='german'?1:0);if(unit)db.prepare('INSERT OR REPLACE INTO finance_staff_schedule VALUES (?,?,?,0,?)').run(financeDay(),name,'marjorie-'+unit,'fixture');}

import assert from 'node:assert/strict';
const base='http://127.0.0.1:4217',out='backend/data/ux-audit/home-launcher';fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const axe=fs.readFileSync('backend/data/ui-tools/node_modules/axe-core/axe.min.js','utf8'),errors=[],results=[];
const context=await browser.newContext({bypassCSP:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();
page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
async function home(){await page.goto(base+'/finanzas/');await page.locator('.gf-home-tiles').waitFor();}
async function inspect(name){await page.waitForTimeout(250);await page.addScriptTag({content:axe});const check=await page.evaluate(async()=>({overflow:document.documentElement.scrollWidth>innerWidth,axe:(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))}));await page.screenshot({path:out+'/'+name+'.png'});results.push({name,...check});assert.equal(check.overflow,false,name+' overflows');assert.deepEqual(check.axe,[],name+' accessibility');}
try{
 await context.request.post(base+'/api/finance/login',{headers:{'X-Finance-Request':'1'},data:{username:'marlon',password:'Fixture8'}});
 const snapshot=await (await context.request.get(base+'/api/finance/snapshot')).json();
 console.log('Fixture queues',JSON.stringify({payments:snapshot.workflow?.queue?.length,receipts:snapshot.receipt_inbox?.length}));
 await home();assert.equal(await page.locator('.gf-home-tiles > button').count(),6);
 await inspect('mobile-390');
 for(const [w,h] of [[320,740],[844,390],[1440,1000]]){await page.setViewportSize({width:w,height:h});await inspect('home-'+w);}
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Ya pagué',exact:true}).click();await page.getByRole('dialog').waitFor();await inspect('upload-payment');await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 await page.getByRole('button',{name:'Recibí dinero',exact:true}).click();await page.getByRole('dialog').waitFor();await inspect('receipt');await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 await page.getByRole('button',{name:'Gema: escribir o hablar',exact:true}).click();await page.getByRole('dialog').waitFor();await inspect('gema');await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 await page.getByRole('navigation',{name:'Accesos rápidos'}).getByRole('button',{name:'Cuentas',exact:true}).click();await page.waitForURL('**/finanzas/cuentas');await home();
 await page.getByRole('navigation',{name:'Accesos rápidos'}).getByRole('button',{name:'Locales',exact:true}).click();await page.waitForURL('**/finanzas/locales');await home();
 await page.getByRole('button',{name:'Más accesos',exact:true}).click();await page.getByRole('dialog').waitFor();await inspect('more');
 await page.getByRole('button',{name:'Actualizar saldo',exact:true}).click();await page.getByRole('dialog').getByRole('heading',{name:'Actualizar saldo'}).waitFor();assert.equal(await page.getByRole('dialog').count(),1);await inspect('balance');await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 await page.getByRole('button',{name:/Bancos y vencimientos/}).click();await page.getByRole('dialog').waitFor();await inspect('followup');await page.getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 // Empty and busy states, with synthetic data restricted to this local preview.
 await page.route('**/api/finance/snapshot*',async route=>{const response=await route.fetch(),body=await response.json();body.workflow.queue=[];body.receipt_inbox=[];await route.fulfill({response,json:body});});await home();await page.getByText('Todo al día',{exact:true}).waitFor();await inspect('empty');await page.unroute('**/api/finance/snapshot*');
 await page.route('**/api/finance/snapshot*',async route=>{const response=await route.fetch(),body=await response.json();body.workflow.queue=Array.from({length:7},(_,i)=>({id:900+i,counterparty:'Persona de prueba con nombre largo '+i,requester_name:'Normita',remaining_cents:10000+i,description:'Solo prueba visual'}));body.mail_status={last_error:'Fixture'};body.review_counts={mail:3,bank_notifications:2};await route.fulfill({response,json:body});});await home();assert.equal(await page.locator('.gf-home-pending .gf-home-task').count(),2);await inspect('busy');await page.getByRole('button',{name:'Ver todos (7)',exact:true}).click();assert.equal(await page.getByRole('dialog').locator('.gf-home-task').count(),7);await inspect('pending');await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);await page.unroute('**/api/finance/snapshot*');
 // No management home is exposed to a store employee.
 await context.clearCookies();await context.request.post(base+'/api/finance/login',{headers:{'X-Finance-Request':'1'},data:{username:'belen',password:'Fixture8'}});await page.goto(base+'/finanzas/');await page.getByRole('button',{name:/Registrar gasto/}).waitFor();assert.equal(await page.locator('.gf-home-tiles').count(),0);assert.equal(await page.getByRole('button',{name:'Pedir pago',exact:true}).count(),0);await inspect('belen-unchanged');
 assert.deepEqual(errors,[]);console.log('Home interaction checks passed');
}finally{fs.writeFileSync(out+'/results.json',JSON.stringify({results,errors},null,2));await browser.close();server.closeAllConnections();server.close();db.close();}
