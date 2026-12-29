import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import { initFinanceDb, financeDay } from "../src/finance-db.js";
import {
  initBankNotifications,
  ingestBankNotifications,
  applyBankNotification,
  parseBankNotification,
  registerNotificationRoutes,
  reprocessBankNotifications,
} from "../src/finance-bank-notifications.js";
import { putPrivateSetting } from "../src/finance-operations.js";
import { importBank } from "../src/finance-service.js";
import { ingestBankMessages,applyMailDraft } from "../src/finance-gmail.js";
import { recordedAccountBalance } from "../src/finance-check-ledger.js";
import {linkRecordedBankEvidence} from '../src/finance-evidence-links.js';
import {isBankPromotion} from '../../shared/finance-bank-promotions.mjs';
import {archiveBankNotice,archiveBankPromotions} from '../src/finance-bank-inbox.js';
import {parseBankMail,mailDrafts} from '../src/finance-gmail.js';
import {encryptDocument,decryptDocument} from '../src/finance-ai.js';
import {receiptAccounts} from '../src/finance-receipts.js';
import {acceptsBankNotification,soleDeunaAccount} from '../../shared/finance-notification-accounts.mjs';

process.env.FINANCE_DOCUMENT_KEY = "test-only-bank-notification-key-0123456789";
test('bank wording recognizes received and sent payments with or without currency signs',()=>{
  const cases=[['Recibiste un pago de 50.00','incoming',5000],['Te pagaron 50,00 de Ana Perez','incoming',5000],['Juan Perez te pagó 12.50','incoming',1250],['Te depositaron 263.61','incoming',26361],['Has recibido una transferencia de $ 10.00','incoming',1000],['Te acreditaron 7.25','incoming',725],['Pagaste 5.00','outgoing',500],['Enviaste 5,00','outgoing',500],['Transferiste USD 8.50','outgoing',850],['Pago exitoso\nTu pago de 44.20 fue realizado exitosamente.','outgoing',4420],['Se debitó $ 12.40 de tu cuenta','outgoing',1240]];
  for(const [text,direction,cents]of cases)for(const bank of ['Pichincha','Guayaquil','Pacífico','Produbanco','Solidario','Deuna']){const p=parseBankNotification({text},{bank,account_id:1});assert.equal(p.direction,direction,text);assert.equal(p.amount_cents,cents,text);}
  for(const text of ['Pago rechazado. Tu pago de 44.20 no se pudo realizar','Pagaste $20. Operación pendiente de confirmación','Enviaste $10. Transferencia anulada'])assert.equal(parseBankNotification({text},{bank:'Pichincha'}).blocked,true);
});
test('localized notification amounts keep thousand separators and cents correct',()=>{
  const policy={bank:'Deuna',account_id:1};
  for(const [text,cents] of [['Recibiste $1.500,25',150025],['Recibiste USD 1,500.25',150025],['Recibiste $1,500',150000],['Pagaste $25,00.',2500]])assert.equal(parseBankNotification({text},policy).amount_cents,cents);
});

test('replaying a notice preserves its body and normalizes legacy whitespace quickly',()=>{
  const text='Pichincha\nRecibiste $50.00\nAna Maria Perez te pagó $50.00';
  let parsed=parseBankNotification({text},{bank:'Pichincha'});
  for(let i=0;i<100;i++){
    parsed=parseBankNotification({text:parsed.body},{bank:'Pichincha'});
    assert.equal(parsed.body,text);
    assert.equal(parsed.amount_cents,5000);
  }
  const started=performance.now();
  assert.equal(isBankPromotion('', '\n'.repeat(600)+text),false);
  assert.equal(parseBankNotification({text:'\n'.repeat(6000)+text},{bank:'Pichincha'}).body,text);
  assert.ok(performance.now()-started<1000,'legacy whitespace must not block the event loop');
  assert.equal(isBankPromotion('', '\n'.repeat(600)+'Recibiste una oferta de $50'),true);
});
const owner = {
  role: "owner",
  username: "marlon",
  business_ids: ["personal", "gemashow", "marjorie", "producalza"],
  unit_ids: [],
};
function fixture(t, { automatic = false } = {}) {
  const db = new Database(":memory:");
  db.pragma("foreign_keys=ON");
  initFinanceDb(db);
  initBankNotifications(db);
  t.after(() => db.close());
  const member = db
    .prepare(
      "INSERT INTO finance_members(name,username,password_hash,role,business_ids) VALUES ('Owner','marlon','unused','owner','[]')"
    )
    .run().lastInsertRowid;
  const account = Number(
    db
      .prepare(
        "INSERT INTO finance_accounts(name,bank,kind,opening_cents,opening_date) VALUES ('Deuna','Deuna','bank',10000,?)"
      )
      .run(financeDay()).lastInsertRowid
  );
  const device = {
    id: crypto.randomUUID(),
    created_at: new Date(Date.now() - 3600000).toISOString(),
    apps_json: JSON.stringify([
      {
        package_name: "app.test.deuna",
        bank: "Deuna",
        account_id: account,
        automatic,
      },
    ]),
  };
  db.prepare(
    "INSERT INTO finance_notification_devices(id,client_id,member_id,session_hash,token_hash,apps_json,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)"
  ).run(
    device.id,
    crypto.randomUUID(),
    member,
    "test-session",
    crypto.randomUUID(),
    device.apps_json,
    device.created_at,
    Date.now() + 3600000
  );
  const event = (overrides = {}) => ({
    id: crypto.randomUUID(),
    package_name: "app.test.deuna",
    posted_at: new Date(Date.now() - 10000).toISOString(),
    title: "Deuna",
    text: "Recibiste $25,00. Referencia: 12345678",
    ...overrides,
  });
  const balance = () =>
    recordedAccountBalance(
      db,
      db.prepare("SELECT * FROM finance_accounts WHERE id=?").get(account)
    );
  return { db, account, device, event, balance };
}

