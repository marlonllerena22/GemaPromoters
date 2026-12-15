import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import express from "express";
import {
  initFinanceDb,
  passwordHash,
  passwordMatches,
  validateFinancePassword,
  financeDay,
  validDay,
} from "../src/finance-db.js";
import { registerFinanceRoutes } from "../src/finance-routes.js";
import {extendRememberedSessions,REMEMBERED_SESSION_EXPIRY,SESSION_COOKIE_MS} from '../src/finance-session-policy.js';
import {passwordChangePolicy} from '../src/finance-password-policy.js';
import { importSale, csvExport } from "../src/finance-service.js";
import { encryptDocument, decryptDocument } from "../src/finance-ai.js";
import { encodeBase32, totp, validTotpStep } from "../src/finance-security.js";
import { initProducalzaDb } from "../src/producalza-db.js";
import { registerProducalzaRoutes } from "../src/producalza-routes.js";
import { syncInternalSources } from "../src/finance-sources.js";
import {alfaBusinessUpserts} from './fixtures/alfabusiness-upserts.js';

const password = "Fixture8";
test('balance exports use current authorized accounts and never modify balances',async t=>{
 const f=await fixture(t);await f.login();await f.login('normita');await f.login('reader');
 const a=await f.account(null,'Cuenta elegida'),b=await f.account(null,'Cuenta privada');
 f.db.prepare('UPDATE finance_accounts SET opening_cents=? WHERE id=?').run(10010,a);f.db.prepare('UPDATE finance_accounts SET opening_cents=? WHERE id=?').run(99000,b);
 const before=f.db.prepare('SELECT * FROM finance_accounts').all();
 assert.equal((await f.req('/balance-report/accounts','normita')).status,403);assert.equal((await f.req('/balance-report/accounts','reader')).status,403);
 const catalog=await f.req('/balance-report/accounts');assert.equal(catalog.status,200);assert.ok(catalog.body.accounts.some(r=>r.key==='account:'+a));
 assert.equal(catalog.body.accounts.find(r=>r.key==='settlement:diners:available').balance_cents,null);assert.equal(catalog.body.accounts.find(r=>r.key==='settlement:diners:pending').balance_cents,null);
 const report=await f.req('/balance-report','owner',{keys:['account:'+a],total_cents:999999});assert.equal(report.body.totals.total_cents,10010);assert.doesNotMatch(report.body.text,/Cuenta privada/);
 for(const keys of [[],['account:'+a,'account:'+a],['account:999999'],['settlement:diners:missing']])assert.ok((await f.req('/balance-report','owner',{keys})).status>=400);
 const pdf=await f.raw('/balance-report.pdf','owner',{keys:['account:'+a]});assert.equal(pdf.status,200);assert.match(pdf.headers.get('content-type'),/application\/pdf/);assert.match(pdf.headers.get('cache-control'),/no-store/);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
 assert.deepEqual(f.db.prepare('SELECT * FROM finance_accounts').all(),before);
 f.db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES ('Morelia','morelia',?,'collector','[\"marjorie\"]','[]')").run(passwordHash(password));await f.login('morelia');
 assert.equal((await f.req('/balance-report','morelia',{keys:['account:'+a]})).status,403);
 f.db.prepare("UPDATE finance_accounts SET holder_key='lili',verified_at=? WHERE id=?").run(new Date().toISOString(),b);
 const more=await f.req('/balance-report/accounts','morelia');assert.equal(more.status,200);assert.deepEqual(more.body.accounts.map(r=>r.key),['account:'+b]);assert.equal((await f.req('/balance-report','morelia',{keys:['account:'+b]})).status,200);
 f.db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids,work_view) VALUES ('German','german',?,'viewer','[\"marjorie\",\"producalza\",\"personal\",\"gemashow\"]','[]',1)").run(passwordHash(password));f.db.prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?").run(a);
 f.db.prepare("INSERT INTO finance_runtime_settings(key,encrypted) VALUES ('own_account_registry',?) ON CONFLICT(key) DO UPDATE SET encrypted=excluded.encrypted").run(encryptDocument(Buffer.from(JSON.stringify({accounts:[{account_id:a,number:'2200001234'}]}))));await f.login('german');
 const german=await f.req('/balance-report/accounts','german');assert.ok(german.body.accounts.some(r=>r.key==='account:group:pichincha'));assert.ok(!german.body.accounts.some(r=>r.key==='account:'+a));assert.equal((await f.req('/balance-report','german',{keys:['account:'+a]})).status,403);assert.equal((await f.req('/balance-report','german',{keys:['account:group:pichincha']})).status,200);
 const c=await f.account(null,'Guayaquil · Corriente'),d=await f.account(null,'Guayaquil · Pagos');for(const [id,value] of [[c,50000],[d,10000]])f.db.prepare("UPDATE finance_accounts SET bank='Guayaquil',opening_cents=? WHERE id=?").run(value,id);
 f.db.prepare("UPDATE finance_runtime_settings SET encrypted=? WHERE key='own_account_registry'").run(encryptDocument(Buffer.from(JSON.stringify({accounts:[{account_id:a,number:'2200001234'},{account_id:c,number:'123450969'},{account_id:d,number:'123452719'}]}))));
 const split=await f.req('/balance-report','german',{keys:['account:group:guayaquil','account:group:guayaquil-checking']});assert.equal(split.status,200);assert.equal(split.body.totals.total_cents,10000);assert.equal(split.body.totals.checks_cents,50000);assert.equal(split.body.rows.at(-1).checking,true);
 assert.equal((await f.req('/snapshot','german')).body.accounts.find(r=>r.id==='group:guayaquil').balance_cents,60000);
});
test('Android bank collection is owner-only, uses a submit-only device token and stops on revoke or session logout',async t=>{
  const f=await fixture(t);await f.login();await f.login('reader');
  assert.equal((await f.req('/bank-notifications','reader')).status,403);
  const id=await f.account();f.db.prepare("UPDATE finance_accounts SET bank='Deuna' WHERE id=?").run(id);
  const body={client_id:crypto.randomUUID(),apps:[{package_name:'test.deuna.app',bank:'Deuna',account_id:id,automatic:false}]};
  assert.equal((await f.req('/bank-notification-devices','reader',body)).status,403);
  const paired=await f.req('/bank-notification-devices','owner',body);assert.equal(paired.status,200);assert.match(paired.body.token,/^[a-f0-9]{64}$/);
  const stored=f.db.prepare('SELECT * FROM finance_notification_devices').get();assert.notEqual(stored.token_hash,paired.body.token);
  const headers={'x-gema-bank-device':paired.body.token};
  assert.equal((await f.req('/bank-notifications','nobody',undefined,'GET',headers)).status,401);
  const events=[{id:'native-event-one',package_name:'test.deuna.app',posted_at:new Date().toISOString(),title:'Deuna',text:'Recibiste $25. Referencia 12345678'}];
  assert.equal((await f.req('/android-bank-events','nobody',{events},'POST')).status,401);
  assert.equal((await f.req('/android-bank-events','nobody',{events},'POST',headers)).status,200);
  const inbox=await f.req('/bank-notifications');assert.equal(inbox.body.events.length,1);assert.equal(inbox.body.events[0].state,'applied');assert.equal(JSON.stringify(inbox.body).includes(paired.body.token),false);
  assert.equal((await f.req('/bank-notifications/1/apply','reader',{})).status,403);
  await f.req(`/bank-notification-devices/${paired.body.device_id}/revoke`,'owner',{});
  assert.equal((await f.req('/android-bank-events','nobody',{events},'POST',headers)).status,401);
  const renewed=await f.req('/bank-notification-devices','owner',body);assert.equal(renewed.status,200);
  await f.req('/logout','owner',{});
  assert.equal((await f.req('/android-bank-events','nobody',{events},'POST',{'x-gema-bank-device':renewed.body.token})).status,401);
});
test('eight-character passwords work while existing longer passwords still verify',()=>{
  assert.equal(validateFinancePassword('NewPass8'),'NewPass8');
  for(const value of ['short77','longer999','twelve-chars',null])assert.throws(()=>validateFinancePassword(value),e=>e.status===400);
  const legacy='previous-financial-passphrase-123';assert.equal(passwordMatches(legacy,passwordHash(legacy)),true);
});
test('activation accepts exactly eight characters and consumes the invitation only after success',async t=>{
  const f=await fixture(t);await f.login();
  const owner=f.db.prepare("SELECT id FROM finance_members WHERE username='owner'").get();
  const invite=await f.req(`/members/${owner.id}/invite`,'owner',{});assert.equal(invite.status,200);
  const token=invite.body.token;
  for(const invalid of ['seven77','nine99999'])assert.equal((await f.req('/access/activate','owner',{token,password:invalid})).status,400);
  const activated=await f.req('/access/activate','owner',{token,password:'NewPass8'});assert.equal(activated.status,200);assert.equal(activated.body.user.username,'owner');
  assert.equal((await f.req('/access/activate','owner',{token,password:'NewPass8'})).status,404);
  assert.equal((await f.req('/login','owner',{username:'owner',password:'NewPass8'})).status,200);
  assert.equal((await f.req('/login','owner',{username:'owner',password})).status,401);
});
test("manual Diners balances separate available and pending funds without creating bank income", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("reader");
  await f.login("normita");
  const before = (await f.req("/snapshot")).body.summary.balance_cents;
  const body = { available_cents: 123456, pending_cents: 65432, as_of: f.day };
  assert.equal(
    (await f.req("/settlement-funds/diners", "owner", body)).status,
    200
  );
  assert.equal(
    (await f.req("/settlement-funds/diners", "reader", body)).status,
    403
  );
  assert.equal(
    (
      await f.req("/settlement-funds/diners", "owner", {
        ...body,
        available_cents: -1,
      })
    ).status,
    400
  );
  const snapshot = (await f.req("/snapshot")).body;
  assert.equal(snapshot.summary.balance_cents, before);
  assert.equal(snapshot.settlement_funds[0].pending_cents, 65432);
  assert.equal(
    (await f.req("/snapshot", "reader")).body.settlement_funds.length,
    0
  );
  assert.equal(
    (await f.req("/snapshot", "normita")).body.settlement_funds.length,
    0
  );
  assert.equal(
    (await f.req("/snapshot?business_id=personal")).body.settlement_funds
      .length,
    0
  );
  await f.req("/settlement-funds/diners", "owner", {
    ...body,
    available_cents: 0,
    pending_cents: 0,
  });
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_settlement_balances").get().n,
    1
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    0
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    0
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM finance_audit WHERE action='settlement.balance_updated'"
      )
      .get().n,
    2
  );
});
test("saved payees preserve leading zeroes, alternatives and encrypted historical destinations", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("normita");
  await f.login("peer");
  const member = f.db
    .prepare("SELECT id FROM finance_members WHERE username='normita'")
    .get();
  await f.req("/spaces/producalza-materiales/settings", "owner", {
    members: [{ member_id: member.id, role: "requester" }],
  });
  const body = {
    business_id: "producalza",
    space_id: "producalza-materiales",
    name: "Contacto de prueba",
    document: "0012345678",
    email: "pagos@example.invalid",
    accounts: [
      {
        bank: "Pichincha",
        type: "savings",
        number: "001234567890",
        holder: "Titular de prueba",
      },
      {
        bank: "Produbanco",
        type: "checking",
        number: "009876543210",
        holder: "Titular de prueba",
      },
    ],
  };
  const saved = await f.req("/payees", "normita", body);
  assert.equal(saved.status, 201);
  assert.equal(saved.body.contact.accounts[0].number, "001234567890");
  const duplicate = await f.req("/payees", "normita", body);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(duplicate.body.contact.id, saved.body.contact.id);
  assert.equal(
    (
      await f.req(
        "/payees?business_id=producalza&space_id=producalza-materiales",
        "peer"
      )
    ).status,
    403
  );
  const stored = f.db.prepare("SELECT encrypted FROM finance_payees").get();
  assert.equal(
    stored.encrypted.includes(Buffer.from(body.accounts[0].number)),
    false
  );
  const reqBody = {
    request_id: crypto.randomUUID(),
    contact_id: saved.body.contact.id,
    business_id: "producalza",
    space_id: "producalza-materiales",
    unit_id: "producalza-fabrica",
    amount_cents: 50000,
    description: "Pago de personal de Producalza",
    observation:"Factura 125. Entregar el comprobante a bodega.",
  };
  const created = await f.req("/payment-requests", "normita", reqBody);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.movement.id,
    detail = await f.req(`/payment-requests/${id}`, "owner");
  assert.equal(detail.body.beneficiary.accounts.length, 2);
  assert.equal(detail.body.request.description,reqBody.description);
  assert.equal(detail.body.request.observation,reqBody.observation);
  assert.equal((await f.req("/payment-requests","normita",{...reqBody,observation:"Otra indicación"})).status,409);
  assert.equal(detail.body.beneficiary.document, "0012345678");
  assert.equal(
    (await f.req("/payment-requests", "normita", reqBody)).body.duplicate,
    true
  );
  const encryptedSnapshot = f.db
    .prepare("SELECT encrypted FROM finance_request_payees WHERE request_id=?")
    .get(id);
  assert.equal(
    encryptedSnapshot.encrypted.includes(Buffer.from(body.accounts[1].number)),
    false
  );
  const account = await f.account("producalza"),
    proof = await workflowReceipt(f, "payee-choice", "producalza", 50000);
  const pay = {
    request_key: crypto.randomUUID(),
    amount_cents: 50000,
    account_id: account,
    evidence_id: proof,
    paid_day: f.day,
    reference: "TEST-DESTINATION",
    confirm_paid: true,
  };
  assert.equal(
    (await f.req(`/payment-requests/${id}/payments`, "owner", pay)).status,
    400
  );
  const paid = await f.req(`/payment-requests/${id}/payments`, "owner", {
    ...pay,
    destination_index: 1,
  });
  assert.equal(paid.status, 201);
  assert.equal(paid.body.payment.destination_index, 1);
  assert.equal(
    (
      await f.req(`/payment-requests/${id}/payments`, "owner", {
        ...pay,
        destination_index: 0,
      })
    ).status,
    409
  );
  assert.equal(
    (await f.req("/payees", "normita", { ...body, document: "9999999999" }))
      .status,
    409
  );
  assert.equal((await f.req(`/payment-requests/${id}`, "peer")).status, 404);
  assert.equal(
    JSON.stringify((await f.req("/snapshot", "normita")).body).includes(
      body.accounts[0].number
    ),
    false
  );
});
test('employee requests save private reusable names without bank accounts and can be paid with a receipt',async t=>{
  const f=await fixture(t);for(const name of ['owner','normita','peer'])await f.login(name);
  const members=f.db.prepare("SELECT id FROM finance_members WHERE username IN ('normita','peer')").all();
  assert.equal((await f.req('/spaces/producalza-pagos/settings','owner',{members:members.map(m=>({member_id:m.id,role:'requester'}))})).status,200);
  const body={request_id:crypto.randomUUID(),request_kind:'employee',employee_name:'María Fernanda López',business_id:'producalza',space_id:'producalza-pagos',amount_cents:15000,observation:'Anticipo de esta semana'};
  const created=await f.req('/payment-requests','normita',body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.movement.id;
  assert.equal(created.body.movement.category,'Sueldos');assert.equal(created.body.movement.description,'Pago a empleados');assert.equal(created.body.movement.observation,body.observation);
  assert.equal((await f.req('/payment-requests','normita',body)).body.duplicate,true);
  const detail=await f.req(`/payment-requests/${id}`);assert.equal(detail.body.beneficiary.kind,'employee');assert.deepEqual(detail.body.beneficiary.accounts,[]);
  assert.equal((await f.req('/payees?business_id=producalza&space_id=producalza-pagos','normita')).body.contacts.length,0);
  assert.equal((await f.req('/payees?kind=employee&business_id=producalza&space_id=producalza-pagos','peer')).body.contacts.length,0);
  assert.equal((await f.req('/payment-requests','normita',{...body,request_id:crypto.randomUUID(),employee_name:'maria fernanda lopez',amount_cents:5000})).status,201);
  const employees=(await f.req('/payees?kind=employee&business_id=producalza&space_id=producalza-pagos','normita')).body.contacts;assert.equal(employees.length,1);assert.equal(employees[0].name,body.employee_name);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,0);
  assert.equal((await f.req('/payment-requests','normita',{...body,request_id:crypto.randomUUID(),employee_name:'Apodo'})).status,400);
  assert.equal((await f.req('/payees','normita',{business_id:'producalza',space_id:'producalza-pagos',name:'Otro Nombre',accounts:[]})).status,400);
  assert.equal((await f.req('/payment-requests','normita',{...body,request_id:crypto.randomUUID(),business_id:'personal'})).status,403);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_payees').get().n,1);
  const paid=await f.req(`/payment-requests/${id}/payments`,'owner',{request_key:crypto.randomUUID(),amount_cents:15000,account_id:await f.account('producalza'),evidence_id:await workflowReceipt(f,'employee-paid','producalza',15000),paid_day:f.day,reference:'EMPLOYEE-PAY',confirm_paid:true});assert.equal(paid.status,201,JSON.stringify(paid.body));assert.equal(paid.body.remaining_cents,0);assert.equal(paid.body.payment.destination_index,null);
});

