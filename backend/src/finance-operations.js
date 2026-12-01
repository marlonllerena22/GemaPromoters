import {clockRange} from './finance-staff-clock.js';
import {autoConfirmNotificationReceipts} from './finance-bank-notifications.js';
import {bankReaderHealth} from './finance-automation-health.js';
import {retailManagement} from '../../shared/finance-retail.mjs';
import {retailEntry} from './finance-retail.js';
import {canSeeAllBalances,isWarehouse,isLili} from '../../shared/finance-access.mjs';
import { incomingNotices } from "./finance-bank-review.js";
import {receivedWithoutAccount} from './finance-bank-identity.js';
import {receiptAccounts,receiptInbox,queueReceiptNotice,confirmReceiptDeposit,resolveReceiptAccount,suggestReceivingAccount,storeReceiptDetails,reconcileRecordedReceipt} from './finance-receipts.js';
import crypto from "node:crypto";
import { audit, cents, financeDay, validDay } from "./finance-db.js";
import {
  businessAccess,
  unitAccess,
  createMovement,
  fail,
  text,
} from "./finance-service.js";
import { encryptDocument, decryptDocument } from "./finance-ai.js";
import { receivingBank, storeReceiptRoute } from "../../shared/finance-store-receipts.mjs";
import { loanOverview } from "./finance-loans.js";
import { payphoneReceiptStatus } from "./finance-payphone.js";
import {
  accountPresentation,
  liquidityView,
  isFamilyView,
} from "./finance-liquidity.js";
import { fundingOverview } from "./finance-funding.js";
export const putPrivateSetting = (db, key, value) =>
  db
    .prepare(
      "INSERT INTO finance_runtime_settings (key,encrypted) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET encrypted=excluded.encrypted",
    )
    .run(key, encryptDocument(Buffer.from(JSON.stringify(value))));
export function privateSetting(db, key) {
  const r = db
    .prepare("SELECT encrypted FROM finance_runtime_settings WHERE key=?")
    .get(key);
  return r ? JSON.parse(decryptDocument(r.encrypted).toString()) : null;
}
export const canAdjustPhysicalCash = (user) =>
  user.role === "owner" || (user.username === "german" && user.work_view);