test('unresolved replay repairs old whitespace once without rewriting unchanged evidence',t=>{
  const f=fixture(t);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:null}]);
  f.db.prepare('UPDATE finance_notification_devices SET apps_json=? WHERE id=?').run(f.device.apps_json,f.device.id);
  ingestBankNotifications(f.db,f.device,[f.event({title:'Pichincha',text:'Recibiste $50.00 de Ana Maria Perez'})]);
  const row=f.db.prepare('SELECT * FROM finance_notification_events').get();
  const prior=JSON.parse(decryptDocument(row.encrypted).toString());
  prior.body='\n'.repeat(600)+prior.body;
  f.db.prepare('UPDATE finance_notification_events SET encrypted=? WHERE id=?').run(encryptDocument(Buffer.from(JSON.stringify(prior))),row.id);
  assert.equal(reprocessBankNotifications(f.db).upgraded,1);
  const repaired=f.db.prepare('SELECT * FROM finance_notification_events').get();
  assert.equal(JSON.parse(decryptDocument(repaired.encrypted).toString()).body,prior.body.trim());
  assert.equal(reprocessBankNotifications(f.db).upgraded,0);
  assert.deepEqual(f.db.prepare('SELECT encrypted FROM finance_notification_events').get().encrypted,repaired.encrypted);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,0);
  assert.equal(f.balance(),10000);
});
test("automatic confirmation keeps encrypted storage, owner-only overrides and one posting on repeat delivery", (t) => {
  const f = fixture(t),
    event = f.event();
  assert.deepEqual(ingestBankNotifications(f.db, f.device, [event]).ack, [
    event.id,
  ]);
  assert.equal(f.balance(), 12500);
  const row = f.db.prepare("SELECT * FROM finance_notification_events").get();
  assert.equal(row.state, "applied");
  assert.equal(row.encrypted.includes(Buffer.from("Recibiste")), false);
  assert.throws(
    () => applyBankNotification(f.db, { role: "viewer" }, row.id),
    (e) => e.status === 403
  );
  applyBankNotification(f.db, owner, row.id);
  assert.equal(f.balance(), 12500);
  ingestBankNotifications(f.db, f.device, [event]);
  applyBankNotification(f.db, owner, row.id);
  assert.equal(f.balance(), 12500);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    1
  );
});

test('completed Deuna expenses debit the sole wallet automatically without reference or manual device policy',t=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET kind='wallet' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',automatic:false}]);
  const e=f.event({title:'✅ ¡Listo! Pagaste $15,00',text:'Pagaste a Erick Mateo por $15,00 el 11 nov 2026'});
  ingestBankNotifications(f.db,f.device,[e]);assert.equal(f.balance(),8500);
  assert.equal(f.db.prepare('SELECT state FROM finance_notification_events').get().state,'applied');
  ingestBankNotifications(f.db,f.device,[e,{...e,id:'duplicate-key'}]);assert.equal(f.balance(),8500);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM finance_bank_transactions').get().n,1);
  assert.equal(f.db.prepare("SELECT state FROM finance_notification_events WHERE event_key='duplicate-key'").get().state,'matched');
  ingestBankNotifications(f.db,f.device,[f.event({text:'Recibiste $48. Monica te pagó $48'})]);assert.equal(f.balance(),13300);
});