test("contacts reject masked accounts and cannot move personal beneficiaries into work requests", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("reader");
  const body = {
    business_id: "personal",
    name: "Private beneficiary",
    accounts: [{ bank: "Pichincha", type: "savings", number: "0012345678" }],
  };
  assert.equal(
    (
      await f.req("/payees", "owner", {
        ...body,
        accounts: [{ ...body.accounts[0], number: "***5678" }],
      })
    ).status,
    400
  );
  const contact = await f.req("/payees", "owner", body);
  assert.equal(contact.status, 201);
  assert.equal(
    (await f.req("/payees?business_id=personal", "reader")).status,
    403
  );
  assert.equal(
    (
      await f.req("/payment-requests", "owner", {
        contact_id: contact.body.contact.id,
        request_id: crypto.randomUUID(),
        business_id: "producalza",
        amount_cents: 10000,
      })
    ).status,
    403
  );
  assert.equal(
    (await f.req("/payees", "reader", { ...body, business_id: "marjorie" }))
      .status,
    403
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    0
  );
});
async function workflowReceipt(f, tag = "one", business = "producalza", amountCents=null) {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO8sAAAAASUVORK5CYII=";
  const r = await f.req("/evidence", "owner", {
    business_id: business,
    name: `comprobante-${tag}.png`,
    mime: "image/png",
    data: Buffer.concat([
      Buffer.from(png, "base64"),
      Buffer.from(tag),
    ]).toString("base64"),
  });
  assert.ok([200, 201].includes(r.status));
  if(amountCents!==null)f.db.prepare('UPDATE finance_evidence SET analysis=? WHERE id=?').run(JSON.stringify({amount_cents:amountCents}),r.body.id);
  return r.body.id;
}
test("workspaces authorize named participants without exposing peer financial accounts", async (t) => {
  const f = await fixture(t);
  for (const u of ["owner", "normita", "peer"]) await f.login(u);
  const member = f.db
    .prepare("SELECT id FROM finance_members WHERE username='normita'")
    .get();
  assert.equal(
    (
      await f.req("/spaces/producalza-materiales/settings", "owner", {
        members: [{ member_id: member.id, role: "requester" }],
      })
    ).status,
    200
  );
  const r = await f.req("/quick/register", "normita", {
    request_id: crypto.randomUUID(),
    text: "Solicito pagar $300 en materiales",
    space_id: "producalza-materiales",
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.movement.is_payment_request, 1);
  assert.equal(
    (await f.req(`/payment-requests/${r.body.movement.id}`, "normita")).status,
    200
  );
  assert.equal(
    (await f.req(`/payment-requests/${r.body.movement.id}`, "peer")).status,
    404
  );
  assert.equal(
    (await f.req("/spaces/producalza-materiales", "peer")).status,
    403
  );
  assert.equal(
    (
      await f.req("/quick/register", "peer", {
        request_id: crypto.randomUUID(),
        text: "Solicito pagar Producalza $80",
        space_id: "producalza-materiales",
      })
    ).status,
    403
  );
  const view = (await f.req("/snapshot", "normita")).body;
  assert.equal(view.accounts.length, 0);
  assert.equal(view.workflow.spaces.length, 1);
  assert.equal(view.workflow.summary.pending_cents, 30000);
});
test("payable reminders survive reads and approval, resolve on evidenced payments and reopen on correction", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("normita");
  const account = await f.account("producalza");
  const created = await f.req("/quick/register", "normita", {
    request_id: crypto.randomUUID(),
    text: "Solicito pagar Producalza $300 de materiales",
  });
  const id = created.body.movement.id;
  assert.equal(
    (await f.req("/snapshot")).body.workflow.summary.pending_count,
    1
  );
  assert.equal(
    (await f.req(`/movements/${id}/review`, "owner", { status: "approved" }))
      .status,
    409
  );
  const firstReceipt = await workflowReceipt(f, "exact", "producalza", 30000);
  const first = {request_key:crypto.randomUUID(),amount_cents:30000,evidence_id:firstReceipt,account_id:account,paid_day:f.day,reference:'TEST-PAGO-1',confirm_paid:true};
  assert.equal((await f.req(`/payment-requests/${id}/payments`,'owner',{...first,confirm_paid:false})).status,400);
  for(const value of [10000,29999,30001,40000])assert.equal((await f.req(`/payment-requests/${id}/payments`,'owner',{...first,amount_cents:value})).status,409);
  f.db.prepare('UPDATE finance_evidence SET analysis=? WHERE id=?').run(JSON.stringify({amount_cents:10000}),firstReceipt);
  assert.equal((await f.req(`/payment-requests/${id}/payments`,'owner',first)).status,409);
  f.db.prepare('UPDATE finance_evidence SET analysis=? WHERE id=?').run(JSON.stringify({amount_cents:30000}),firstReceipt);
  const paid=await f.req(`/payment-requests/${id}/payments`,'owner',first);
  assert.equal(paid.status,201,JSON.stringify(paid.body));
  assert.equal((await f.req(`/payment-requests/${id}/payments`,'owner',first)).body.duplicate,true);
  const complete = (await f.req("/snapshot")).body;
  assert.equal(complete.workflow.summary.pending_count, 0);
  assert.equal(complete.summary.expense_cents, 30000);
  assert.equal(complete.summary.pending_cents, 0);
  assert.equal(paid.body.ledger.state, 'debited');
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    1
  );
  assert.equal((await f.req(`/payments/${paid.body.payment.id}/void`, 'owner', {reason:'Corregir comprobante'})).status, 409);
  const allocation = f.db.prepare('SELECT id FROM finance_allocations WHERE movement_id=?').get(paid.body.payment.movement_id);
  assert.equal((await f.req(`/allocations/${allocation.id}`, 'owner', {reason:'Corregir asociación'}, 'DELETE')).status, 200);
  assert.equal(
    (
      await f.req(`/payments/${paid.body.payment.id}/void`, "owner", {
        reason: "Comprobante de prueba corregido",
      })
    ).status,
    200
  );
  const reopened = (await f.req("/snapshot")).body;
  assert.equal(reopened.workflow.summary.pending_cents, 30000);
  assert.equal(reopened.summary.expense_cents, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n, 1);
  assert.equal(
    (
      await f.req(`/payment-requests/${id}/cancel`, "owner", {
        reason: "El saldo restante ya no se necesita",
      })
    ).status,
    200
  );
  assert.equal(
    (await f.req("/snapshot")).body.workflow.summary.pending_count,
    0
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_payments").get().n,
    1
  );
});
test("work observer sees bank balances and work detail while personal transactions and allocations stay private", async (t) => {
  const f = await fixture(t);
  await f.login();
  const account = await f.account();
  await f.bank(account, [
    {
      day: f.day,
      amount_cents: 20000,
      external_id: "shared",
      description: "SECRET-PERSONAL-BANK",
    },
  ]);
  await f.movement({
    business_id: "personal",
    kind: "expense",
    counterparty: "SECRET-PERSONAL-PAYEE",
    description: "SECRET-PERSONAL-REASON",
  });
  await f.movement({ description: "Compra de materiales de trabajo" });
  f.db
    .prepare("INSERT INTO finance_account_allocations VALUES (?,?,?)")
    .run(account, "personal", 12345);
  const r = await f.req("/members", "owner", {
    name: "Germán",
    username: "german",
    password,
    role: "viewer",
    work_view: true,
    business_ids: ["producalza", "marjorie", "gemashow"],
    space_ids: ["trabajo-varios"],
  });
  assert.equal(r.status, 201);
  await f.login("german");
  const snapshot = (await f.req("/snapshot", "german")).body;
  assert.equal(
    snapshot.accounts.find((a) => a.id === account).balance_cents,
    20000
  );
  assert.equal(snapshot.accounts[0].positions.personal, undefined);
  assert.equal(
    snapshot.accounts[0].opening_allocations.some(
      (a) => a.business_id === "personal"
    ),
    false
  );
  assert.equal(snapshot.bank_transactions.length, 0);
  assert.equal(
    snapshot.movements.some(
      (m) => m.description === "Compra de materiales de trabajo"
    ),
    true
  );
  assert.equal(JSON.stringify(snapshot).includes("SECRET-PERSONAL"), false);
  assert.equal(
    (await f.req("/snapshot?business_id=personal", "german")).status,
    403
  );
  assert.equal(
    (
      await f.req("/members", "owner", {
        name: "Incorrecto",
        username: "unsafe-observer",
        password,
        role: "viewer",
        work_view: true,
        business_ids: ["personal"],
      })
    ).status,
    400
  );
});
test("space membership edits and profile changes revoke sessions without dismissing a pending payment", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("normita");
  const member = f.db
    .prepare("SELECT id FROM finance_members WHERE username='normita'")
    .get();
  const r = await f.req("/quick/register", "normita", {
    request_id: crypto.randomUUID(),
    text: "Solicito pagar Producalza $90",
  });
  assert.equal(r.status, 201);
  assert.equal(
    (
      await f.req(`/members/${member.id}/access`, "owner", {
        name: "Norma",
        role: "collector",
        business_ids: ["producalza"],
        unit_ids: [],
        space_ids: ["producalza-materiales"],
      })
    ).status,
    200
  );
  assert.equal((await f.req("/snapshot", "normita")).status, 401);
  assert.equal(
    (await f.req("/snapshot")).body.workflow.summary.pending_cents,
    9000
  );
  assert.equal((await f.req("/push/config")).body.enabled, false);
});
test("quick owner registration is idempotent, audited and never accredits a bank", async (t) => {
  const f = await fixture(t);
  await f.login();
  const request = {
    request_id: crypto.randomUUID(),
    text: "Puedes registrar un gasto personal de $80 en gasolina",
  };
  const first = await f.req("/quick/register", "owner", request);
  assert.equal(first.status, 201);
  assert.equal(first.body.movement.amount_cents, 8000);
  assert.equal(first.body.movement.status, "reported");
  assert.equal(first.body.movement.account_id, null);
  const replay = await f.req("/quick/register", "owner", request);
  assert.equal(replay.body.duplicate, true);
  assert.equal(replay.body.movement.id, first.body.movement.id);
  assert.equal(
    (
      await f.req("/quick/register", "owner", {
        ...request,
        text: "Gasto personal gasolina $800",
      })
    ).status,
    409
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    1
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    0
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM finance_audit WHERE action='movement.quick_recorded'"
      )
      .get().n,
    1
  );
});
test("quick collaborators have assigned units, pending submissions and no cross-business access", async (t) => {
  const f = await fixture(t);
  await f.login("north");
  await f.login("reader");
  await f.login("owner");
  const r = await f.req("/quick/register", "north", {
    request_id: crypto.randomUUID(),
    text: "Solicito pagar $80 en materiales",
  });
  assert.equal(r.status, 403);
  assert.equal(
    (
      await f.req("/quick/register", "north", {
        request_id: crypto.randomUUID(),
        text: "Solicito pagar Marjorie Sur $80",
        overrides: { unit_id: "marjorie-norte" },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await f.req("/quick/register", "north", {
        request_id: crypto.randomUUID(),
        text: "Gasto personal gasolina $80",
      })
    ).status,
    400
  );
  assert.equal(
    (
      await f.req("/quick/register", "reader", {
        request_id: crypto.randomUUID(),
        text: "Gasto Marjorie $80",
      })
    ).status,
    403
  );
  const missing = await f.req("/quick/register", "owner", {
    request_id: crypto.randomUUID(),
    text: "Gasto personal",
  });
  assert.equal(missing.status, 400);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    0
  );
});
process.env.FINANCE_DOCUMENT_KEY ||=
  "test-only-document-key-at-least-32-characters";

test("shared account balances keep business ownership separate from unassigned money", async (t) => {
  const f = await fixture(t);
  await f.login();
  const created = await f.req("/accounts", "owner", {
    name: "Compartida",
    bank: "Test",
    kind: "bank",
    opening_cents: 10000,
    opening_date: f.start,
  });
  const id = created.body.id;
  assert.equal(
    (
      await f.req(`/accounts/${id}/allocate-opening`, "owner", {
        allocations: [
          { business_id: "producalza", amount_cents: 6000 },
          { business_id: "marjorie", amount_cents: 4000 },
        ],
      })
    ).status,
    200
  );
  await f.bank(id, [
    { day: f.day, amount_cents: 3000, external_id: "shared-in" },
  ]);
  const m = await f.movement({ account_id: id, amount_cents: 2000 });
  const b = f.db.prepare("SELECT id FROM finance_bank_transactions").get();
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: b.id,
        amount_cents: 2000,
      })
    ).status,
    200
  );
  const all = (await f.req("/snapshot")).body,
    produ = (await f.req("/snapshot?business_id=producalza")).body;
  assert.equal(all.summary.balance_cents, 13000);
  assert.equal(all.summary.unassigned_cents, 1000);
  assert.equal(produ.summary.balance_cents, 8000);
  assert.equal(
    all.businesses.find((x) => x.id === "marjorie").funds_cents,
    4000
  );
  assert.equal(
    (
      await f.req(`/accounts/${id}/allocate-opening`, "owner", {
        allocations: [{ business_id: "producalza", amount_cents: 11000 }],
      })
    ).status,
    400
  );
  assert.equal(
    (await f.req("/snapshot?business_id=producalza")).body.summary
      .balance_cents,
    8000
  );
});
async function fixture(t, withProduction = false) {
  const db = new Database(":memory:");
  db.pragma("foreign_keys=ON");
  initFinanceDb(db);
  if (withProduction) {
    db.exec(`CREATE TABLE establishments (id INTEGER PRIMARY KEY,name TEXT UNIQUE,display_name TEXT,business_type TEXT,module_type TEXT,code_prefix TEXT,theme TEXT,logo_url TEXT,admin_username TEXT,admin_password TEXT,status TEXT,promoter_sales_enabled INTEGER);
      INSERT INTO establishments VALUES (1,'PRODUCALZA','Producalza','commercial','production','PC','producalza',NULL,NULL,NULL,'active',0);`);
    initProducalzaDb(db);
  }
  const member = db.prepare(
    "INSERT INTO finance_members (name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,?,?,?)"
  );
  const hash = passwordHash(password);
  member.run(
    "Owner",
    "owner",
    hash,
    "owner",
    JSON.stringify(["producalza", "marjorie", "gemashow", "personal"]),
    "[]"
  );
  member.run("Manager", "manager", hash, "manager", '["marjorie"]', "[]");
  member.run("Normita", "normita", hash, "collector", '["producalza"]', "[]");
  member.run("Peer", "peer", hash, "collector", '["producalza"]', "[]");
  member.run(
    "North",
    "north",
    hash,
    "collector",
    '["marjorie"]',
    '["marjorie-norte"]'
  );
  member.run("Reader", "reader", hash, "viewer", '["marjorie"]', "[]");
  const app = express();
  app.use(
    express.json({
      limit: "10mb",
      verify: (req, _res, buf) => (req.rawBody = buf),
    })
  );
  const production = withProduction
    ? registerProducalzaRoutes(app, db, () => 1)
    : null;
  registerFinanceRoutes(app, db, { production });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const cookies = new Map();
  async function raw(path, user = "owner", body, method, headers = {}) {
    return fetch(
      `http://127.0.0.1:${server.address().port}/api/finance${path}`,
      {
        method: method || (body ? "POST" : "GET"),
        headers: {
          "Content-Type": "application/json",
          "X-Finance-Request": "1",
          "X-Finance-Interactive": "1",
          ...(cookies.has(user) ? { Cookie: cookies.get(user) } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }
    );
  }
  async function req(path, user = "owner", body, method, headers) {
    const r = await raw(path, user, body, method, headers);
    return { status: r.status, body: await r.json() };
  }
  async function login(user = "owner") {
    const r = await raw("/login", user, { username: user, password });
    assert.equal(r.status, 200);
    cookies.set(user, r.headers.get("set-cookie").split(";")[0]);
    return r;
  }
  const day = financeDay();
  const start = `${day.slice(0, 7)}-01`;
  const account = async (business_id = null, name = "Bank") => {
    const r = await req("/accounts", "owner", {
      business_id,
      name,
      bank: "Test Bank",
      kind: "bank",
      last_four: "1234",
      opening_cents: 0,
      opening_date: start,
    });
    assert.equal(r.status, 201);
    return r.body.id;
  };
  const movement = async (overrides = {}, user = "owner") =>
    req("/movements", user, {
      business_id: "producalza",
      kind: "income",
      amount_cents: 10000,
      day,
      category: "Cobro",
      counterparty: "Cliente",
      ...overrides,
    });
  const bank = async (account_id, rows) =>
    req("/bank/import", "owner", { account_id, rows });
  const sale = (overrides = {}) => ({
    business_id: "marjorie",
    unit_id: "marjorie-norte",
    source_system: "alfabusiness",
    external_id: "sale-1",
    day,
    total_cents: 10000,
    refunded_cents: 0,
    state: "active",
    payments: [{ method: "cash", amount_cents: 10000 }],
    source_updated_at: `${day}T12:00:00-05:00`,
    ...overrides,
  });
  return {
    db,
    req,
    raw,
    login,
    cookies,
    day,
    start,
    account,
    movement,
    bank,
    sale,
  };
}

test("financial authentication is independent, uses private cookies, and never seeds demonstration in operation", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.req("/snapshot")).status, 401);
  const wrong = await f.req("/login", "owner", {
    username: "owner",
    password: "incorrect",
  });
  assert.equal(wrong.status, 401);
  const login = await f.login();
  const cookie = login.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/api\/finance/);
  const snapshot = await f.req("/snapshot");
  assert.equal(snapshot.body.summary.balance_cents, 0);
  assert.equal(snapshot.body.capabilities.demo, false);
  assert.ok(!JSON.stringify(snapshot.body).includes(password));
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_accounts").get().n,
    0
  );
});

