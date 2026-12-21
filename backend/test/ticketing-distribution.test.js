import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import express from 'express';
import { initTicketingDb } from '../src/ticketing-db.js';
import { registerTicketingRoutes } from '../src/ticketing-routes.js';
import { createToken } from '../src/auth.js';
import { initTicketDistributionDb } from '../src/ticketing-distribution.js';

async function fixture(t) {
  const db=new Database(':memory:');db.pragma('foreign_keys=ON');
  db.exec(`CREATE TABLE establishments (id INTEGER PRIMARY KEY, name TEXT, display_name TEXT, business_type TEXT,
    module_type TEXT,code_prefix TEXT,theme TEXT,logo_url TEXT,admin_username TEXT,admin_password TEXT,status TEXT,promoter_sales_enabled INTEGER);`);
  const business=initTicketingDb(db);
  const type=db.prepare('SELECT t.* FROM ticketing_ticket_types t JOIN ticketing_events e ON e.id=t.event_id WHERE e.establishment_id=? LIMIT 1').get(business.id);
  db.prepare("UPDATE ticketing_events SET event_date='2099-04-16T20:00:00-05:00',status='published',sales_enabled=1,is_past=0,card_image_url='/current-poster.jpg' WHERE id=?").run(type.event_id);
  db.prepare('UPDATE ticketing_ticket_types SET stock=1,sold=0,price=25 WHERE id=?').run(type.id);
  const app=express();app.use(express.json());registerTicketingRoutes(app,db);
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const admin=createToken({role:'admin',establishmentId:business.id,username:'test-admin'});
  async function call(path,{token=admin,method='GET',body}={}){
    const r=await fetch(`http://127.0.0.1:${server.address().port}/api/ticketing${path}`,{method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},...(body?{body:JSON.stringify(body)}:{})});
    return {status:r.status,body:await r.json(),headers:r.headers};
  }
  const user=await call('/admin/validators',{method:'POST',body:{name:'Test Distributor',username:'test.distributor',password:'Test-only-password-2026',access_scope:'distribution'}});
  assert.equal(user.status,201);
  const login=await call('/validator/login',{token:'',method:'POST',body:{username:'test.distributor',password:'Test-only-password-2026'}});
  assert.equal(login.body.user.role,'ticket_distribution');
  const token=login.body.token;
  const delivery=extra=>({request_key:crypto.randomUUID(),event_id:type.event_id,ticket_type_id:type.id,outlet_name:'Local prueba',outlet_city:'Ambato',quantity:100,unit_price:'20.50',delivered_on:'2026-12-21',...extra});
  const create=(body=delivery())=>call('/distribution/deliveries',{token,method:'POST',body});
  const move=(id,kind,quantity,request_key=crypto.randomUUID())=>call(`/distribution/deliveries/${id}/movements`,{token,method:'POST',body:{kind,quantity,request_key}});
  return {db,business,type,admin,call,token,user:user.body,delivery,create,move};
}

test('distribution account has only outlet and aggregate sales access; revocation takes effect immediately',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/distribution/catalog',{token:''})).status,401);
  assert.equal((await f.call('/distribution/catalog',{token:f.token})).status,200);
  for(const path of ['/admin/overview','/admin/validators','/admin/payment-settings','/transfers']) {
    assert.equal((await f.call(path,{token:f.token})).status,403,path);
  }
  assert.equal((await f.call('/admin/tickets/validate',{token:f.token,method:'POST',body:{code:'test'}})).status,403);
  assert.equal((await f.call('/distribution/catalog',{token:createToken({role:'ticket_validator',validatorId:f.user.id,establishmentId:f.business.id})})).status,403);
  const overview=await f.call('/distribution/overview',{token:f.token});
  assert.equal(overview.headers.get('cache-control'),'no-store');
  assert.equal(JSON.stringify(overview.body).includes('password'),false);
  f.db.prepare("UPDATE ticketing_validators SET status='inactive' WHERE id=?").run(f.user.id);
  assert.equal((await f.call('/distribution/catalog',{token:f.token})).status,401);
});