test('automation excludes failed, ambiguous and pre-balance notices and includes known accounts at other banks',t=>{
  const f=fixture(t);
  for(const text of ['Pagaste $15. Operación pendiente','Pago rechazado por $15','Pagaste $15. Operación anulada','Recibiste $15 y pagaste $15','Pagaste $15. Saldo $85']){
    ingestBankNotifications(f.db,f.device,[f.event({text})]);assert.equal(f.balance(),10000,text);
  }
  f.db.prepare('UPDATE finance_accounts SET opening_at=? WHERE id=?').run(new Date().toISOString(),f.account);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Pagaste $7'})]);assert.equal(f.balance(),10000);
  f.db.prepare("UPDATE finance_accounts SET opening_at=NULL,bank='Pichincha' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:f.account,automatic:false}]);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Pagaste $9'})]);assert.equal(f.balance(),9100);
});

test('Deuna automation links an existing referenced debit and does not guess a reference-free existing expense',t=>{
  const f=fixture(t);
  importBank(f.db,owner,{source_system:'bank-email',account_id:f.account,rows:[{day:financeDay(),amount_cents:-1500,reference:'12345678',external_id:'already-paid'}]});
  ingestBankNotifications(f.db,f.device,[f.event({text:'Pagaste $15. Referencia 12345678'})]);assert.equal(f.balance(),8500);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Pagaste $15 a Otro Comercio'})]);assert.equal(f.balance(),8500);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('Deuna expenses do not infer an account when two Deuna accounts are active',t=>{
  const f=fixture(t);f.db.prepare("INSERT INTO finance_accounts(name,bank,kind,opening_cents,opening_date) VALUES ('Otra Deuna','Deuna','wallet',0,?)").run(financeDay());
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',automatic:false}]);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Pagaste $15'})]);assert.equal(f.balance(),10000);
});