test("sales, reported receipts, actual bank entries and reconciliation remain separate", async (t) => {
  const f = await fixture(t);
  await f.login();
  const account = await f.account();
  const m = await f.movement({ account_id: account });
  assert.equal(m.status, 201);
  importSale(f.db, f.sale({ total_cents: 10000 }));
  let s = (await f.req("/snapshot")).body.summary;
  assert.equal(s.sales_cents, 10000);
  assert.equal(s.income_cents, 0);
  assert.equal(s.balance_cents, 0);
  assert.equal(
    (
      await f.bank(account, [
        {
          day: f.day,
          amount_cents: 10000,
          reference: "REF-1",
          external_id: "BANK-1",
        },
      ])
    ).status,
    200
  );
  s = (await f.req("/snapshot")).body.summary;
  assert.equal(s.balance_cents, 10000);
  assert.equal(s.income_cents, 0);
  const b = f.db.prepare("SELECT id FROM finance_bank_transactions").get();
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: b.id,
        amount_cents: 10000,
      })
    ).status,
    200
  );
  s = (await f.req("/snapshot")).body.summary;
  assert.equal(s.balance_cents, 10000);
  assert.equal(s.income_cents, 10000);
  assert.equal(s.sales_cents, 10000);
});

test("bank imports are atomic, idempotent, and reject indistinguishable rows and altered identities", async (t) => {
  const f = await fixture(t);
  await f.login();
  const account = await f.account();
  const rows = [
    {
      day: f.day,
      amount_cents: 2000,
      reference: "R",
      external_id: "stable-bank-id",
    },
  ];
  assert.equal((await f.bank(account, rows)).body.imported, 1);
  assert.equal((await f.bank(account, rows)).body.duplicates, 1);
  assert.equal((await f.bank(account, [...rows, ...rows])).status, 400);
  assert.equal(
    (await f.bank(account, [{ ...rows[0], amount_cents: 3000 }])).status,
    409
  );
  assert.equal(
    (
      await f.bank(account, [
        { day: f.day, amount_cents: 1000, external_id: "new" },
        { ...rows[0], amount_cents: 3000 },
      ])
    ).status,
    409
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    1
  );
});