test('physical delivery is independent of online stock, idempotent and retains historical price',async t=>{
  const f=await fixture(t),body=f.delivery();
  const first=await f.create(body);assert.equal(first.status,201);
  assert.equal(first.body.remaining,100);assert.equal(first.body.unit_price_cents,2050);
  const again=await f.create(body);assert.equal(again.status,200);assert.equal(again.body.id,first.body.id);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_outlets').get().n,1);
  assert.deepEqual(f.db.prepare('SELECT stock,sold FROM ticketing_ticket_types WHERE id=?').get(f.type.id),{stock:1,sold:0});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_orders').get().n,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_tickets').get().n,0);
  f.db.prepare('UPDATE ticketing_ticket_types SET price=99 WHERE id=?').run(f.type.id);
  const detail=await f.call(`/distribution/deliveries/${first.body.id}`,{token:f.token});assert.equal(detail.body.unit_price_cents,2050);
  const second=await f.create(f.delivery({outlet_name:'LOCAL PRUEBA',outlet_city:'AMBATO'}));assert.equal(second.status,201);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_outlets').get().n,1);
  const remove=await f.call(`/admin/ticket-types/${f.type.id}`,{method:'DELETE'});assert.equal(remove.body.deactivated,true);
});

test('sales, returns and audited corrections balance without overselling or double counting',async t=>{
  const f=await fixture(t),created=await f.create(),id=created.body.id;
  const key=crypto.randomUUID();
  assert.equal((await f.move(id,'sale',35,key)).status,200);
  assert.equal((await f.move(id,'sale',35,key)).body.sold,35);
  assert.equal((await f.move(id,'return',20)).body.remaining,45);
  assert.equal((await f.move(id,'sale',46)).status,409);
  const totals=(await f.call('/distribution/overview',{token:f.token})).body.totals;
  assert.deepEqual(totals,{delivered:100,sold:35,returned:20,remaining:45,sales_cents:71750,entrusted_cents:92250});
  assert.equal((await f.call(`/distribution/deliveries/${id}/void`,{token:f.token,method:'POST',body:{reason:'Error de entrega'}})).status,409);
  const movements=(await f.call(`/distribution/deliveries/${id}`,{token:f.token})).body.movements;
  for(const m of movements){assert.equal((await f.call(`/distribution/movements/${m.id}/void`,{token:f.token,method:'POST',body:{reason:'Corrección de prueba'}})).status,200);}
  const corrected=(await f.call(`/distribution/deliveries/${id}`,{token:f.token})).body;
  assert.equal(corrected.remaining,100);assert.equal(corrected.movements.length,2);assert.ok(corrected.movements.every(m=>m.voided_at && m.void_reason));
  assert.equal((await f.call(`/distribution/deliveries/${id}/void`,{token:f.token,method:'POST',body:{reason:'Duplicado corregido'}})).status,200);
  assert.equal((await f.move(id,'sale',1)).status,409);
  assert.equal((await f.call('/distribution/overview',{token:f.token})).body.totals.delivered,0);
});

test('invalid amounts, dates, event/locality combinations and cross-business access are rejected atomically',async t=>{
  const f=await fixture(t);
  for(const extra of [{quantity:0},{quantity:1.5},{quantity:100001},{unit_price:'-1'},{unit_price:'1.001'},{unit_price:''},{unit_price:null},{delivered_on:'2026-02-30'},{ticket_type_id:99999},{event_id:99999},{outlet_id:99999},{request_key:'short'}]){
    assert.equal((await f.create(f.delivery(extra))).status,400,JSON.stringify(extra));
  }
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_outlets').get().n,0);
  const created=await f.create();
  f.db.prepare("INSERT INTO establishments(id,name,module_type,status) VALUES(999,'Other','ticketing','active')").run();
  const stranger=createToken({role:'admin',establishmentId:999,username:'other'});
  assert.equal((await f.call(`/distribution/deliveries/${created.body.id}`,{token:stranger})).status,404);
  assert.equal((await f.call('/distribution/overview',{token:stranger})).body.deliveries.length,0);
  assert.equal((await f.call('/distribution/overview?event_id=bad',{token:f.token})).status,400);
});