test('accepted Pichincha transfer template posts immediately and its later phone notification does not debit twice',(t)=>{
  const f=fixture(t,{automatic:true});
  f.db.prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:f.account,automatic:true}]);
  putPrivateSetting(f.db,'own_account_registry',{accounts:[{account_id:f.account,bank:'Pichincha',number:'2200001234'}]});
  const pending={id:'request-pending',internalDate:String(Date.now()-15000),payload:{headers:[{name:'From',value:'avisos@pichincha.com'},{name:'Subject',value:'Notificación Banco Pichincha'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=pichincha.com'}],body:{content:'La transferencia solicitada será debitada de su cuenta y acreditada en la cuenta destino en 1 hora. Cuenta de origen: ******1234 Cuenta acreditada: ******0052 Monto: USD 25.00 Número de documento: 12345678'}}};
  ingestBankMessages(f.db,[pending]);
  assert.equal(f.balance(),7500);
  assert.equal(f.db.prepare('SELECT state FROM finance_mail_messages').get().state,'applied');
  ingestBankNotifications(f.db,f.device,[f.event({text:'Enviaste $25. Cuenta origen: ****1234. Referencia 12345678'})]);
  assert.equal(f.balance(),7500);
  assert.equal(f.db.prepare('SELECT state FROM finance_mail_messages').get().state,'applied');
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('a secondary phone notification matches an already imported bank entry even with review-only device policy',(t)=>{
  const f=fixture(t);
  importBank(f.db,owner,{source_system:'bank-email',account_id:f.account,rows:[{day:financeDay(),amount_cents:2500,reference:'12345678',external_id:'mail-first'}]});
  ingestBankNotifications(f.db,f.device,[f.event()]);
  assert.equal(f.balance(),12500);
  assert.equal(f.db.prepare('SELECT state FROM finance_notification_events').get().state,'matched');
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});
test('a later email without reference can be explicitly linked to an Android entry without changing the balance',t=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:f.account,automatic:false}]);
  putPrivateSetting(f.db,'own_account_registry',{accounts:[{account_id:f.account,bank:'Pichincha',number:'2200001234'}]});
  ingestBankNotifications(f.db,f.device,[f.event({text:'Recibiste $25. Cuenta destino ***1234'})]);
  const first=applyBankNotification(f.db,owner,f.db.prepare('SELECT id FROM finance_notification_events').get().id);
  ingestBankMessages(f.db,[{id:'late-no-ref',internalDate:String(Date.now()-5000),payload:{headers:[{name:'From',value:'alerta@pichincha.com'},{name:'Subject',value:'Transferencia recibida'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=pichincha.com'}],body:{content:'Transferencia recibida. Monto: $25. Cuenta destino: ***1234'}}}]);
  assert.equal(f.balance(),12500);assert.equal(f.db.prepare('SELECT state FROM finance_mail_messages').get().state,'draft');
  applyMailDraft(f.db,owner,'late-no-ref',{account_id:f.account,direction:'incoming',occurred_at:new Date(Date.now()-5000).toISOString(),link_bank_id:first.bank_transaction_id});
  assert.equal(f.balance(),12500);assert.equal(f.db.prepare('SELECT state FROM finance_mail_messages').get().state,'applied');
});
test("selected app only; security codes and old, oversized or future events are discarded before storage", (t) => {
  const f = fixture(t);
  const ignored = [
    f.event({ package_name: "com.whatsapp" }),
    f.event({ text: "Tu código es 123456. Pago $25" }),
    f.event({ text: "Clave temporal: 123456" }),
    f.event({ posted_at: new Date(Date.now() - 7200000).toISOString() }),
    f.event({ posted_at: new Date(Date.now() + 600000).toISOString() }),
    f.event({ text: "a".repeat(6500) }),
  ];
  assert.equal(
    ingestBankNotifications(f.db, f.device, ignored).ack.length,
    ignored.length
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_notification_events").get().n,
    0
  );
  assert.equal(f.balance(), 10000);
});
test("automatic posting requires a completed operation, clear amount and account but not a reference", (t) => {
  const f = fixture(t, { automatic: true });
  ingestBankNotifications(f.db, f.device, [
    f.event(),
    f.event({ text: "Pagaste $12. Referencia 98765432" }),
    f.event({ text: "Recibiste $30. Transacción aprobada" }),
    f.event({ text: "Transferencia pendiente $90. Referencia 55555555" }),
    f.event({ text: "Consumo de tarjeta de crédito $80. Referencia 44444444" }),
    f.event({ text: "Recibiste $25. Saldo $150. Referencia 33333333" }),
  ]);
  assert.equal(f.balance(), 14300);
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM finance_notification_events WHERE state='review'"
      )
      .get().n,
    3
  );
});
test("ambiguous account and conflicting account suffix always stay in review", (t) => {
  const f = fixture(t, { automatic: true }),
    p = { bank: "Pichincha", account_id: 1 };
  const registry = {
    accounts: [
      { bank: "Pichincha", number: "2200001234", account_id: 1 },
      { bank: "Pichincha", number: "2300001234", account_id: 2 },
    ],
  };
  assert.equal(
    parseBankNotification(
      f.event({ text: "Recibiste $25 en cuenta ***1234. Referencia 12345678" }),
      p,
      registry
    ).account_id,
    null
  );
  assert.equal(
    parseBankNotification(
      f.event({ text: "Recibiste $25 en cuenta ***9999. Referencia 12345678" }),
      p,
      registry
    ).certain,
    false
  );
  const unbound = {
    ...f.device,
    apps_json: JSON.stringify([
      { package_name: "app.test.deuna", bank: "Deuna", automatic: true },
    ]),
  };
  f.db.prepare("INSERT INTO finance_accounts(name,bank,kind,opening_cents,opening_date) VALUES ('Segunda Deuna','Deuna','bank',0,?)").run(financeDay());
  ingestBankNotifications(f.db, unbound, [f.event()]);
  assert.equal(f.balance(), 10000);
});
test("same reference from email or another Android notice links without a second credit, in either arrival order", (t) => {
  const f = fixture(t, { automatic: true });
  ingestBankNotifications(f.db, f.device, [f.event()]);
  assert.equal(f.balance(), 12500);
  importBank(f.db, owner, {
    source_system: "bank-email",
    account_id: f.account,
    rows: [
      {
        day: financeDay(),
        amount_cents: 2500,
        reference: "12345678",
        external_id: "mail-one",
      },
    ],
  });
  assert.equal(f.balance(), 12500);
  ingestBankNotifications(f.db, f.device, [f.event()]);
  assert.equal(f.balance(), 12500);
  importBank(f.db, owner, {
    source_system: "bank-email",
    account_id: f.account,
    rows: [
      {
        day: financeDay(),
        amount_cents: 1700,
        reference: "22222222",
        external_id: "mail-two",
      },
    ],
  });
  ingestBankNotifications(f.db, f.device, [
    f.event({ text: "Recibiste $17. Referencia 22222222" }),
  ]);
  assert.equal(f.balance(), 14200);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    2
  );
});
test("missing reference holds email and Android overlap for manual linking, preserving equal separate payments", (t) => {
  const f = fixture(t);
  ingestBankNotifications(f.db, f.device, [
    f.event({ text: "Recibiste $25 de Ana" }),
  ]);
  const row = f.db.prepare("SELECT id FROM finance_notification_events").get();
  const applied = applyBankNotification(f.db, owner, row.id);
  assert.equal(f.balance(), 12500);
  assert.throws(
    () =>
      importBank(f.db, owner, {
        source_system: "bank-email",
        account_id: f.account,
        rows: [
          {
            day: financeDay(),
            amount_cents: 2500,
            reference: "OTHER12345",
            external_id: "late-mail",
          },
        ],
      }),
    (e) => e.status === 409
  );
  assert.equal(f.balance(), 12500);
  ingestBankNotifications(f.db, f.device, [
    f.event({ text: "Recibiste $25 de Ana",posted_at:new Date().toISOString() }),
  ]);
  const second = f.db
    .prepare("SELECT id FROM finance_notification_events ORDER BY id DESC")
    .get();
  assert.throws(
    () => applyBankNotification(f.db, owner, second.id),
    (e) => e.status === 409
  );
  applyBankNotification(f.db, owner, second.id, {
    link_bank_id: applied.bank_transaction_id,
  });
  assert.equal(f.balance(), 12500);
});
test("a known receipt already recorded in bank ledger is related, never credited again", (t) => {
  const f = fixture(t, { automatic: true });
  importBank(f.db, owner, {
    source_system: "assistant",
    account_id: f.account,
    rows: [
      {
        day: financeDay(),
        amount_cents: -1000,
        reference: "PAY12345",
        external_id: "receipt-paid",
      },
    ],
  });
  ingestBankNotifications(f.db, f.device, [
    f.event({ text: "Pagaste $10. Referencia PAY12345" }),
  ]);
  assert.equal(f.balance(), 9000);
  assert.equal(
    f.db.prepare("SELECT state FROM finance_notification_events").get().state,
    "matched"
  );
});
test("opening checkpoint prevents a delayed Android alert from adding funds already in initial balances", (t) => {
  const f = fixture(t, { automatic: true });
  f.db
    .prepare("UPDATE finance_accounts SET opening_at=? WHERE id=?")
    .run(new Date(Date.now() - 5000).toISOString(), f.account);
  ingestBankNotifications(f.db, f.device, [f.event()]);
  assert.equal(f.balance(), 10000);
  assert.equal(
    f.db.prepare("SELECT state FROM finance_notification_events").get().state,
    "review"
  );
});
test("real email ingestion after Android with the same bank reference preserves the already recorded balance", (t) => {
  const f = fixture(t, { automatic: true });
  f.db
    .prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?")
    .run(f.account);
  const apps = [
    {
      package_name: "app.test.deuna",
      bank: "Pichincha",
      account_id: f.account,
      automatic: true,
    },
  ];
  f.device.apps_json = JSON.stringify(apps);
  putPrivateSetting(f.db, "own_account_registry", {
    accounts: [
      { account_id: f.account, bank: "Pichincha", number: "2200001234" },
    ],
  });
  ingestBankNotifications(f.db, f.device, [
    f.event({
      text: "Recibiste $25. Cuenta destino ***1234. Referencia 12345678",
    }),
  ]);
  assert.equal(f.balance(), 12500);
  const m = {
    id: "real-mail-shape",
    internalDate: String(Date.now() - 5000),
    payload: {
      headers: [
        { name: "From", value: "alerta@pichincha.com" },
        { name: "Subject", value: "Transferencia recibida" },
        {
          name: "Authentication-Results",
          value: "mx.google.com; dmarc=pass header.from=pichincha.com",
        },
      ],
      body: {
        content:
          "Transferencia recibida. Monto: $25. Cuenta destino: ***1234. Referencia: 12345678",
      },
    },
  };
  ingestBankMessages(f.db, [m]);
  assert.equal(f.balance(), 12500);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM finance_bank_transactions").get().n,
    1
  );
});

test('reader health is owner-scoped, sanitized, and cannot change financial balances',async(t)=>{
  const f=fixture(t),handlers=new Map();
  registerNotificationRoutes({get(){},post(path,fn){handlers.set(path,fn);} },f.db,{route:fn=>fn,owner:req=>{if(req.financeUser.role!=='owner')throw Object.assign(new Error('Owner only'),{status:403});},sessionToken:()=>''});
  await Promise.resolve();
  const report=handlers.get('/api/finance/bank-notification-devices/:id/health');
  const member=f.db.prepare('SELECT member_id FROM finance_notification_devices WHERE id=?').get(f.device.id).member_id;
  const req={params:{id:f.device.id},financeUser:{role:'owner',id:member},body:{reader_version:2,permission:true,enabled:true,paired:true,listener_connected:false,queued:3,last_capture:Date.now()-1000,last_upload:0,error:'upload_pending',token:'never-store-this'}};
  let result;const before=f.balance();report(req,{json:r=>result=r});assert.equal(result.ok,true);
  const stored=f.db.prepare('SELECT status_json FROM finance_notification_device_health').get().status_json;
  assert.equal(JSON.parse(stored).listener_connected,false);assert.equal(JSON.parse(stored).queued,3);
  assert.equal(stored.includes('never-store-this'),false);assert.equal(f.balance(),before);
  assert.throws(()=>report({...req,financeUser:{role:'owner',id:member+100}},{json(){}}),e=>e.status===404);
  assert.throws(()=>report({...req,financeUser:{role:'viewer',id:member}},{json(){}}),e=>e.status===403);
});

test('generic successful-payment push links to the unique bank mail without debiting again',(t)=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET bank='Pichincha',opening_cents=10000 WHERE id=?").run(f.account);
  putPrivateSetting(f.db,'debit_card_accounts',[{bank:'Pichincha',suffix:'5621',account_id:f.account}]);
  const at=new Date(Date.now()-5000),day=financeDay(at).split('-').reverse().join('/');
  const m={id:'confirmed-facebook',internalDate:String(at.getTime()),payload:{headers:[{name:'From',value:'banco@pichincha.com'},{name:'Subject',value:'Pago exitoso'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=pichincha.com'}],body:{content:`Pago exitoso. El día ${day} a la(s) ${at.toLocaleTimeString('en-GB',{timeZone:'America/Guayaquil',hour:'2-digit',minute:'2-digit'})} tu pago con tu Tarjeta de Débito fue realizado exitosamente. Monto $ 44.20 Comercio COMERCIO PRUEBA Fecha ${day} Número de tarjeta ************5621`}}};
  ingestBankMessages(f.db,[m]);assert.equal(f.balance(),5580);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:null,automatic:true}]);
  ingestBankNotifications(f.db,f.device,[f.event({posted_at:at.toISOString(),title:'Pago exitoso',text:'Tu pago de 44.20 fue realizado exitosamente.'})]);
  assert.equal(f.balance(),5580);assert.equal(f.db.prepare('SELECT state FROM finance_notification_events').get().state,'matched');
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
  linkRecordedBankEvidence(f.db);assert.equal(f.balance(),5580);
});

test('a received-money push without account digits links to matching bank mail by payer, bank, amount and time',(t)=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET bank='Pichincha' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',account_id:null,automatic:true}]);
  putPrivateSetting(f.db,'own_account_registry',{accounts:[{account_id:f.account,bank:'Pichincha',number:'2200001234'}]});
  const at=new Date(Date.now()-5000);
  ingestBankNotifications(f.db,f.device,[f.event({posted_at:at.toISOString(),title:'Recibiste 50.00!',text:'PEREZ ANDRADE LUCIA ISABEL te envió 50.00.'})]);
  assert.equal(f.balance(),10000);
  const message={id:'incoming50',internalDate:String(at.getTime()),payload:{headers:[{name:'From',value:'banco@pichincha.com'},{name:'Subject',value:'Transferencia recibida'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=pichincha.com'}],body:{content:'Te confirmamos que PEREZ ANDRADE LUCIA ISABEL ha realizado una transferencia recibida. Cuenta destino: ****1234 Monto: USD 50.00 Referencia REALIN50'}}};
  ingestBankMessages(f.db,[message]);
  assert.equal(f.balance(),15000);const row=f.db.prepare('SELECT * FROM finance_notification_events').get();assert.equal(row.state,'matched');assert.equal(row.account_id,f.account);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('advertising amounts are ignored while actual payments, cashback credits and statements remain visible',()=>{
  const promos=[['Gana $1000','Participa en el sorteo de tu banco'],['Tu crédito preaprobado','Recibiste una oferta de $5000 para tus compras'],['Cashback de $20','Aprovecha pagando con tu tarjeta'],['Recibe $10 al abrir tu cuenta','Beneficio promocional'],['Si pagaste $20','Participa por $500'],['Promoción exclusiva','Has recibido una promoción de USD 100'],['Gana $50','Realiza una transferencia exitosa y gana $50']];
  for(const [title,text]of promos){assert.equal(isBankPromotion(title,text),true,title);assert.equal(parseBankNotification({title,text},{bank:'Pichincha',account_id:1}),null);const mail={id:'promo',internalDate:String(Date.now()),payload:{headers:[{name:'From',value:'banco@pichincha.com'},{name:'Subject',value:title}],body:{content:text}}};assert.equal(parseBankMail(mail),null);}
  for(const [title,text]of [['Recibiste $20','Ana Perez te envió 20.00. Aprovecha los beneficios del banco.'],['Pagaste $14','Comercio Promociones Locales'],['Pagaste en Descuentos Locales $14','Comercio real'],['Recibiste una transferencia de Ana Perez por $20','Aprovecha los beneficios de tu banco'],['Transferencia exitosa','Monto $25. Gana puntos con tu banco'],['Has recibido $5 de cashback','Ya se acreditó en tu cuenta'],['Estado de cuenta','Total a pagar $100. Descubre tus descuentos'],['Banco','Estado de cuenta: total $100. Aprovecha tus descuentos'],['Notificación bancaria','La transferencia solicitada será debitada de su cuenta. Cuenta origen: ******6432 Documento: 12345678. Ofertas de tu banco']])assert.equal(isBankPromotion(title,text),false,title);
});

test('phone marketing is acknowledged without storage, bank postings or repeated processing',t=>{
  const f=fixture(t,{automatic:true}),e=f.event({title:'Gana $500',text:'Participa en nuestro sorteo pagando con tu tarjeta'});
  assert.deepEqual(ingestBankNotifications(f.db,f.device,[e]).ack,[e.id]);
  ingestBankNotifications(f.db,f.device,[e]);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_notification_events').get().n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,0);assert.equal(f.balance(),10000);
});

test('existing pending promotions are archived automatically without touching registered money',t=>{
  const f=fixture(t),e=f.event();f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',automatic:false}]);ingestBankNotifications(f.db,f.device,[e]);
  const payload={subject:'Gana $500',body:'Participa en el sorteo, paga con tu tarjeta'};
  f.db.prepare('UPDATE finance_notification_events SET encrypted=?').run(encryptDocument(Buffer.from(JSON.stringify(payload))));
  f.db.prepare("INSERT INTO finance_mail_messages(id,received_at,encrypted,state,created_at) VALUES ('old-promo',?,?,'draft',?)").run(new Date().toISOString(),encryptDocument(Buffer.from(JSON.stringify(payload))),new Date().toISOString());
  assert.deepEqual(archiveBankPromotions(f.db),{android:1,mail:1});
  assert.ok(f.db.prepare('SELECT archived_at FROM finance_notification_events').get().archived_at);
  assert.equal(mailDrafts(f.db).length,0);assert.equal(f.balance(),10000);
  assert.deepEqual(archiveBankPromotions(f.db),{android:0,mail:0});
});

test('owner can remove an applied phone notice without reversing its payment or letting it return',t=>{
  const f=fixture(t),e=f.event();ingestBankNotifications(f.db,f.device,[e]);const id=f.db.prepare('SELECT id FROM finance_notification_events').get().id;
  applyBankNotification(f.db,owner,id,{account_id:f.account});assert.equal(f.balance(),12500);
  assert.throws(()=>archiveBankNotice(f.db,{role:'viewer'},'android',id),e=>e.status===403);
  archiveBankNotice(f.db,owner,'android',id);ingestBankNotifications(f.db,f.device,[e]);
  const row=f.db.prepare('SELECT * FROM finance_notification_events').get();assert.equal(row.state,'applied');assert.ok(row.archived_at);assert.equal(f.balance(),12500);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('removing an applied email preserves its corroboration of the matching phone notification',t=>{
  const f=fixture(t),instant=new Date().toISOString();
  const bank=importBank(f.db,owner,{source_system:'bank-email',account_id:f.account,rows:[{day:financeDay(),occurred_at:instant,amount_cents:2500,reference:'MAIL12345',description:'Real transfer',external_id:'received-real'}]}).transaction_ids[0];
  const p={trusted:true,bank:'Deuna',amount_cents:2500,counterparty:'Ana Perez',occurred_at:instant,received_at:instant,body:'Transferencia recibida de Ana Perez'};
  f.db.prepare("INSERT INTO finance_mail_messages(id,received_at,encrypted,state,account_id,bank_transaction_id,created_at) VALUES ('hide-real',?,?,'applied',?,?,?)").run(instant,encryptDocument(Buffer.from(JSON.stringify(p))),f.account,bank,instant);
  archiveBankNotice(f.db,owner,'mail','hide-real');assert.equal(mailDrafts(f.db).length,0);
  const row=f.db.prepare("SELECT * FROM finance_mail_messages WHERE id='hide-real'").get();assert.ok(row.inbox_hidden_at);assert.equal(row.archived_at,null);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Recibiste $25 de Ana Perez.'})]);linkRecordedBankEvidence(f.db);
  assert.equal(f.db.prepare('SELECT state FROM finance_notification_events').get().state,'matched');assert.equal(f.balance(),12500);
  assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('the single Deuna digital account receives incoming notices without confusing the sender account',t=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET kind='wallet' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',account_id:null,automatic:false}]);f.db.prepare('UPDATE finance_notification_devices SET apps_json=? WHERE id=?').run(f.device.apps_json,f.device.id);
  const incoming=f.event({title:'Recibiste $48',text:'Perez Andrade Lucia Isabel te pagó $48 desde la cta. ******0822 el 11 nov 2026'}),outgoing=f.event({title:'¡Listo! Pagaste $15,00',text:'Pagaste a Carlos Perez por $15,00'});
  ingestBankNotifications(f.db,f.device,[incoming,outgoing]);
  const rows=f.db.prepare('SELECT account_id,amount_cents,state FROM finance_notification_events ORDER BY id').all();
  assert.equal(rows[0].account_id,f.account);assert.equal(rows[0].amount_cents,4800);assert.equal(rows[1].account_id,f.account);assert.equal(rows[1].amount_cents,-1500);assert.equal(rows[1].state,'applied');assert.equal(rows[0].state,'applied');assert.equal(f.balance(),13300);
  assert.ok(receiptAccounts(f.db,owner).some(a=>a.id===f.account));
  const own=soleDeunaAccount([{id:f.account,kind:'wallet',bank:'Deuna',active:1}]);assert.equal(own.id,f.account);
  assert.equal(acceptsBankNotification({kind:'wallet',bank:'Deuna'},'Deuna'),true);assert.equal(acceptsBankNotification({kind:'wallet',bank:'PayPhone'},'Deuna'),false);
  const parsed=parseBankNotification(incoming,{bank:'Deuna'},{accounts:[],single_deuna_account_id:f.account});assert.equal(parsed.counterparty,'Perez Andrade Lucia Isabel');assert.equal(parsed.suffix,'');
  applyBankNotification(f.db,owner,1,{account_id:f.account});assert.equal(f.balance(),13300);applyBankNotification(f.db,owner,1,{account_id:f.account});assert.equal(f.balance(),13300);
});

test('pending Deuna notices are remapped and confirmed once when the account becomes unambiguous',t=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET kind='wallet' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',account_id:null,automatic:false}]);f.db.prepare('UPDATE finance_notification_devices SET apps_json=? WHERE id=?').run(f.device.apps_json,f.device.id);
  const extra=f.db.prepare("INSERT INTO finance_accounts(name,bank,kind,opening_cents,opening_date) VALUES ('Other','Deuna','wallet',0,?)").run(financeDay()).lastInsertRowid;
  const e=f.event({text:'Recibiste $48 de Lucia Perez.'});ingestBankNotifications(f.db,f.device,[e]);
  const p={...parseBankNotification(e,{bank:'Deuna'}),parser_version:3,account_id:null};f.db.prepare('UPDATE finance_notification_events SET encrypted=?,account_id=NULL').run(encryptDocument(Buffer.from(JSON.stringify(p))));
  f.db.prepare('UPDATE finance_accounts SET active=0 WHERE id=?').run(extra);reprocessBankNotifications(f.db);assert.equal(f.db.prepare('SELECT account_id FROM finance_notification_events').get().account_id,f.account);assert.equal(f.balance(),14800);assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
  assert.equal(soleDeunaAccount([{id:1,kind:'wallet',bank:'Deuna'},{id:2,kind:'bank',bank:'Deuna'}]),null);
  assert.equal(parseBankNotification(e,{bank:'Pichincha'},{accounts:[],single_deuna_account_id:f.account}).account_id,null);
});

test('the reported 15-cent Deuna receipt confirms automatically and repeated delivery keeps one credit',t=>{
  const f=fixture(t);f.db.prepare("UPDATE finance_accounts SET kind='wallet' WHERE id=?").run(f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',automatic:false}]);
  const e=f.event({title:'🤑 Recibiste $0,15',text:'Yolanda Lizeth Garces Guato te pagó $0,15 desde la cta. ******4185 el 11 nov 2026'});
  const p=parseBankNotification(e,{bank:'Deuna'},{accounts:[],single_deuna_account_id:f.account});
  assert.equal(p.counterparty,'Yolanda Lizeth Garces Guato');assert.equal(p.account_id,f.account);assert.equal(p.amount_cents,15);
  ingestBankNotifications(f.db,f.device,[e,{...e,id:'repeat-delivery'}]);
  reprocessBankNotifications(f.db);reprocessBankNotifications(f.db);
  assert.equal(f.balance(),10015);assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
  assert.equal(f.db.prepare("SELECT count(*) n FROM finance_notification_events WHERE state='review'").get().n,0);
});

for(const bank of ['Pichincha','Guayaquil','Pacífico','Produbanco','Solidario'])test(`official completed ${bank} notices with a known account post automatically with review-only legacy policy`,t=>{
  const f=fixture(t);f.db.prepare('UPDATE finance_accounts SET bank=? WHERE id=?').run(bank,f.account);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank,account_id:f.account,automatic:false}]);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Recibiste $8 de Ana Perez.'}),f.event({text:'Pagaste a Luis Perez por $3.00'})]);
  assert.equal(f.balance(),10500);assert.equal(f.db.prepare("SELECT count(*) n FROM finance_notification_events WHERE state='review'").get().n,0);
});

test('equal payments with different explicit references stay separate and a conflicting payer stays in review',t=>{
  const f=fixture(t);
  for(const ref of ['BANK11111','BANK22222'])ingestBankNotifications(f.db,f.device,[f.event({text:`Recibiste $25 de Ana Perez. Referencia ${ref}`})]);
  assert.equal(f.balance(),15000);
  ingestBankNotifications(f.db,f.device,[f.event({text:'Recibiste $25 de Carlos Andrade. Referencia BANK11111'})]);
  assert.equal(f.balance(),15000);assert.equal(f.db.prepare('SELECT state FROM finance_notification_events ORDER BY id DESC').get().state,'review');
  assert.throws(()=>importBank(f.db,owner,{source_system:'bank-email',account_id:f.account,rows:[{day:financeDay(),amount_cents:2500,reference:'BANK11111',counterparty:'Carlos Andrade',external_id:'contradiction'}]}),e=>e.status===409);
  assert.equal(f.balance(),15000);
});

test('a later bank source with matching payer and amount corroborates a reference-free phone credit once',t=>{
  const f=fixture(t),e=f.event({text:'Recibiste $25 de Ana Perez.'});ingestBankNotifications(f.db,f.device,[e]);
  const bank=importBank(f.db,owner,{source_system:'bank-email',account_id:f.account,rows:[{day:financeDay(),occurred_at:e.posted_at,amount_cents:2500,reference:'BANK12345',counterparty:'Ana Perez',external_id:'mail-corroboration'}]});
  assert.equal(bank.imported,0);assert.equal(f.balance(),12500);assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,1);
});

test('replaying pending phone credits respects manual balance checkpoints',t=>{
  const f=fixture(t),e=f.event({text:'Recibiste $0.15 de Ana Perez.'});
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Pichincha',automatic:false}]);
  ingestBankNotifications(f.db,f.device,[e]);
  f.device.apps_json=JSON.stringify([{package_name:'app.test.deuna',bank:'Deuna',account_id:f.account,automatic:false}]);
  f.db.prepare('UPDATE finance_notification_devices SET apps_json=? WHERE id=?').run(f.device.apps_json,f.device.id);
  f.db.prepare("UPDATE finance_notification_events SET bank='Deuna'").run();
  f.db.prepare("INSERT INTO finance_balance_checkpoints(account_id,as_of_at,balance_cents,source_hash,created_by,created_at) VALUES (?,?,?,'checkpoint-test','marlon',datetime('now'))").run(f.account,new Date().toISOString(),10015);
  reprocessBankNotifications(f.db);assert.equal(f.balance(),10015);
  const count=f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n;
  reprocessBankNotifications(f.db);assert.equal(f.balance(),10015);assert.equal(f.db.prepare('SELECT count(*) n FROM finance_bank_transactions').get().n,count);
});