export function custodyFunds(db, user, scope = null) {
  if (!canSeeAllBalances(user)) return [];
  const numbers = privateSetting(db, "custody_account_numbers") || {};
  return db
    .prepare("SELECT * FROM finance_custody_balances")
    .all()
    .filter((f) =>
      f.id === "efectivo"
        ? canAdjustPhysicalCash(user) && (!scope || scope.length > 1)
        : user.business_ids.includes(f.business_id) &&
          (!scope || scope.includes(f.business_id)),
    )
    .map((f) => ({
      ...f,
      kind: f.id === "efectivo" ? "cash" : "custody",
      can_adjust:
        f.id === "efectivo"
          ? canAdjustPhysicalCash(user)
          : user.role === "owner" || Boolean(user.custody_adjust),
      account_number:
        f.id === "efectivo"
          ? null
          : user.role === "owner" || isFamilyView(user)
            ? numbers[f.id] || null
            : null,
    }));
}
export function adjustCustody(db, user, id, body) {
  if (id === "efectivo" && !canAdjustPhysicalCash(user))
    fail("Solo Marlon y Germán pueden actualizar EFECTIVO", 403);
  if (user.role !== "owner" && !user.custody_adjust)
    fail("No puedes modificar estos fondos", 403);
  if (id !== "efectivo") businessAccess(user, "gemashow");
  if (
    !Number.isSafeInteger(body.balance_cents) ||
    body.balance_cents < 0 ||
    body.balance_cents > 100_000_000_000 ||
    !text(body.reason, 500) ||
    !/^[A-Za-z0-9_-]{16,100}$/.test(body.request_key || "")
  )
    fail("Completa el saldo nuevo y el motivo");
  const fingerprint = crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        id,
        body.balance_cents,
        text(body.reason, 500),
        body.version,
      ]),
    )
    .digest("hex");
  return db.transaction(() => {
    const old = db
      .prepare(
        "SELECT * FROM finance_custody_adjustments WHERE actor=? AND request_key=?",
      )
      .get(user.username, body.request_key);
    if (old) {
      if (old.fingerprint !== fingerprint)
        fail("Ese envío ya se utilizó con otros datos", 409);
      return { adjustment: old, duplicate: true };
    }
    const current = db
      .prepare("SELECT * FROM finance_custody_balances WHERE id=?")
      .get(id);
    if (!current) fail("Responsable no encontrado", 404);
    if (current.version !== body.version)
      fail(
        "Este saldo fue actualizado por otra persona. Revisa el nuevo valor antes de guardar",
        409,
      );
    const delta = body.balance_cents - (current.balance_cents || 0),
      now = new Date().toISOString();
    db.prepare(
      "UPDATE finance_custody_balances SET balance_cents=?,version=version+1,updated_at=?,updated_by=? WHERE id=?",
    ).run(body.balance_cents, now, user.username, id);
    const inserted = db
      .prepare(
        "INSERT INTO finance_custody_adjustments (custody_id,before_cents,after_cents,delta_cents,reason,actor,request_key,fingerprint,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      )
      .run(
        id,
        current.balance_cents,
        body.balance_cents,
        delta,
        text(body.reason, 500),
        user.username,
        body.request_key,
        fingerprint,
        now,
      );
    audit(
      db,
      user.username,
      "custody.adjusted",
      "custodian",
      id,
      { balance_cents: current.balance_cents, version: current.version },
      {
        balance_cents: body.balance_cents,
        delta_cents: delta,
        reason: text(body.reason, 500),
      },
      id === "efectivo" ? null : "gemashow",
    );
    return {
      adjustment: db
        .prepare("SELECT * FROM finance_custody_adjustments WHERE id=?")
        .get(inserted.lastInsertRowid),
      duplicate: false,
    };
  })();
}
export function canConfirmStore(user, m) {
  const target = storeReceiptRoute(m);
  return (
    m.business_id === "marjorie" &&
    m.kind === "income" &&
    !m.is_payment_request &&
    user.business_ids.includes("marjorie") &&
    (user.role === "owner" ||
      (target?.role === "local-reviewer" && (target.name==="Liliana"?isLili(user):user.username==="morelia")))
  );
}
export function confirmStoreReceipt(db, user, id, mode = "review",body={}) {
  return db.transaction(() => {
    const m = db.prepare("SELECT * FROM finance_movements WHERE id=?").get(id);
    if(mode==='on_upload'&&m?.created_by!==user.username)fail("Solo se autoconfirman los comprobantes que sube la titular",403);
    const active=privateSetting(db,'receipt_confirmation_credits_v1');
    const destination=m&&active?resolveReceiptAccount(db,m,body.account_id):null;
    const routed=destination?{...m,receiving_bank:destination.bank,account_holder:destination.holder_key||'owner'}:m;
    if (
      !m ||
      m.business_id !== "marjorie" ||
      m.kind !== "income" ||
      m.is_payment_request ||
      !canConfirmStore(user, routed) ||
      (mode==='on_upload'&&(!isLili(user)||m?.unit_id!=='marjorie-norte'||storeReceiptRoute(routed)?.name!=='Liliana'))
    )
      fail("No puedes confirmar esta transferencia", 403);
    const old = db
      .prepare("SELECT * FROM finance_store_confirmations WHERE movement_id=?")
      .get(id);
    if (old) return { confirmation: old, duplicate: true };
    if(active&&(mode!=='on_upload'||destination)){
      const ledger=confirmReceiptDeposit(db,{...user,role:'owner',business_ids:[m.business_id],unit_ids:[]},m.id,body);
      const confirmation={movement_id:m.id,actor:user.username,confirmed_at:new Date().toISOString(),mode:ledger.disposition==='included'?'included':mode};
      db.prepare('INSERT OR IGNORE INTO finance_store_confirmations VALUES (?,?,?,?)').run(m.id,user.username,confirmation.confirmed_at,confirmation.mode);
      return {...(user.role==='owner'?ledger:{ok:ledger.ok,disposition:ledger.disposition,duplicate:ledger.duplicate}),confirmation};
    }
    if (
      !m.evidence_id ||
      !["pending", "reported", "approved"].includes(m.status)
    )
      fail("Revisa el comprobante y el estado de la transferencia", 409);
    const now = new Date().toISOString();
    db.prepare("INSERT INTO finance_store_confirmations VALUES (?,?,?,?)").run(
      id,
      user.username,
      now,
      mode,
    );
    db.prepare(
      "UPDATE finance_movements SET status='approved',reviewed_by=?,updated_at=? WHERE id=?",
    ).run(user.username, now, id);
    audit(
      db,
      user.username,
      "store.receipt_confirmed",
      "movement",
      id,
      { status: m.status },
      { status: "approved", mode, bank_reconciled: false },
      "marjorie",
    );
    return {
      confirmation: {
        movement_id: id,
        actor: user.username,
        confirmed_at: now,
        mode,
      },
      duplicate: false,
    };
  })();
}
export function registerStoreReceipt(db,u,b){
 if(b.automatic!==undefined&&typeof b.automatic!=='boolean')fail('Revisa el modo de envío');
 if(b.purpose!==undefined&&!['client','cash_remittance'].includes(b.purpose))fail('Selecciona el tipo de comprobante');
 if(!['owner','manager','collector'].includes(u.role))fail('Acceso de consulta',403);
 businessAccess(u,'marjorie');unitAccess(db,u,b.unit_id,'marjorie');
 if(!String(b.unit_id).startsWith('marjorie-')||!b.evidence_id)fail('Selecciona el local y adjunta el comprobante');
 const e=db.prepare('SELECT * FROM finance_evidence WHERE id=?').get(b.evidence_id);
 if(!e||e.business_id!=='marjorie'||e.unit_id!==b.unit_id||(u.role==='collector'&&e.created_by!==u.username))fail('Comprobante fuera del local',403);
 let analysis={};try{analysis=JSON.parse(e.analysis||'{}')||{};}catch{}
 const detected=storeReceiptDetails(db,u,{...analysis,receiving_bank:analysis.receiving_bank||(!b.automatic?b.receiving_bank:null)},b.unit_id);
 if(b.automatic===true&&!detected.auto_ready)fail('Completa o revisa: '+detected.missing.join(', '),409);
 if(['conflict','ambiguous'].includes(detected.account_state))fail('Los datos de destino no coinciden. Sube un comprobante más claro antes de enviarlo',409);
 const bank=receivingBank(b.automatic?detected.receiving_bank:b.receiving_bank||detected.receiving_bank);
 if(!bank)fail('Falta identificar el banco que recibió la transferencia');
 if(detected.receiving_bank&&bank!==detected.receiving_bank)fail('El banco seleccionado no coincide con el comprobante',409);
 const amount=cents(b.automatic?detected.amount_cents:b.amount_cents);
 if(Number.isSafeInteger(analysis.amount_cents)&&amount!==analysis.amount_cents)fail('El monto debe coincidir exactamente con el comprobante',409);
 const day=validDay(b.automatic?detected.day:b.day||detected.day||financeDay());if(day>financeDay())fail('No puedes registrar una transferencia futura');
 const customer=text(b.automatic?detected.customer:b.customer||detected.customer,150)||'Transferencia de cliente',reference=text(b.automatic?detected.reference:b.reference||detected.reference,200);
 const category=b.purpose==='cash_remittance'?'Depósito desde caja':'Ventas de local';
 const recipient=storeReceiptRoute({unit_id:b.unit_id,receiving_bank:bank,receiving_holder:detected.receiving_holder});
 const response=(m,duplicate=false)=>({id:m.id,amount_cents:m.amount_cents,confirmed:m.status==='reconciled'||Boolean(db.prepare('SELECT 1 FROM finance_store_confirmations WHERE movement_id=?').get(m.id)),responsible:recipient?.name||null,duplicate});
 return db.transaction(()=>{
  const old=db.prepare("SELECT * FROM finance_movements WHERE evidence_id=? AND kind='income' AND status!='rejected'").get(e.id);
  if(old){if(old.created_by===u.username&&old.unit_id===b.unit_id&&old.amount_cents===amount&&old.receiving_bank===bank&&old.category===category)return response(old,true);fail('Este comprobante ya fue registrado con otros datos',409);}
  if(reference&&detected.account_id){const same=db.prepare("SELECT * FROM finance_movements WHERE account_id=? AND reference=? AND amount_cents=? AND kind='income' AND status!='rejected' AND hidden_at IS NULL AND day BETWEEN date(?,'-1 day') AND date(?,'+1 day')").all(detected.account_id,reference,amount,day,day);if(same.length){if(same.length===1&&same[0].unit_id===b.unit_id&&same[0].category===category)return response(same[0],true);fail('La operación ya está registrada. Revisa el comprobante anterior',409);}}
  const m=createMovement(db,u,{business_id:'marjorie',unit_id:b.unit_id,account_id:detected.account_id,kind:'income',amount_cents:amount,day,category,counterparty:customer,description:b.purpose==='cash_remittance'?'Depósito de efectivo del local a su responsable':'Transferencia recibida en local',payment_method:'transfer',evidence_id:e.id,reference},{receiptAccount:true});
  db.prepare("UPDATE finance_movements SET source_system='store-receipt',status='pending',receiving_bank=?,receiving_holder=? WHERE id=?").run(bank,detected.receiving_holder,m.id);
  audit(db,u.username,'store.receipt_routed','movement',m.id,null,{receiving_bank:bank,responsible:recipient?.name||null,automatic:b.automatic===true},'marjorie');
  if(b.purpose==='cash_remittance')retailEntry(db,u,{request_id:'receipt-cash-'+m.id,unit_id:b.unit_id,day:m.day,kind:'remittance',amount_cents:m.amount_cents,counterparty:recipient?.name||'Responsable de cuenta',description:'Depósito desde caja · comprobante '+m.id});
  const auto=isLili(u)&&b.unit_id==='marjorie-norte'&&recipient?.name==='Liliana';
  autoConfirmNotificationReceipts(db);
  const reconciled=db.prepare('SELECT status FROM finance_movements WHERE id=?').get(m.id).status==='reconciled';
  if(!reconciled){if(auto)confirmStoreReceipt(db,u,m.id,'on_upload');else if(!reconcileRecordedReceipt(db,m.id))queueReceiptNotice(db,m.id);}
  return response(db.prepare('SELECT * FROM finance_movements WHERE id=?').get(m.id));
 })();
}
export function storeReceipts(db, user) {
  if (!user.business_ids.includes("marjorie")) return [];
  return db
    .prepare(
      "SELECT m.*,(SELECT COALESCE(holder_key,'owner') FROM finance_accounts WHERE id=m.account_id) account_holder,c.actor confirmed_by,c.confirmed_at,c.mode confirmation_mode,u.name creator_name FROM finance_movements m LEFT JOIN finance_store_confirmations c ON c.movement_id=m.id LEFT JOIN finance_members u ON u.username=m.created_by WHERE m.business_id='marjorie' AND m.kind='income' AND m.unit_id LIKE 'marjorie-%' AND m.is_payment_request=0 AND m.hidden_at IS NULL ORDER BY m.created_at DESC,m.id DESC",
    )
    .all()
    .filter((m) => !user.unit_ids.length || user.unit_ids.includes(m.unit_id)||canConfirmStore(user,m))
    .filter(
      (m) =>
        user.role === "owner" ||
        user.role === "manager" ||
        user.work_view ||
        m.created_by === user.username ||
        canConfirmStore(user, m),
    )
    .map((m) => {
      const target = storeReceiptRoute(m);
      return {
        ...m,
        confirmation_responsible: target?.name || null,
        can_confirm: canConfirmStore(user, m),
        assigned_to_me: canConfirmStore(user, m) &&
          (!target || (target.role === "owner" ? user.role === "owner" : user.role !== "owner")),
      };
    });
}
export function attachOperations(db, user, data, options={}) {
  data.user=user;
  data.bank_reader_health=bankReaderHealth(db,user);
  if(retailManagement(user)&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='finance_staff_clock_meta'").get()){const active=db.prepare('SELECT active_from FROM finance_staff_clock_meta WHERE id=1').get().active_from;data.staff_attendance={pending:clockRange(db,active,financeDay()).filter(r=>r.needs_review).map(r=>({day:r.day,employee:r.employee,unit_id:r.unit_id}))};}
  const scope = data.businesses.map((b) => b.id);
  data.incoming_notices = incomingNotices(db, user);
  data.receipt_inbox=isWarehouse(user)?[]:receiptInbox(db,user);
  data.receipt_accounts=isWarehouse(user)?[]:receiptAccounts(db,user);
  data.receipt_confirmation_policy=user.role==='owner'?privateSetting(db,'receipt_confirmation_credits_v1'):null;
  if(user.role==='owner'){
    const notices=db.prepare("SELECT 1 FROM sqlite_master WHERE name='finance_notification_events'").get()?db.prepare("SELECT * FROM finance_notification_events WHERE state='review' AND archived_at IS NULL").all():[];
    data.bank_received_unassigned=[];
    for(const row of notices){const p=JSON.parse(decryptDocument(row.encrypted).toString());if(receivedWithoutAccount(row,p))data.bank_received_unassigned.push({id:row.id,bank:row.bank,amount_cents:p.amount_cents,received_at:row.posted_at,counterparty:p.counterparty,account_pending:true});}
    data.review_counts={mail:db.prepare("SELECT COUNT(*) n FROM finance_mail_messages WHERE state='draft' AND archived_at IS NULL").get().n,bank_notifications:notices.length-data.bank_received_unassigned.length,bank_received_unassigned:data.bank_received_unassigned.length};
  }
  data.custody_funds = custodyFunds(db, user, scope);
  const registry = privateSetting(db, "own_account_registry");
  data.store_receipts = scope.includes("marjorie")
    ? storeReceipts(db, user)
    : [];
  data.loan_overview =
    user.role === "owner" ? loanOverview(db, user) : { loans: [], alerts: [] };
  data.funding_overview = fundingOverview(db, user);
  accountPresentation(db, user, data, registry,options);
  const payphoneObservation = privateSetting(
    db,
    "payphone_balance_observation",
  );
  if (payphoneObservation)
    data.accounts = data.accounts.map((a) =>
      a.id === payphoneObservation.account_id
        ? {
            ...a,
            manual_provider: false,
            provider_auto_receipts: true,
            provider_calculation: payphoneReceiptStatus(db, a.id),
            balance_as_of: payphoneObservation.as_of_at,
            provider_fee_policy:
              "Actualización automática con cobros confirmados de ProTickets, menos la tarifa PayPhone guardada en cada venta. La parte de ProTickets pertenece al propietario. El saldo inicial no descuenta otra vez comisiones. Registra los retiros; las devoluciones y cambios de cobros quedan para revisar.",
          }
        : a,
    );
  if (data.ticketing_receipts) {
    const wallet = data.accounts.find((a) => a.provider_auto_receipts);
    data.ticketing_receipts.wallet_auto_updated = Boolean(wallet);
  }
  data.liquidity = liquidityView(db, user, data, registry);
  data.mail_status =
    user.role === "owner"
      ? {
          connected: Boolean(
            db
              .prepare("SELECT id FROM finance_mail_oauth WHERE id='gmail'")
              .get(),
          ),
          configured: Boolean(
            process.env.FINANCE_GMAIL_CLIENT_ID &&
              process.env.FINANCE_GMAIL_CLIENT_SECRET &&
              process.env.FINANCE_GMAIL_REDIRECT_URI,
          ),
          email:
            privateSetting(db, "mail_address") ||
            process.env.FINANCE_GMAIL_ADDRESS ||
            null,
          draft_count: db
            .prepare(
              "SELECT COUNT(*) n FROM finance_mail_messages WHERE state='draft' AND archived_at IS NULL",
            )
            .get().n,
          auto_posting_after:
            process.env.FINANCE_GMAIL_AUTO_APPLY_AFTER || null,
          auto_posting_enabled:
            process.env.FINANCE_GMAIL_AUTO_APPLY !== "0" &&
            (!process.env.FINANCE_GMAIL_AUTO_APPLY_AFTER ||
              Date.now() >=
                Date.parse(process.env.FINANCE_GMAIL_AUTO_APPLY_AFTER)),
          auto_posting_last_run: privateSetting(db, "mail_auto_posting_last_run"),
          cutoff: privateSetting(db, "opening_cutoff"),
          last_sync: privateSetting(db, "mail_last_sync"),
          last_error: privateSetting(db, "mail_sync_error"),
        }
      : null;
  return data;
}
export function registerOperationsRoutes(app, db, { route, owner }) {
  const normalizeNumber = (value) => {
    const number = String(value || "").replace(/[\s-]/g, "");
    if (!/^\d{6,24}$/.test(number))
      fail(
        "Escribe el número de cuenta completo, conservando los ceros iniciales",
      );
    return number;
  };
  app.post(
    "/api/finance/accounts/:id/number",
    route((req, res) => {
      owner(req);
      const a = db
        .prepare("SELECT * FROM finance_accounts WHERE id=?")
        .get(req.params.id);
      if (!a) fail("Cuenta no encontrada", 404);
      const number = normalizeNumber(req.body.number);
      if (a.last_four && !number.endsWith(a.last_four))
        fail(
          `El número debe corresponder a la cuenta terminada en ${a.last_four}`,
        );
      db.transaction(() => {
        const registry = privateSetting(db, "own_account_registry") || {
          accounts: [],
        };
        let row = registry.accounts.find((r) => r.account_id === a.id);
        if (!row) {
          row = { account_id: a.id, bank: a.bank };
          registry.accounts.push(row);
        }
        row.number = number;
        row.suffix = number.slice(-4);
        putPrivateSetting(db, "own_account_registry", registry);
        db.prepare("UPDATE finance_accounts SET last_four=? WHERE id=?").run(
          number.slice(-4),
          a.id,
        );
        audit(
          db,
          req.financeUser.username,
          "account.number_saved",
          "account",
          a.id,
          null,
          { last_four: number.slice(-4) },
        );
      })();
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/finance/custody/:id/account-number",
    route((req, res) => {
      owner(req);
      const f = db
        .prepare("SELECT id FROM finance_custody_balances WHERE id=?")
        .get(req.params.id);
      if (!f) fail("Responsable no encontrado", 404);
      if (f.id === "efectivo") fail("EFECTIVO no utiliza un número de cuenta");
      const number = normalizeNumber(req.body.number);
      db.transaction(() => {
        const all = privateSetting(db, "custody_account_numbers") || {};
        all[f.id] = number;
        putPrivateSetting(db, "custody_account_numbers", all);
        audit(
          db,
          req.financeUser.username,
          "custody.account_saved",
          "custodian",
          f.id,
          null,
          { bank: "Pichincha", last_four: number.slice(-4) },
          "gemashow",
        );
      })();
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/finance/custody",
    route((req, res) => {
      businessAccess(req.financeUser, "gemashow");
      if (req.financeUser.role === "collector")
        fail("Acceso de consulta restringido", 403);
      const funds = custodyFunds(db, req.financeUser),
        visible = new Set(funds.map((f) => f.id));
      res.json({
        funds,
        adjustments: db
          .prepare(
            "SELECT a.*,m.name actor_name FROM finance_custody_adjustments a LEFT JOIN finance_members m ON m.username=a.actor ORDER BY a.id DESC LIMIT 500",
          )
          .all()
          .filter((a) => visible.has(a.custody_id)),
      });
    }),
  );
  app.post(
    "/api/finance/custody/:id/adjust",
    route((req, res) =>
      res.json(adjustCustody(db, req.financeUser, req.params.id, req.body)),
    ),
  );
  app.get(
    "/api/finance/store-receipts",
    route((req, res) =>
      res.json({ receipts: storeReceipts(db, req.financeUser) }),
    ),
  );
  app.post("/api/finance/store-receipts",route((req,res)=>res.status(201).json(registerStoreReceipt(db,req.financeUser,req.body))));
  app.post(
    "/api/finance/store-receipts/:id/confirm",
    route((req, res) =>
      res.json(confirmStoreReceipt(db, req.financeUser, Number(req.params.id),'review',req.body)),
    ),
  );
  app.get(
    "/api/finance/store-receipts/:id/evidence",
    route((req, res) => {
      const m = storeReceipts(db, req.financeUser).find(
        (r) => r.id === Number(req.params.id),
      );
      if (!m) fail("Comprobante no disponible", 404);
      const e = db
        .prepare("SELECT * FROM finance_evidence WHERE id=?")
        .get(m.evidence_id);
      if (!e) fail("Archivo no disponible", 404);
      res
        .type(e.mime)
        .set("Content-Security-Policy", "sandbox; default-src 'none'")
        .attachment(e.name)
        .send(decryptDocument(e.encrypted));
    }),
  );
}