test('online report counts only paid orders and preserves separation from physical entries',async t=>{
  const f=await fixture(t);await f.create();
  const customer=f.db.prepare("INSERT INTO ticketing_customers(establishment_id,name,email) VALUES(?,'Private name','hidden@example.invalid')").run(f.business.id).lastInsertRowid;
  for(const [status,n] of [['paid',1],['pending',2],['refunded',3]]){
    const order=f.db.prepare(`INSERT INTO ticketing_orders(establishment_id,event_id,customer_id,order_number,subtotal,service_fee,total,payment_status)
      VALUES(?,?,?, ?,40,4,44,?)`).run(f.business.id,f.type.event_id,customer,`TEST-${n}`,status).lastInsertRowid;
    const item=f.db.prepare(`INSERT INTO ticketing_order_items(order_id,ticket_type_id,ticket_name,quantity,unit_price,unit_fee) VALUES(?,?,'GENERAL',2,20,2)`).run(order,f.type.id).lastInsertRowid;
    f.db.prepare(`INSERT INTO ticketing_tickets(establishment_id,event_id,order_id,order_item_id,customer_id,code,status) VALUES(?,?,?,?,?,?,'valid')`).run(f.business.id,f.type.event_id,order,item,customer,`PT-TEST-${n}`);
  }
  const result=await f.call(`/distribution/overview?event_id=${f.type.event_id}`,{token:f.token});
  assert.equal(result.body.online.orders,1);assert.equal(result.body.online.tickets,1);assert.equal(result.body.online.sales_cents,4000);
  assert.equal(result.body.totals.sold,0);assert.equal(result.body.online_localities[0].quantity,2);
  assert.doesNotMatch(JSON.stringify(result.body),/hidden@example|Private name/);
  f.db.prepare("UPDATE ticketing_events SET is_past=1 WHERE id=?").run(f.type.event_id);
  const archived=(await f.call('/distribution/overview',{token:f.token})).body;
  assert.equal(archived.online.orders,0);assert.equal(archived.online.tickets,0);assert.equal(archived.online.sales_cents,0);assert.equal(archived.online_localities.length,0);
});

test('only current published available events appear, with photos; old records remain stored',async t=>{
  const f=await fixture(t);const delivery=await f.create();
  const catalog=()=>f.call('/distribution/catalog',{token:f.token});
  const available=(await catalog()).body.events;
  assert.equal(available.length,1);assert.equal(available[0].image_url,'/current-poster.jpg');
  for(const sql of ["is_past=1","sales_enabled=0","status='draft'","event_date='2000-01-01T20:00:00-05:00'"]){
    f.db.prepare(`UPDATE ticketing_events SET ${sql} WHERE id=?`).run(f.type.event_id);
    assert.equal((await catalog()).body.events.length,0,sql);
    assert.equal((await f.create()).status,400,sql);
    const overview=(await f.call('/distribution/overview',{token:f.token})).body;
    assert.equal(overview.deliveries.length,0);assert.equal(overview.totals.delivered,0);
    assert.equal((await f.call(`/distribution/deliveries/${delivery.body.id}`,{token:f.token})).status,200);
    f.db.prepare("UPDATE ticketing_events SET is_past=0,sales_enabled=1,status='published',event_date='2099-04-16T20:00:00-05:00' WHERE id=?").run(f.type.event_id);
  }
  f.db.prepare("UPDATE ticketing_events SET card_image_url='',hero_image_url='/fallback.jpg',event_date=date('now','-5 hours')||'T00:01:00-05:00' WHERE id=?").run(f.type.event_id);
  assert.equal((await catalog()).body.events[0].image_url,'/fallback.jpg');
});

test('announced outlets are seeded once per event with correct cities, addresses and no fictitious deliveries',async t=>{
  const f=await fixture(t);
  const slugs=['rata-blanca-ambato-2027','jose-andrea-guayaquil','vallenato-con-amor-cuenca-2027'];
  const ids=slugs.map(slug=>f.db.prepare(`INSERT INTO ticketing_events(establishment_id,slug,title,event_date,status,sales_enabled,is_past)
    VALUES(?,?,?,'2099-05-01T20:00:00-05:00','published',1,0)`).run(f.business.id,slug,slug).lastInsertRowid);
  initTicketDistributionDb(f.db);initTicketDistributionDb(f.db);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_outlets').get().n,7);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_deliveries').get().n,0);
  let points=(await f.call('/distribution/catalog',{token:f.token})).body.outlets;
  assert.deepEqual(ids.map(id=>points.filter(p=>p.event_ids.includes(id)).length),[4,2,1]);
  assert.equal(points.find(p=>p.name==='TICKETMAS').address,'Mariscal Sucre y Hermano Miguel');
  assert.equal(points.find(p=>p.name==='Heladería Geltokia').city,'Riobamba');
  assert.equal((await f.create(f.delivery({outlet_id:points.find(p=>p.name==='TICKETMAS').id}))).status,400);
  const created=await f.create();assert.equal(created.status,201);
  points=(await f.call('/distribution/catalog',{token:f.token})).body.outlets;
  assert.deepEqual(points.find(p=>p.id===created.body.outlet_id).event_ids,[f.type.event_id]);
  const selected=await f.create(f.delivery({outlet_id:created.body.outlet_id}));assert.equal(selected.status,201);
});