test("partial allocation cannot overdraw a receipt or reuse a bank entry; reversal preserves history", async (t) => {
  const f = await fixture(t);
  await f.login();
  const account = await f.account();
  const m = await f.movement({ amount_cents: 15000, account_id: account });
  await f.bank(account, [
    { day: f.day, amount_cents: 10000, external_id: "one" },
    { day: f.day, amount_cents: 5000, external_id: "two" },
  ]);
  const [one, two] = f.db
    .prepare("SELECT * FROM finance_bank_transactions ORDER BY id")
    .all();
  const a = await f.req("/reconcile", "owner", {
    movement_id: m.body.id,
    bank_transaction_id: one.id,
    amount_cents: 10000,
  });
  assert.equal(a.body.fully_reconciled, false);
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: one.id,
        amount_cents: 1,
      })
    ).status,
    409
  );
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: two.id,
        amount_cents: 6000,
      })
    ).status,
    409
  );
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: two.id,
        amount_cents: 5000,
      })
    ).body.fully_reconciled,
    true
  );
  const allocation = f.db
    .prepare("SELECT id FROM finance_allocations LIMIT 1")
    .get();
  assert.equal(
    (
      await f.req(
        `/allocations/${allocation.id}`,
        "owner",
        { reason: "Corregir referencia" },
        "DELETE"
      )
    ).status,
    200
  );
  assert.equal(
    f.db
      .prepare("SELECT status FROM finance_movements WHERE id=?")
      .get(m.body.id).status,
    "pending"
  );
  assert.ok(
    f.db
      .prepare(
        "SELECT id FROM finance_audit WHERE action='allocation.reversed'"
      )
      .get()
  );
});

test("reconciliation requires matching direction, account ownership, and approved expenses", async (t) => {
  const f = await fixture(t);
  await f.login();
  const account = await f.account("marjorie");
  await f.bank(account, [
    { day: f.day, amount_cents: -10000, external_id: "debit" },
  ]);
  const bank = f.db.prepare("SELECT id FROM finance_bank_transactions").get();
  const income = await f.movement();
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: income.body.id,
        bank_transaction_id: bank.id,
        amount_cents: 10000,
      })
    ).status,
    400
  );
  const expense = await f.movement({
    business_id: "marjorie",
    kind: "expense",
  });
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: expense.body.id,
        bank_transaction_id: bank.id,
        amount_cents: 10000,
      })
    ).status,
    400
  );
  await f.req(`/movements/${expense.body.id}/review`, "owner", {
    status: "approved",
  });
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: expense.body.id,
        bank_transaction_id: bank.id,
        amount_cents: 10000,
      })
    ).status,
    200
  );
});

test("collectors only see their records and cannot access private balances, peer evidence, or other businesses", async (t) => {
  const f = await fixture(t);
  for (const u of ["owner", "normita", "peer"]) await f.login(u);
  await f.account();
  await f.account("producalza");
  const own = await f.movement({}, "normita");
  const peer = await f.movement({ counterparty: "Private peer" }, "peer");
  await f.movement({
    business_id: "personal",
    counterparty: "Private personal",
  });
  const s = await f.req("/snapshot", "normita");
  assert.equal(s.body.movements.length, 1);
  assert.equal(s.body.movements[0].id, own.body.id);
  assert.equal(s.body.accounts.length, 0);
  assert.equal(s.body.bank_transactions.length, 0);
  assert.equal(s.body.budgets.length, 0);
  assert.equal(
    (await f.req("/snapshot?business_id=personal", "normita")).status,
    403
  );
  assert.equal(
    (
      await f.req(`/movements/${peer.body.id}/review`, "normita", {
        status: "approved",
      })
    ).status,
    403
  );
  assert.equal(
    (await f.movement({ business_id: "marjorie" }, "normita")).status,
    403
  );
});

test("unit assignments are enforced on writes, reads and account visibility", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("north");
  await f.account("marjorie");
  assert.equal(
    (
      await f.movement(
        { business_id: "marjorie", unit_id: "marjorie-valle" },
        "north"
      )
    ).status,
    403
  );
  assert.equal(
    (await f.movement({ business_id: "marjorie" }, "north")).status,
    403
  );
  assert.equal(
    (
      await f.movement(
        { business_id: "marjorie", unit_id: "marjorie-norte" },
        "north"
      )
    ).status,
    201
  );
  assert.equal((await f.req("/snapshot", "north")).body.accounts.length, 0);
});

test("viewer cannot write and manager cannot approve own requests or reconcile bank accounts", async (t) => {
  const f = await fixture(t);
  for (const u of ["owner", "manager", "reader"]) await f.login(u);
  assert.equal(
    (await f.movement({ business_id: "marjorie" }, "reader")).status,
    403
  );
  const m = await f.movement(
    { business_id: "marjorie", kind: "expense" },
    "manager"
  );
  assert.equal(
    (
      await f.req(`/movements/${m.body.id}/review`, "manager", {
        status: "approved",
      })
    ).status,
    403
  );
  assert.equal(
    (
      await f.req(`/movements/${m.body.id}/review`, "owner", {
        status: "approved",
      })
    ).status,
    200
  );
  assert.equal(
    (await f.req("/bank/import", "manager", { account_id: 1, rows: [] }))
      .status,
    403
  );
  assert.equal((await f.req("/members", "manager")).status, 403);
});

test("sales deliveries are idempotent, versioned and reject conflicting equal versions", async (t) => {
  const f = await fixture(t);
  const sale = f.sale();
  assert.equal(importSale(f.db, sale).ignored, false);
  assert.equal(importSale(f.db, { ...sale }).ignored, true);
  assert.throws(
    () => importSale(f.db, { ...sale, total_cents: 20000 }),
    /misma versión/
  );
  const updated = {
    ...sale,
    state: "cancelled",
    source_updated_at: `${f.day}T13:00:00-05:00`,
  };
  assert.equal(importSale(f.db, updated).ignored, false);
  assert.equal(importSale(f.db, sale).ignored, true);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM finance_sales").get().n, 1);
  assert.equal(
    f.db.prepare("SELECT state FROM finance_sales").get().state,
    "cancelled"
  );
  assert.throws(
    () =>
      importSale(f.db, {
        ...sale,
        payments: [{ method: "cash", amount_cents: 10001 }],
      }),
    /desglose/
  );
});

test("signed AlfaBusiness deliveries validate raw payload, timestamp and business scope", async (t) => {
  const f = await fixture(t);
  const old = process.env.FINANCE_SALES_WEBHOOK_SECRET;
  process.env.FINANCE_SALES_WEBHOOK_SECRET =
    "test-webhook-secret-at-least-32-characters";
  t.after(() => {
    if (old === undefined) delete process.env.FINANCE_SALES_WEBHOOK_SECRET;
    else process.env.FINANCE_SALES_WEBHOOK_SECRET = old;
  });
  const payload = f.sale({ business_id: "personal" });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sign = (body, stamp) =>
    crypto
      .createHmac("sha256", process.env.FINANCE_SALES_WEBHOOK_SECRET)
      .update(`${stamp}.${JSON.stringify(body)}`)
      .digest("hex");
  const headers = {
    "x-finance-timestamp": timestamp,
    "x-finance-signature": sign(payload, timestamp),
  };
  assert.equal(
    (
      await f.req(
        "/integrations/alfabusiness",
        "none",
        payload,
        "POST",
        headers
      )
    ).status,
    200
  );
  assert.equal(
    f.db.prepare("SELECT business_id FROM finance_sales").get().business_id,
    "marjorie"
  );
  assert.equal(
    (
      await f.req(
        "/integrations/alfabusiness",
        "none",
        { ...payload, total_cents: 11000 },
        "POST",
        headers
      )
    ).status,
    401
  );
  const stale = String(Number(timestamp) - 400);
  assert.equal(
    (
      await f.req("/integrations/alfabusiness", "none", payload, "POST", {
        "x-finance-timestamp": stale,
        "x-finance-signature": sign(payload, stale),
      })
    ).status,
    401
  );
});

