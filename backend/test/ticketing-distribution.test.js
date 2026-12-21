import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import express from 'express';
import { initTicketingDb } from '../src/ticketing-db.js';
import { registerTicketingRoutes } from '../src/ticketing-routes.js';
import { createToken } from '../src/auth.js';

async function fixture(t) {
  const db=new Database(':memory:');db.pragma('foreign_keys=ON');
  db.exec(`CREATE TABLE establishments (id INTEGER PRIMARY KEY, name TEXT, display_name TEXT, business_type TEXT,
    module_type TEXT,code_prefix TEXT,theme TEXT,logo_url TEXT,admin_username TEXT,admin_password TEXT,status TEXT,promoter_sales_enabled INTEGER);`);
  const business=initTicketingDb(db);
  const type=db.prepare('SELECT t.* FROM ticketing_ticket_types t JOIN ticketing_events e ON e.id=t.event_id WHERE e.establishment_id=? LIMIT 1').get(business.id);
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
});