test('physical totals, staged requests and partial receipts reconcile independently from online stock',async t=>{
  const f=await fixture(t),send=(path,body)=>f.call(`/distribution${path}`,{token:f.token,method:'POST',body});
  const plan=quantity=>send('/plans',{items:[{ticket_type_id:f.type.id,quantity,version:0}]});
  const batch=quantity=>({ticket_type_id:f.type.id,quantity,requested_on:'2026-12-21',request_key:crypto.randomUUID()});
  assert.equal((await plan(500)).status,200);
  assert.equal((await plan(600)).status,409); // stale edit
  const b=batch(100),first=await send('/supply/batches',b);
  assert.equal(first.status,201);
  assert.equal((await send('/supply/batches',b)).body.id,first.body.id);
  assert.equal((await send('/supply/batches',batch(200))).status,201);
  assert.equal((await send('/supply/batches',batch(201))).status,409);
  assert.equal((await send(`/supply/batches/${first.body.id}`,{received:60,version:1,serial_ranges:[{from:'0001',to:'0060'}]})).status,200);
  assert.equal((await send(`/supply/batches/${first.body.id}`,{received:60,version:1})).status,409);
  await f.create(f.delivery({quantity:40}));
  let data=(await f.call(`/distribution/supply?event_id=${f.type.event_id}`,{token:f.token})).body;
  const row=data.rows.find(r=>r.id===f.type.id);
  assert.equal(row.planned,500);assert.equal(row.requested,300);assert.equal(row.received,60);
  assert.equal(row.to_request,200);assert.equal(row.pending_receipt,240);assert.equal(row.delivered,40);assert.equal(row.in_hand,20);
  assert.equal(data.batches.find(b=>b.id===first.body.id).serial_ranges,'[{"from":"0001","to":"0060"}]');
  assert.deepEqual(f.db.prepare('SELECT stock,sold FROM ticketing_ticket_types WHERE id=?').get(f.type.id),{stock:1,sold:0});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_orders').get().n,0);
  assert.equal((await send('/plans',{items:[{ticket_type_id:f.type.id,quantity:299,version:1}]})).status,409);
  assert.equal((await f.call(`/admin/ticket-types/${f.type.id}`,{method:'DELETE'})).body.deactivated,true);
});

test('requests, partial receipts and deliveries work without a planned total, which can be defined later',async t=>{
  const f=await fixture(t),send=(path,body)=>f.call(`/distribution${path}`,{token:f.token,method:'POST',body});
  const body={ticket_type_id:f.type.id,quantity:100,requested_on:'2026-12-21',request_key:crypto.randomUUID()};
  const first=await send('/supply/batches',body);assert.equal(first.status,201);
  assert.equal((await send('/supply/batches',body)).body.id,first.body.id);
  assert.equal((await send('/supply/batches',{...body,quantity:50,request_key:crypto.randomUUID()})).status,201);
  assert.equal((await send(`/supply/batches/${first.body.id}`,{received:60,version:1,serial_ranges:[{from:'0001',to:'0060'}]})).status,200);
  const delivered=await f.create(f.delivery({quantity:40,serial_ranges:[{from:'0001',to:'0040'}]}));assert.equal(delivered.status,201);
  const row=(await f.call('/distribution/supply',{token:f.token})).body.rows.find(r=>r.id===f.type.id);
  assert.equal(row.planned,null);assert.equal(row.to_request,null);assert.equal(row.requested,150);
  assert.equal(row.received,60);assert.equal(row.pending_receipt,90);assert.equal(row.delivered,40);assert.equal(row.in_hand,20);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_physical_plans').get().n,0);
  assert.equal((await send('/plans',{items:[{ticket_type_id:f.type.id,quantity:149,version:0}]})).status,409);
  assert.equal((await send('/plans',{items:[{ticket_type_id:f.type.id,quantity:200,version:0}]})).status,200);
  assert.equal((await send('/supply/batches',{...body,quantity:51,request_key:crypto.randomUUID()})).status,409);
  assert.equal((await send('/supply/batches',{...body,quantity:50,request_key:crypto.randomUUID()})).status,201);
});