test('signed AlfaBusiness delivery accepts the reported sale 866 envelope and repeats return the same financial ID',async t=>{
  const f=await fixture(t),old=process.env.FINANCE_SALES_WEBHOOK_SECRET;process.env.FINANCE_SALES_WEBHOOK_SECRET='test-only-alfabusiness-secret-866-000000';t.after(()=>{if(old===undefined)delete process.env.FINANCE_SALES_WEBHOOK_SECRET;else process.env.FINANCE_SALES_WEBHOOK_SECRET=old;});
  // Synthetic amounts: the report supplies ID, branch and invoice, not its real total.
  const body={event:'sale.registered',occurred_at:'2026-11-11T21:30:56Z',promo_code:null,local:'marjorie-sur',sale:{id:866,local:'Quito Sur',invoice_number:'000000104',sold_at:'2026-11-11T16:20:00-05:00',total:12.34,payments:[{method:'cash',amount_cents:1234}]}};
  const send=async(value=body,path='/integrations/alfabusiness')=>{const timestamp=String(Math.floor(Date.now()/1000));return f.req(path,'none',value,'POST',{'idempotency-key':'mb-sale-866','x-finance-timestamp':timestamp,'x-finance-signature':crypto.createHmac('sha256',process.env.FINANCE_SALES_WEBHOOK_SECRET).update(timestamp+'.'+JSON.stringify(value)).digest('hex')});};
  const accepted=await send();assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.equal(accepted.body.external_id,'866');assert.equal(accepted.body.unit_id,'marjorie-sur');
  const repeated=await send();assert.equal(repeated.status,200);assert.equal(repeated.body.id,accepted.body.id);assert.equal(repeated.body.ignored,true);
  const stored=f.db.prepare('SELECT * FROM finance_sales').get();assert.equal(stored.document_number,'000000104');assert.equal(stored.total_cents,1234);assert.equal(stored.day,'2026-11-11');assert.equal(stored.business_id,'marjorie');assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,0);
  assert.equal((await send({...body,sale:{...body.sale,total:13}})).status,409);
  const canonical={external_id:'866',unit_id:'marjorie-sur',document_number:'000000104',day:'2026-11-11',total_cents:1234,refunded_cents:0,state:'active',source_updated_at:body.occurred_at,payments:body.sale.payments,promo_code:null};
  const canonicalRetry=await send(canonical);assert.equal(canonicalRetry.status,200);assert.equal(canonicalRetry.body.id,accepted.body.id);assert.equal(canonicalRetry.body.ignored,true);
  assert.equal((await send({...body,local:'Norte'})).status,400);
  const noLocal={...body};delete noLocal.local;noLocal.sale={...body.sale};delete noLocal.sale.local;assert.equal((await send(noLocal,'/integrations/alfabusiness?local=marjorie-sur')).status,400);
});

test('real AlfaBusiness sale.upserted shapes for 866 and 870 import paid card sales with original dates and stable versions',async t=>{
  const f=await fixture(t),old=process.env.FINANCE_SALES_WEBHOOK_SECRET;
  process.env.FINANCE_SALES_WEBHOOK_SECRET='test-only-upsert-secret-at-least-32-characters';
  t.after(()=>{if(old===undefined)delete process.env.FINANCE_SALES_WEBHOOK_SECRET;else process.env.FINANCE_SALES_WEBHOOK_SECRET=old;});
  const send=body=>{const timestamp=String(Math.floor(Date.now()/1000));return f.req('/integrations/alfabusiness','none',body,'POST',{'idempotency-key':`mb-sale-${body.sale.id}`,'x-finance-timestamp':timestamp,'x-finance-signature':crypto.createHmac('sha256',process.env.FINANCE_SALES_WEBHOOK_SECRET).update(timestamp+'.'+JSON.stringify(body)).digest('hex')});};
  for(const body of alfaBusinessUpserts){
    const accepted=await send(body);assert.equal(accepted.status,200,JSON.stringify(accepted.body));
    const row=f.db.prepare('SELECT * FROM finance_sales WHERE id=?').get(accepted.body.id);
    assert.equal(row.external_id,String(body.sale.id));assert.equal(row.unit_id,body.unit_id);assert.equal(row.document_number,body.sale.invoice_number);
    assert.equal(row.day,body.sale.sold_at.slice(0,10));assert.equal(row.total_cents,body.sale.total*100);assert.equal(row.state,'active');
    assert.equal(row.source_updated_at,new Date(body.sale.updated_at).toISOString());assert.deepEqual(JSON.parse(row.payments_json),[{method:'card',amount_cents:body.sale.total*100}]);
    assert.ok(!row.payload_json.includes('clave_acceso'));
    const retry=await send({...body,occurred_at:'2026-11-12T00:00:00-05:00'});assert.equal(retry.status,200);assert.equal(retry.body.id,accepted.body.id);assert.equal(retry.body.ignored,true);
    const conflicting=structuredClone(body);conflicting.sale.total+=1;conflicting.sale.amount_paid+=1;conflicting.sale.payment_methods[0].amount+=1;
    assert.equal((await send(conflicting)).status,409);
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_sales').get().n,2);assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,0);
  const base=alfaBusinessUpserts[1],change=patch=>({...structuredClone(base),sale:{...structuredClone(base.sale),...patch}});
  for(const patch of [
    {amount_paid:187},{balance_due:1},{payment_methods:[{method:'tarjeta',amount:187}]},
    {payment_methods:[{method:'misterioso',amount:188}]},
    {payments:[{method:'cash',amount_cents:18800}]},
    {status:{...base.sale.status,is_voided:'false'}},
    {status:{...base.sale.status,invoice_status:'unknown'}},
    {returns:[{id:1,amount:10}]},
    {status:{...base.sale.status,invoice_void_status:'pending'}},
    {state:'active',status:{...base.sale.status,is_voided:true}},
  ])assert.equal((await send(change(patch))).status,400,JSON.stringify(patch));
  const mixed=change({id:'mixed-upsert',amount_paid:100,balance_due:88,payment_methods:[{method:'efectivo',amount:40},{method:'transferencia',amount:60}]});
  assert.equal((await send(mixed)).status,200);
  const complete=structuredClone(mixed);complete.sale.amount_paid=188;complete.sale.balance_due=0;complete.sale.payment_methods.push({method:'tarjeta',amount:88});complete.sale.updated_at='2026-11-12T01:00:00-05:00';
  const updated=await send(complete);assert.equal(updated.status,200);assert.equal((await send(mixed)).body.ignored,true);
  const voided=change({status:{...base.sale.status,is_voided:true},void:{reason:'fixture'},updated_at:'2026-11-12T01:00:00-05:00'});
  const cancelled=await send(voided);assert.equal(cancelled.status,200);assert.equal(f.db.prepare('SELECT state FROM finance_sales WHERE id=?').get(cancelled.body.id).state,'cancelled');
  assert.equal((await send(base)).body.ignored,true);
});

test('AlfaBusiness records authenticated rejection reasons without logging credentials or the customer payload',async t=>{
  const f=await fixture(t),old=process.env.FINANCE_SALES_WEBHOOK_SECRET,originalWarn=console.warn,captured=[];
  process.env.FINANCE_SALES_WEBHOOK_SECRET='test-only-diagnostic-secret-00000000';console.warn=(...v)=>captured.push(v.join(' '));t.after(()=>{console.warn=originalWarn;if(old===undefined)delete process.env.FINANCE_SALES_WEBHOOK_SECRET;else process.env.FINANCE_SALES_WEBHOOK_SECRET=old;});
  const body={external_id:'870',local:'JC SEBASTIAN — Paseo El Bosque',customer_name:'PRIVATE-CUSTOMER-NAME'},timestamp=String(Math.floor(Date.now()/1000));
  const signature=crypto.createHmac('sha256',process.env.FINANCE_SALES_WEBHOOK_SECRET).update(timestamp+'.'+JSON.stringify(body)).digest('hex');
  const r=await f.req('/integrations/alfabusiness','none',body,'POST',{'x-finance-timestamp':timestamp,'x-finance-signature':signature});assert.equal(r.status,400);
  const lines=captured.join('\n');assert.ok(lines.includes('AlfaBusiness delivery rejected'));assert.ok(lines.includes('"external_id":"870"'));assert.ok(lines.includes('"authenticated":true'));assert.ok(!lines.includes('PRIVATE-CUSTOMER-NAME'));assert.ok(!lines.includes(signature));assert.ok(!lines.includes(process.env.FINANCE_SALES_WEBHOOK_SECRET));
});

test('AlfaBusiness accepts explicit branch aliases for all four stores and rejects unsigned body changes',async t=>{
  const f=await fixture(t),old=process.env.FINANCE_SALES_WEBHOOK_SECRET;process.env.FINANCE_SALES_WEBHOOK_SECRET='test-only-alfabusiness-aliases-00000000';t.after(()=>{if(old===undefined)delete process.env.FINANCE_SALES_WEBHOOK_SECRET;else process.env.FINANCE_SALES_WEBHOOK_SECRET=old;});
  for(const [field,name,unit]of [['local','Quito Norte','marjorie-norte'],['sucursal','Quito Sur','marjorie-sur'],['location','Valle','marjorie-valle'],['branch_name','JC Sebastián / Paseo El Bosque','marjorie-bosque'],['unitId','marjorie-bosque','marjorie-bosque']]){
    const payload=f.sale({external_id:'alias-'+field,[field]:name});delete payload.unit_id;const timestamp=String(Math.floor(Date.now()/1000)),headers={'x-finance-timestamp':timestamp,'x-finance-signature':crypto.createHmac('sha256',process.env.FINANCE_SALES_WEBHOOK_SECRET).update(timestamp+'.'+JSON.stringify(payload)).digest('hex')};
    const result=await f.req('/integrations/alfabusiness','none',payload,'POST',headers);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.unit_id,unit);
    assert.equal((await f.req('/integrations/alfabusiness','none',{...payload,[field]:'Otro local'},'POST',headers)).status,401);
  }
});

test("cash closing uses actual imported payment breakdown and flags later source changes", async (t) => {
  const f = await fixture(t);
  await f.login();
  importSale(
    f.db,
    f.sale({
      total_cents: 25000,
      payments: [
        { method: "cash", amount_cents: 10000 },
        { method: "card", amount_cents: 15000 },
      ],
    })
  );
  const body = {
    unit_id: "marjorie-norte",
    day: f.day,
    opening_cents: 2000,
    deposits_cents: 5000,
    counted_cents: 7000,
    note: "",
  };
  const closing = await f.req("/closings", "owner", body);
  assert.equal(closing.status, 201);
  assert.equal(closing.body.expected_cents, 7000);
  assert.equal(closing.body.difference_cents, 0);
  assert.equal((await f.req("/closings", "owner", body)).status, 409);
  assert.equal(
    (await f.movement({ business_id: "marjorie", unit_id: "marjorie-norte" }))
      .status,
    409
  );
  importSale(
    f.db,
    f.sale({
      total_cents: 26000,
      payments: [
        { method: "cash", amount_cents: 11000 },
        { method: "card", amount_cents: 15000 },
      ],
      source_updated_at: `${f.day}T13:00:00-05:00`,
    })
  );
  assert.equal(
    f.db.prepare("SELECT needs_review FROM finance_closings").get()
      .needs_review,
    1
  );
  assert.equal(
    (
      await f.req(`/closings/${closing.body.id}/reopen`, "owner", {
        reason: "Revisar nueva venta",
      })
    ).status,
    200
  );
  assert.ok(
    f.db
      .prepare("SELECT id FROM finance_audit WHERE action='cash.reopened'")
      .get()
  );
});