test('supply corrections are bounded, versioned, audited and scoped to the authorized business',async t=>{
  const f=await fixture(t),send=(path,body)=>f.call(`/distribution${path}`,{token:f.token,method:'POST',body});
  await send('/plans',{items:[{ticket_type_id:f.type.id,quantity:100,version:0}]});
  const first=(await send('/supply/batches',{ticket_type_id:f.type.id,quantity:100,requested_on:'2026-12-21',request_key:crypto.randomUUID()})).body;
  const url=`/supply/batches/${first.id}`;
  for(const received of [-1,101,1.5,'',null,true])assert.equal((await send(url,{received,version:1})).status,400);
  assert.equal((await send(url,{received:60,version:1})).status,200);
  assert.equal((await send(url,{received:50,version:2})).status,400);
  assert.equal((await send(url,{void:true,reason:'Error',version:2})).status,409);
  assert.equal((await send(url,{received:0,reason:'Recepción registrada por error',version:2})).status,200);
  assert.equal((await send(url,{void:true,reason:'Solicitud duplicada',version:3})).status,200);
  const data=(await f.call('/distribution/supply',{token:f.token})).body;
  assert.equal(data.rows[0].requested,0);assert.equal(data.rows[0].received,0);assert.ok(data.batches[0].voided_at);
  const audit=f.db.prepare('SELECT * FROM ticketing_supply_audit ORDER BY id').all();
  assert.equal(audit.length,5);assert.equal(audit.at(-1).action,'void');assert.ok(audit.every(a=>a.created_by&&a.created_at));
  f.db.prepare("INSERT INTO establishments(id,name,module_type,status) VALUES(999,'Other','ticketing','active')").run();
  const stranger=createToken({role:'admin',establishmentId:999,username:'other'});
  assert.equal((await f.call(`/distribution${url}`,{token:stranger,method:'POST',body:{received:0,version:4}})).status,404);
  assert.equal((await f.call('/distribution/supply',{token:stranger})).body.batches.length,0);
  assert.equal((await f.call('/distribution/supply',{token:''})).status,401);
  f.db.prepare('UPDATE ticketing_events SET is_past=1 WHERE id=?').run(f.type.event_id);
  assert.equal((await f.call('/distribution/supply',{token:f.token})).body.rows.length,0);
});

test('serial ranges preserve leading zeros and require exact non-overlapping quantities atomically',async t=>{
  const f=await fixture(t);
  for(const serial_ranges of [[{from:'010',to:'001'}],[{from:'01',to:'99'}],[{from:'A01',to:'100'}],[{from:'1',to:'50'},{from:'50',to:'99'}]]){
    assert.equal((await f.create(f.delivery({serial_ranges}))).status,400);
  }
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_deliveries').get().n,0);
  const ranges=[{from:'0001',to:'0050'},{from:'0101',to:'0150'}];
  const delivery=await f.create(f.delivery({serial_ranges:ranges}));assert.equal(delivery.status,201);
  assert.deepEqual(JSON.parse(delivery.body.serial_ranges),ranges);
  const send=(path,body)=>f.call(`/distribution${path}`,{token:f.token,method:'POST',body});
  await send('/plans',{items:[{ticket_type_id:f.type.id,quantity:100,version:0}]});
  const batch=(await send('/supply/batches',{ticket_type_id:f.type.id,quantity:100,requested_on:'2026-12-21',request_key:crypto.randomUUID()})).body;
  assert.equal((await send(`/supply/batches/${batch.id}`,{received:99,version:1,serial_ranges:ranges})).status,400);
  assert.equal((await send(`/supply/batches/${batch.id}`,{received:100,version:1,serial_ranges:ranges})).status,200);
  assert.equal((await f.call('/distribution/supply',{token:f.token})).body.rows.find(r=>r.id===f.type.id).in_hand,0);
  await f.move(delivery.body.id,'return',10);
  assert.equal((await f.call('/distribution/supply',{token:f.token})).body.rows.find(r=>r.id===f.type.id).in_hand,10);
});

test('physical locality colors are validated, persisted and event scoped without changing online stock',async t=>{
  const f=await fixture(t),color=value=>f.call('/distribution/colors',{token:f.token,method:'POST',body:{ticket_type_id:f.type.id,color:value}});
  assert.equal((await color('red;bad')).status,400);
  assert.equal((await color('#FACC15')).status,200);
  initTicketDistributionDb(f.db);
  const catalog=(await f.call('/distribution/catalog',{token:f.token})).body;
  assert.equal(catalog.events.flatMap(e=>e.ticket_types).find(t=>t.id===f.type.id).color,'#facc15');
  assert.equal((await f.call('/distribution/supply',{token:f.token})).body.rows.find(r=>r.id===f.type.id).color,'#facc15');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ticketing_physical_plans').get().n,0);
  assert.equal((await f.call(`/admin/ticket-types/${f.type.id}`,{method:'DELETE'})).body.deactivated,true);
});