test("recurring expenses create pending commitments once per month and never debit accounts", async (t) => {
  const f = await fixture(t);
  await f.login();
  const r = await f.req("/recurring", "owner", {
    business_id: "marjorie",
    name: "Rent",
    category: "Arriendo",
    counterparty: "Landlord",
    amount_cents: 100000,
    due_day: 5,
  });
  assert.equal(r.status, 201);
  assert.equal(
    (await f.req("/recurring/generate", "owner", { month: f.day.slice(0, 7) }))
      .body.created,
    1
  );
  assert.equal(
    (await f.req("/recurring/generate", "owner", { month: f.day.slice(0, 7) }))
      .body.created,
    0
  );
  const s = (await f.req("/snapshot")).body;
  assert.equal(s.summary.pending_cents, 100000);
  assert.equal(s.summary.expense_cents, 0);
  assert.equal(s.summary.balance_cents, 0);
});

test("private evidence is encrypted, format-checked, deduplicated and scoped to its uploader", async (t) => {
  const f = await fixture(t);
  for (const u of ["owner", "normita", "peer"]) await f.login(u);
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO8sAAAAASUVORK5CYII=";
  const body = {
    business_id: "producalza",
    name: "receipt.png",
    mime: "image/png",
    data: png,
  };
  const created = await f.req("/evidence", "normita", body);
  assert.equal(created.status, 201);
  assert.equal(
    (await f.req("/evidence", "normita", body)).body.duplicate,
    true
  );
  assert.equal((await f.req("/evidence", "peer", body)).status, 409);
  assert.equal(
    (await f.req("/evidence", "normita", { ...body, mime: "application/pdf" }))
      .status,
    400
  );
  assert.equal(
    (await f.raw(`/evidence/${created.body.id}`, "peer")).status,
    404
  );
  const downloaded = await f.raw(`/evidence/${created.body.id}`, "normita");
  assert.equal(downloaded.status, 200);
  const raw = Buffer.from(png, "base64");
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), raw);
  const encrypted = f.db
    .prepare("SELECT encrypted FROM finance_evidence")
    .get().encrypted;
  assert.notDeepEqual(encrypted, raw);
  assert.deepEqual(decryptDocument(encrypted), raw);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptDocument(tampered));
});

test("CSRF, revocation and idle sessions are enforced on financial mutations", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("normita");
  assert.equal(
    (
      await f.req("/movements", "owner", {}, "POST", {
        "X-Finance-Request": "",
      })
    ).status,
    403
  );
  assert.equal(
    (
      await f.req("/movements", "owner", {}, "POST", {
        Origin: "https://unrelated.example",
      })
    ).status,
    403
  );
  const member = f.db
    .prepare("SELECT id FROM finance_members WHERE username='normita'")
    .get();
  assert.equal(
    (await f.req(`/members/${member.id}/status`, "owner", { active: false }))
      .status,
    200
  );
  assert.equal((await f.req("/snapshot", "normita")).status, 401);
  f.db
    .prepare("UPDATE finance_sessions SET last_seen=?")
    .run(Date.now() - 31 * 60 * 1000);
  assert.equal((await f.req("/snapshot")).status, 401);
});

test("integer cents, valid dates and Ecuador midnight boundaries are strict", async (t) => {
  const f = await fixture(t);
  await f.login();
  assert.equal((await f.movement({ amount_cents: 10.5 })).status, 400);
  assert.equal((await f.movement({ amount_cents: -1 })).status, 400);
  assert.equal((await f.movement({ day: "2026-13-01" })).status, 400);
  assert.equal((await f.movement({ day: "2026-02-30" })).status, 400);
  assert.equal(financeDay("2026-11-09T04:59:59Z"), "2026-11-08");
  assert.equal(financeDay("2026-11-09T05:00:00Z"), "2026-11-09");
  assert.throws(() => validDay("2025-02-29"));
  assert.equal(validDay("2024-02-29"), "2024-02-29");
});

test("CSV output neutralizes formulas and audit hashes retain a verifiable chain", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.movement({ counterparty: '=HYPERLINK("bad")' });
  const csv = csvExport(f.db.prepare("SELECT * FROM finance_movements").all());
  assert.match(csv, /'=HYPERLINK/);
  const events = f.db.prepare("SELECT * FROM finance_audit ORDER BY id").all();
  let previous = "GENESIS";
  for (const e of events) {
    assert.equal(e.previous_hash, previous);
    const values = [
      e.business_id,
      e.actor,
      e.action,
      e.entity,
      e.entity_id,
      e.before_json,
      e.after_json,
      e.previous_hash,
      e.created_at,
    ];
    assert.equal(
      e.hash,
      crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex")
    );
    previous = e.hash;
  }
});

test("a complete SQLite backup retains encrypted evidence and ledger consistency", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.movement();
  const fs = await import("node:fs/promises"),
    os = await import("node:os"),
    path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gema-finance-test-"));
  const target = path.join(dir, "backup.sqlite");
  try {
    await f.db.backup(target);
    const copy = new Database(target, { readonly: true });
    assert.equal(copy.pragma("quick_check", { simple: true }), "ok");
    assert.equal(
      copy.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
      1
    );
    copy.close();
  } finally {
    const resolved = path.resolve(dir),
      temporary = path.resolve(os.tmpdir()) + path.sep;
    assert.ok(
      resolved.startsWith(temporary) &&
        path.basename(resolved).startsWith("gema-finance-test-")
    );
    await fs.rm(resolved, { recursive: true, force: true });
  }
});

test("transfers preserve total funds and never count as revenue or expense", async (t) => {
  const f = await fixture(t);
  await f.login();
  const from = await f.account("producalza", "Origen"),
    to = await f.account("marjorie", "Destino");
  const result = await f.req("/transfers", "owner", {
    from_account_id: from,
    to_account_id: to,
    amount_cents: 5000,
    confirm_bank: true,
    day: f.day,
    description: "Fondos prestados entre negocios",
  });
  assert.equal(result.status, 201);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_allocations').get().n,2);
  const s = (await f.req("/snapshot")).body.summary;
  assert.equal(s.balance_cents, 0);
  assert.equal(s.income_cents, 0);
  assert.equal(s.expense_cents, 0);
});

test('confirmed interbank transfer updates both accounts, charges only origin and is idempotent',async t=>{
 const f=await fixture(t);await f.login();const from=await f.account('producalza','Origen'),to=await f.account('marjorie','Destino');
 f.db.prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?").run(from);
 f.db.prepare("UPDATE finance_accounts SET bank='Guayaquil' WHERE id=?").run(to);
 const body={idempotency_key:'12345678-1234-1234-1234-123456789012',from_account_id:from,to_account_id:to,amount_cents:5000,day:f.day,description:'Traslado propio realizado',reference:'OWN-API-12345'};
 assert.equal((await f.req('/transfers','owner',body)).status,400);
 const out=await f.req('/transfers','owner',{...body,confirm_bank:true});assert.equal(out.status,201,JSON.stringify(out.body));
 assert.equal((await f.req('/transfers','owner',{...body,confirm_bank:true})).body.duplicate,true);
 const s=(await f.req('/snapshot')).body;assert.equal(s.accounts.find(a=>a.id===from).balance_cents,-5041);assert.equal(s.accounts.find(a=>a.id===to).balance_cents,5000);
 assert.equal(s.summary.income_cents,0);assert.equal(s.summary.expense_cents,41);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_own_transfers').get().n,1);
});

test("cash custody transfers require physical confirmation and affect only the cash journal", async (t) => {
  const f = await fixture(t);
  await f.login();
  const create = async (name, opening) => {
    const r = await f.req("/accounts", "owner", {
      business_id: "gemashow",
      name,
      bank: "Custodia",
      kind: "custody",
      opening_cents: opening,
      opening_date: f.start,
    });
    return r.body.id;
  };
  const from = await create("Responsable A", 10000),
    to = await create("Responsable B", 0);
  const body = {
    from_account_id: from,
    to_account_id: to,
    amount_cents: 3000,
    day: f.day,
    description: "Entrega física de fondos de evento",
  };
  assert.equal((await f.req("/transfers", "owner", body)).status, 400);
  assert.equal(
    (await f.req("/transfers", "owner", { ...body, confirm_cash: true }))
      .status,
    201
  );
  const s = (await f.req("/snapshot")).body;
  assert.equal(s.accounts.find((a) => a.id === from).balance_cents, 7000);
  assert.equal(s.accounts.find((a) => a.id === to).balance_cents, 3000);
  assert.equal(s.summary.income_cents, 0);
  assert.equal(s.summary.expense_cents, 0);
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM finance_bank_transactions WHERE source='cash_journal'"
      )
      .get().n,
    2
  );
});

test("TOTP matches RFC 6238 vectors and blocks replayed steps", () => {
  const secret = encodeBase32(Buffer.from("12345678901234567890"));
  for (const [seconds, expected] of [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])
    assert.equal(totp(secret, seconds * 1000, 8), expected);
  const now = Date.now(),
    step = Math.floor(now / 30000),
    code = totp(secret, now);
  assert.equal(validTotpStep(secret, code, -1, now), step);
  assert.equal(validTotpStep(secret, code, step, now), null);
});

test("MFA enrollment encrypts the secret, requires a second factor, and consumes recovery codes once", async (t) => {
  const f = await fixture(t);
  await f.login();
  const enrollment = await f.req("/security/totp/start", "owner", { password });
  assert.equal(enrollment.status, 200);
  assert.match(enrollment.body.qr, /^data:image\/png/);
  const confirmed = await f.req("/security/totp/confirm", "owner", {
    code: totp(enrollment.body.secret),
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.recovery_codes.length, 8);
  const stored = f.db
    .prepare(
      "SELECT mfa_secret,mfa_enabled FROM finance_members WHERE username='owner'"
    )
    .get();
  assert.equal(stored.mfa_enabled, 1);
  assert.notEqual(stored.mfa_secret.toString(), enrollment.body.secret);
  assert.equal(
    (await f.req("/login", "owner", { username: "owner", password })).body.code,
    "MFA_REQUIRED"
  );
  assert.equal(
    (
      await f.req("/login", "owner", {
        username: "owner",
        password,
        code: totp(enrollment.body.secret),
      })
    ).status,
    401
  );
  const code = confirmed.body.recovery_codes[0];
  assert.equal(
    (await f.req("/login", "owner", { username: "owner", password, code }))
      .status,
    200
  );
  assert.equal(
    (await f.req("/login", "owner", { username: "owner", password, code }))
      .status,
    401
  );
  assert.equal((await f.req("/security", "owner")).body.recovery_remaining, 7);
  assert.ok(
    !f.db
      .prepare("SELECT hash FROM finance_recovery_codes LIMIT 1")
      .get()
      .hash.includes(code)
  );
  assert.equal(
    (
      await f.req("/security/totp/reset", "owner", {
        password,
        code: confirmed.body.recovery_codes[1],
      })
    ).status,
    200
  );
  assert.equal((await f.req("/security", "owner")).body.mfa_enabled, false);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_recovery_codes").get().n,
    0
  );
});

test("AI receives only scoped context, cannot mutate records, and filters invented citations", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("normita");
  await f.movement({ counterparty: "Visible client" }, "normita");
  await f.movement({
    business_id: "personal",
    counterparty: "Private personal marker",
  });
  const oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only-not-a-real-api-key";
  t.after(() => {
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = oldKey;
  });
  const actualFetch = globalThis.fetch;
  let request;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url) === "https://api.openai.com/v1/responses") {
      request = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          status: "completed",
          output: [
            {
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    answer: "Consulta de datos autorizados",
                    movement_ids: [999999],
                  }),
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return actualFetch(url, options);
  });
  const result = await f.req("/assistant", "normita", {
    question: "Resume mis cobros",
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.movement_ids, []);
  assert.equal(request.store, false);
  assert.equal(request.text.format.type, "json_schema");
  assert.ok(!JSON.stringify(request).includes("Private personal marker"));
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    2
  );
});

test("a reconciled Producalza receipt updates its original order once and reversal restores the pending balance", async (t) => {
  const f = await fixture(t, true);
  await f.login();
  const client = f.db
    .prepare(
      "INSERT INTO production_clients (establishment_id,name) VALUES (1,'Cliente de prueba')"
    )
    .run().lastInsertRowid;
  const order = f.db
    .prepare(
      "INSERT INTO production_orders (establishment_id,client_id,order_number,status) VALUES (1,?,'PC-TEST-1','received')"
    )
    .run(client).lastInsertRowid;
  f.db
    .prepare(
      "INSERT INTO production_order_payments (establishment_id,order_id,payment_type,amount,status,reference) VALUES (1,?,'saldo',500,'pending','MANUAL-TOTAL-PENDIENTE')"
    )
    .run(order);
  const account = await f.account("producalza");
  const m = await f.movement({
    amount_cents: 20000,
    account_id: account,
    order_id: Number(order),
    reference: "BANK-PC-TEST",
  });
  await f.bank(account, [
    {
      day: f.day,
      amount_cents: 20000,
      reference: "BANK-PC-TEST",
      external_id: "pc-test",
    },
  ]);
  const b = f.db.prepare("SELECT id FROM finance_bank_transactions").get();
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: b.id,
        amount_cents: 20000,
      })
    ).status,
    200
  );
  let paid = f.db
    .prepare(
      "SELECT * FROM production_order_payments WHERE order_id=? AND status='paid'"
    )
    .all(order);
  assert.equal(paid.length, 1);
  assert.equal(paid[0].amount, 200);
  assert.equal(
    f.db
      .prepare(
        "SELECT SUM(amount) n FROM production_order_payments WHERE order_id=? AND status='pending'"
      )
      .get(order).n,
    300
  );
  syncInternalSources(f.db, { username: "owner" });
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_movements").get().n,
    1
  );
  const allocation = f.db.prepare("SELECT id FROM finance_allocations").get();
  assert.equal(
    (
      await f.req(
        `/allocations/${allocation.id}`,
        "owner",
        { reason: "Revisar acreditación" },
        "DELETE"
      )
    ).status,
    200
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT SUM(amount) n FROM production_order_payments WHERE order_id=? AND status='pending'"
      )
      .get(order).n,
    500
  );
  assert.equal(
    (
      await f.req("/reconcile", "owner", {
        movement_id: m.body.id,
        bank_transaction_id: b.id,
        amount_cents: 20000,
      })
    ).status,
    200
  );
  paid = f.db
    .prepare(
      "SELECT * FROM production_order_payments WHERE order_id=? AND status='paid'"
    )
    .all(order);
  assert.equal(paid.length, 1);
  assert.equal(paid[0].amount, 200);
});

test("Sur routes recipient-bank receipts to Marlon or Morelia and enforces the reviewer on the server", async (t) => {
  const f = await fixture(t);
  f.db.prepare("INSERT INTO finance_members (name,username,password_hash,role,business_ids,unit_ids,review_unit_ids) VALUES (?,?,?,'collector','[\"marjorie\"]',?,?)").run("South", "south", passwordHash(password), '["marjorie-sur"]', '[]');
  f.db.prepare("INSERT INTO finance_members (name,username,password_hash,role,business_ids,unit_ids,review_unit_ids) VALUES (?,?,?,'collector','[\"marjorie\"]','[]','[\"marjorie-sur\"]')").run("Morelia", "morelia", passwordHash(password));
  await f.login(); await f.login("south"); await f.login("morelia");
  function evidence(analysis = null) {
    return Number(f.db.prepare("INSERT INTO finance_evidence (business_id,unit_id,name,mime,bytes,sha256,encrypted,created_by,analysis) VALUES ('marjorie','marjorie-sur','fixture.png','image/png',1,?,?,'south',?)").run(crypto.randomUUID(), encryptDocument(Buffer.from("fixture")), analysis && JSON.stringify(analysis)).lastInsertRowid);
  }
  const body = { unit_id: "marjorie-sur", amount_cents: 2000, evidence_id: evidence() };
  assert.equal((await f.req("/store-receipts", "south", body)).status, 400);
  const guay = await f.req("/store-receipts", "south", { ...body, receiving_bank: "Banco Guayaquil" });
  assert.equal(guay.status, 201); assert.equal(guay.body.responsible, "Marlon");
  assert.equal((await f.req(`/store-receipts/${guay.body.id}/confirm`, "morelia", {})).status, 403);
  let list = (await f.req("/store-receipts")).body.receipts;
  assert.equal(list.find((r) => r.id === guay.body.id).assigned_to_me, true);
  assert.equal((await f.req("/store-receipts", "morelia")).body.receipts.some((r) => r.id === guay.body.id), false);
  const same = await f.req("/store-receipts", "south", { ...body, receiving_bank: "Guayaquil" });
  assert.equal(same.body.duplicate, true);
  assert.equal((await f.req("/store-receipts", "south", { ...body, receiving_bank: "Pichincha" })).status, 409);
  const pich = await f.req("/store-receipts", "south", { ...body, evidence_id: evidence({ receiving_bank: "Banco Pichincha" }) });
  assert.equal(pich.status, 201); assert.equal(pich.body.responsible, "Morelia");
  list = (await f.req("/store-receipts")).body.receipts;
  assert.equal(list.find((r) => r.id === pich.body.id).assigned_to_me, false);
  const moreList = (await f.req("/store-receipts", "morelia")).body.receipts;
  assert.equal(moreList.find((r) => r.id === pich.body.id).assigned_to_me, true);
  const pichAccount=await f.account(null,'Pichincha destino'),guayAccount=await f.account(null,'Guayaquil destino');
  f.db.prepare("UPDATE finance_accounts SET bank='Pichincha',holder_key='more-sur' WHERE id=?").run(pichAccount);f.db.prepare("UPDATE finance_accounts SET bank='Guayaquil' WHERE id=?").run(guayAccount);
  assert.equal((await f.req(`/store-receipts/${pich.body.id}/confirm`, "morelia", {account_id:guayAccount})).status,403);
  assert.equal((await f.req(`/store-receipts/${pich.body.id}/confirm`, "morelia", {account_id:pichAccount})).status, 200);
  assert.equal((await f.req(`/store-receipts/${guay.body.id}/confirm`, "owner", {account_id:guayAccount,already_in_balance:true})).status, 200);
  assert.equal(f.db.prepare("SELECT count(*) n FROM finance_bank_transactions").get().n, 2);
  const accounts=(await f.req('/snapshot')).body.accounts;assert.equal(f.db.prepare('SELECT SUM(amount_cents) n FROM finance_bank_transactions WHERE account_id=?').get(pichAccount).n,2000);assert.equal(accounts.find(a=>a.id===guayAccount).balance_cents,0);
});

test("full account numbers are owner-managed, encrypted and never exposed to other readers", async (t) => {
  const f = await fixture(t);
  await f.login();
  await f.login("reader");
  const id = await f.account("marjorie");
  assert.equal(
    (await f.req(`/accounts/${id}/number`, "reader", { number: "0000001234" }))
      .status,
    403,
  );
  assert.equal(
    (await f.req(`/accounts/${id}/number`, "owner", { number: "0000009999" }))
      .status,
    400,
  );
  assert.equal(
    (await f.req(`/accounts/${id}/number`, "owner", { number: "0000001234" }))
      .status,
    200,
  );
  assert.equal(
    (await f.req("/snapshot")).body.accounts.find((a) => a.id === id)
      .account_number,
    "0000001234",
  );
  assert.equal(
    (await f.req("/snapshot", "reader")).body.accounts.find((a) => a.id === id),
    undefined,
  );
  assert.equal(
    (
      await f.req("/custody/henry/account-number", "reader", {
        number: "0000005678",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.req("/custody/henry/account-number", "owner", {
        number: "0000005678",
      })
    ).status,
    200,
  );
  const settings = f.db
    .prepare("SELECT encrypted FROM finance_runtime_settings")
    .all();
  assert.equal(
    settings.some(
      (r) =>
        r.encrypted.toString().includes("0000001234") ||
        r.encrypted.toString().includes("0000005678"),
    ),
    false,
  );
  const log = f.db.prepare("SELECT * FROM finance_audit").all();
  assert.equal(JSON.stringify(log).includes("0000001234"), false);
});


test('financial conversation is restricted to the four responsible people',async t=>{
 const f=await fixture(t);await f.login();await f.login('normita');await f.login('reader');await f.login('north');
 for(const name of ['german','morelia'])f.db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,'collector','[\"producalza\"]','[]')").run(name,name,passwordHash(password));
 for(const name of ['german','morelia'])await f.login(name);
 for(const name of ['owner','german','morelia','normita'])assert.equal((await f.req('/assistant',name,{question:'¿Qué ventas hay hoy?'})).status,200);
 for(const name of ['reader','north'])assert.equal((await f.req('/assistant',name,{question:'¿Qué ventas hay hoy?'})).status,403);
});

test('remembered devices survive inactivity while ordinary sessions still expire',async t=>{
 const f=await fixture(t);await f.login();
 f.db.prepare('UPDATE finance_sessions SET last_seen=?').run(Date.now()-3600000);assert.equal((await f.req('/snapshot')).status,401);
 await f.login();const remembered=await f.raw('/remember-device','owner',{remember:true});assert.equal(remembered.status,200);assert.match(remembered.headers.get('set-cookie'),new RegExp('Max-Age='+SESSION_COOKIE_MS/1000));assert.match(remembered.headers.get('set-cookie'),/HttpOnly/);
 f.db.prepare('UPDATE finance_sessions SET last_seen=?').run(Date.now()-3600000);assert.equal((await f.req('/snapshot')).status,200);
 assert.equal((await f.req('/session')).body.remember_device,true);
 await f.req('/remember-device','owner',{remember:false});f.db.prepare('UPDATE finance_sessions SET last_seen=?').run(Date.now()-3600000);assert.equal((await f.req('/snapshot')).status,401);
});

test('remembered sessions renew cookies beyond a year and logout revokes bank readers',async t=>{
 const f=await fixture(t);
 const login=await f.raw('/login','owner',{username:'owner',password,remember:true});assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0],headers={Cookie:cookie};
 const stored=f.db.prepare('SELECT * FROM finance_sessions').get();assert.equal(stored.expires_at,REMEMBERED_SESSION_EXPIRY);
 f.db.prepare('UPDATE finance_sessions SET created_at=?,last_seen=?').run(Date.now()-400*86400000,Date.now()-400*86400000);
 for(const path of ['/session','/snapshot']){
  const r=await f.raw(path,'nobody',undefined,'GET',headers);assert.equal(r.status,200);
  assert.match(r.headers.get('set-cookie'),/Max-Age=31536000/);
  assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.match(r.headers.get('set-cookie'),/SameSite=Strict/);
 }
 const pair=await f.req('/bank-notification-devices','nobody',{client_id:crypto.randomUUID(),apps:[{package_name:'test.deuna.app',bank:'Deuna',automatic:false}]},'POST',headers);
 assert.equal(pair.status,200);assert.equal(pair.body.expires_at,REMEMBERED_SESSION_EXPIRY);
 const events={events:[{id:'remember-reader-event',package_name:'test.deuna.app',posted_at:new Date().toISOString(),title:'Deuna',text:'Recibiste $25. Referencia 12345678'}]},deviceHeaders={'x-gema-bank-device':pair.body.token};
 assert.equal((await f.req('/android-bank-events','nobody',events,'POST',deviceHeaders)).status,200);
 const logout=await f.raw('/logout','nobody',{},'POST',headers);assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
 assert.equal((await f.req('/snapshot','nobody',undefined,'GET',headers)).status,401);
 assert.equal((await f.req('/android-bank-events','nobody',events,'POST',deviceHeaders)).status,401);
});

test('remember migration preserves live access without reviving expired or revoked sessions and readers',async t=>{
 const f=await fixture(t);await f.login();const now=Date.now();
 const original=f.db.prepare('SELECT * FROM finance_sessions').get();
 f.db.prepare('UPDATE finance_sessions SET remembered=1,expires_at=?').run(now+86400000);
 const insert=f.db.prepare('INSERT INTO finance_sessions(token_hash,member_id,created_at,last_seen,remembered,expires_at) VALUES (?,?,?,?,?,?)');
 for(const [key,remember,expiry] of [['expired',1,now-1],['ordinary',0,now+3600000]])insert.run(key,original.member_id,now,now,remember,expiry);
 const device=f.db.prepare('INSERT INTO finance_notification_devices(id,client_id,member_id,session_hash,token_hash,created_at,expires_at,revoked) VALUES (?,?,?,?,?,?,?,?)');
 for(const [key,hash,expiry,revoked] of [['live',original.token_hash,now+1000,0],['revoked',original.token_hash,now+1000,1],['expired',original.token_hash,now-1,0],['oldsession','expired',now+1000,0],['missing','deleted',now+1000,0]])device.run(key,key,original.member_id,hash,key,new Date(now).toISOString(),expiry,revoked);
 assert.equal(extendRememberedSessions(f.db,now),1);assert.equal(extendRememberedSessions(f.db,now),0);
 assert.equal(f.db.prepare('SELECT expires_at FROM finance_sessions WHERE token_hash=?').get(original.token_hash).expires_at,REMEMBERED_SESSION_EXPIRY);
 assert.equal(f.db.prepare("SELECT expires_at FROM finance_sessions WHERE token_hash='expired'").get().expires_at,now-1);
 assert.equal(f.db.prepare("SELECT expires_at FROM finance_sessions WHERE token_hash='ordinary'").get().expires_at,now+3600000);
 for(const row of f.db.prepare('SELECT * FROM finance_notification_devices').all())assert.equal(row.expires_at===REMEMBERED_SESSION_EXPIRY,row.id==='live');
 assert.equal((await f.req('/remember-device','owner',{remember:false})).status,200);
 const shortened=f.db.prepare('SELECT expires_at FROM finance_sessions WHERE token_hash=?').get(original.token_hash).expires_at;
 assert.ok(shortened<=Date.now()+12*3600000);assert.ok(shortened>now+11*3600000);
});

test('team password requirement begins exactly at 09:00 Ecuador and exempts the owner',t=>{
 const previous=process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT;process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT='2026-11-10T09:00:00-05:00';t.after(()=>{if(previous===undefined)delete process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT;else process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT=previous;});
 const m={role:'collector'};assert.equal(passwordChangePolicy(m,Date.parse('2026-11-10T13:59:59.999Z')).password_change_required,false);assert.equal(passwordChangePolicy(m,Date.parse('2026-11-10T14:00:00Z')).password_change_required,true);
 assert.equal(passwordChangePolicy({role:'owner'},Date.parse('2026-11-11T14:00:00Z')).password_change_required,false);
 assert.equal(passwordChangePolicy({...m,password_policy_completed:'2026-11-10T14:00:00.000Z'},Date.parse('2026-11-11T14:00:00Z')).password_change_required,false);
});

test('a due password change blocks existing sessions until a personal change and revokes other sessions',async t=>{
 const previous=process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT;t.after(()=>{if(previous===undefined)delete process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT;else process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT=previous;});
 process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT=new Date(Date.now()+60000).toISOString();const f=await fixture(t);await f.login();await f.login('reader');assert.equal((await f.req('/snapshot','reader')).status,200);
 await f.req('/remember-device','reader',{remember:true});
 const other=await f.raw('/login','reader',{username:'reader',password,remember:true}),otherCookie=other.headers.get('set-cookie').split(';')[0];
 process.env.FINANCE_TEAM_PASSWORD_CHANGE_AT=new Date(Date.now()-1000).toISOString();
 const blocked=await f.req('/snapshot','reader');assert.equal(blocked.status,403);assert.equal(blocked.body.code,'PASSWORD_CHANGE_REQUIRED');assert.equal(blocked.body.user.username,'reader');assert.equal((await f.req('/snapshot')).status,200);
 assert.equal((await f.req('/session','reader')).body.user.password_change_required,true);assert.equal((await f.req('/security','reader')).status,200);
 assert.equal((await f.req('/security/password','reader',{password,new_password:password})).status,400);
 const changed=await f.req('/security/password','reader',{password,new_password:'TeamNew8'});assert.equal(changed.status,200);assert.equal(changed.body.user.password_change_required,false);assert.equal((await f.req('/snapshot','reader')).status,200);
 assert.equal((await f.raw('/snapshot','reader',undefined,'GET',{Cookie:otherCookie})).status,401);
 assert.equal((await f.req('/login','reader',{username:'reader',password})).status,401);assert.equal((await f.req('/login','reader',{username:'reader',password:'TeamNew8'})).status,200);
});

test('German can sign in using an accented name without altering password matching',async t=>{
 const f=await fixture(t);f.db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES ('Germán','german',?,'viewer','[\"gemashow\"]','[]')").run(passwordHash(password));
 const r=await f.req('/login','german',{username:' Germán ',password});assert.equal(r.status,200);assert.equal(r.body.user.username,'german');assert.equal((await f.req('/login','german',{username:'german',password:password.toLowerCase()})).status,401);
});


test("AlfaBusiness diagnostic status is read-only and restricted to the owner",async t=>{
  const f=await fixture(t);await f.login();await f.login("reader");
  assert.equal((await f.req("/integrations/alfabusiness/status","none")).status,401);
  assert.equal((await f.req("/integrations/alfabusiness/status","reader")).status,403);
  const status=await f.req("/integrations/alfabusiness/status");
  assert.equal(status.status,200);assert.equal(status.body.financial.total_sales,0);assert.equal(status.body.coverage_verified,false);
  assert.equal(f.db.prepare("SELECT count(*) n FROM finance_sales").get().n,0);
});

test('a normal clarification conversation can exceed six replies and cancellation still works after its rate limit',async(t)=>{
  const f=await fixture(t);await f.login();
  const old=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-only-conversation-key';
  t.after(()=>{if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;});
  const actualFetch=globalThis.fetch;let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(String(url)!=='https://api.openai.com/v1/responses')return actualFetch(url,options);
    calls++;return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({action:'question',message:'¿De cuál cuenta?',data:{},items:[]})}]}]});
  });
  for(let i=0;i<18;i++)assert.equal((await f.req('/quick/conversation','owner',{messages:[{role:'user',content:'Preparar un movimiento '+i}]})).status,200);
  assert.equal((await f.req('/quick/conversation','owner',{messages:[{role:'user',content:'Otra aclaración'}]})).status,429);
  const cancel=await f.req('/quick/conversation','owner',{messages:[{role:'user',content:'Ya basta'}]});
  assert.equal(cancel.status,200);assert.equal(cancel.body.cancelled,true);assert.equal(calls,18);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,0);
});


test('Lili uploads auto-credit her account once; Sur cash deposits reduce cash without becoming another sale',async t=>{
 const f=await fixture(t);await f.login();
 for(const [username,unit] of [['lili','marjorie-norte'],['selena','marjorie-sur']]){f.db.prepare("INSERT INTO finance_members(name,username,password_hash,role,business_ids,unit_ids) VALUES (?,?,?,'collector','[\"marjorie\"]',?)").run(username,username,passwordHash(password),JSON.stringify([unit]));await f.login(username);}
 const lili=await f.account('marjorie','Liliana Pichincha'),more=await f.account('marjorie','MORE Local SUR');
 f.db.prepare("UPDATE finance_accounts SET bank='Pichincha',holder_key='lili' WHERE id=?").run(lili);f.db.prepare("UPDATE finance_accounts SET bank='Pichincha',holder_key='more-sur' WHERE id=?").run(more);
 const proof=(username,unit)=>Number(f.db.prepare("INSERT INTO finance_evidence(business_id,unit_id,name,mime,bytes,sha256,encrypted,created_by) VALUES ('marjorie',?,'fixture.png','image/png',1,?,?,?)").run(unit,crypto.randomUUID(),encryptDocument(Buffer.from('test')),username).lastInsertRowid);
 const body={unit_id:'marjorie-norte',receiving_bank:'Pichincha',amount_cents:4200,evidence_id:proof('lili','marjorie-norte'),day:f.day};
 const first=await f.req('/store-receipts','lili',body);assert.equal(first.status,201);assert.equal(first.body.confirmed,true);assert.equal((await f.req('/store-receipts','lili',body)).body.duplicate,true);
 assert.equal(f.db.prepare('SELECT SUM(amount_cents) n FROM finance_bank_transactions WHERE account_id=?').get(lili).n,4200);
 assert.equal((await f.req('/snapshot','lili')).body.accounts.length,0);
 const deposit={unit_id:'marjorie-sur',receiving_bank:'Pichincha',amount_cents:5000,evidence_id:proof('selena','marjorie-sur'),day:f.day,purpose:'cash_remittance'};
 const receipt=await f.req('/store-receipts','selena',deposit);assert.equal(receipt.status,201);assert.equal((await f.req('/store-receipts','selena',deposit)).body.duplicate,true);
 assert.equal((await f.req('/store-receipts','selena',{...deposit,purpose:'client'})).status,409);
 assert.equal((await f.req(`/store-receipts/${receipt.body.id}/confirm`,'owner',{})).status,200);
 assert.equal(f.db.prepare("SELECT SUM(amount_cents) n FROM finance_retail_entries WHERE kind='remittance'").get().n,5000);
 const report=(await f.req('/retail/report?mode=day&unit_id=marjorie-sur&day='+f.day)).body;
 assert.equal(report.stores[0].collection_control.more_cash_cents,5000);assert.equal(report.stores[0].collection_control.more_client_cents,0);assert.equal(report.stores[0].sales.net_cents,0);
});
