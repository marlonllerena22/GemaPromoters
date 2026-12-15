import {AttendanceShortcut} from './staff-clock.jsx';
import {DeleteRequestButton} from './request-delete.jsx';
import {RetailShortcut} from './retail-forms.jsx';
import {IessLogo} from './iess.jsx';
import React, { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  Mic,
  Upload,
  Wallet,
} from "lucide-react";
import { useFinance } from "./context.jsx";
import { Button, Field, Modal } from "./components.jsx";
import { money, dateLabel } from "./api.js";
import { PushEnrollment } from "./workflows.jsx";
import { pendingReceipt } from "./receipts.jsx";
import { storeReceiptRoute } from "../../../shared/finance-store-receipts.mjs";
import { DirectPaymentUpload } from "./payment-proof.jsx";
import { BankNotificationsShortcut } from "./bank-notifications.jsx";
import { LoanAlertsBar } from "./loans.jsx";
import { FundingAlertBar } from "./funding.jsx";

export function PaymentUploadPicker({ onClose }) {
  const { data, open } = useFinance(),
    [query, setQuery] = useState(''),
    requests = data.workflow?.queue || [];
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtered = requests.filter(r => normalize(`${r.counterparty} ${r.description} ${r.requester_name || r.created_by} ${money(r.remaining_cents)} ${(r.remaining_cents / 100).toFixed(2)}`).includes(normalize(query.trim())));
  return (
    <Modal
      title="¿Qué pago realizaste?"
      subtitle="Busca la solicitud y adjunta el comprobante del pago."
      className="gf-payment-fast-modal"
      onClose={onClose}
    >
      <div className="gf-upload-choices">
        {requests.length > 3 && <Field label="Buscar por persona, monto o motivo"><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Ej. María o 150"/></Field>}
        {filtered.map((r) => (
          <article key={r.id}>
            <div>
              {r.request_kind==='iess'&&<IessLogo/>}<strong>{r.counterparty}</strong>
              <b>{money(r.remaining_cents)}</b>
              <small className="gf-request-author">Solicitado por {r.requester_name || r.created_by || 'Usuario no identificado'}</small>
              <span>{r.description}</span>
            </div>
            <DirectPaymentUpload request={r} />
          </article>
        ))}
        {!requests.length && <p>No tienes solicitudes pendientes de pago.</p>}
        {!!requests.length && !filtered.length && <p role="status">No encontramos una solicitud con esos datos.</p>}
        <Button
          variant="secondary"
          icon={Upload}
          onClick={() => open("expense")}
        >
          Registrar un gasto sin solicitud
        </Button>
      </div>
    </Modal>
  );
}
export function OwnerHome() {
  const { user, data, open, navigate } = useFinance(),
    [selectedTab, setTab] = useState(null),
    [expanded, setExpanded] = useState(false);
  const requests = data.workflow?.queue || [];
  const receipts = (data.receipt_inbox || []).filter(
    (r) => pendingReceipt(r) && storeReceiptRoute(r)?.role !== "local-reviewer"
  );
  const p = data.liquidity,
    total = requests.length + receipts.length;
  const extra = data.review_counts || {};
  const upcoming = p?.obligations || [];
  const tab = selectedTab || (requests.length ? 'payment' : 'receipt');
  const connectionIssues = [
    data.mail_status?.last_error && 'Correo bancario',
    data.bank_reader_health && data.bank_reader_health.state !== 'ready' && 'Avisos del celular',
  ].filter(Boolean);
  const queue = [
    ...requests.map((r) => ({ kind: "payment", r })),
    ...receipts.map((r) => ({ kind: "receipt", r })),
  ].filter((item) => item.kind === tab);
  return (
    <div className="gf-owner-home">
      <header className="gf-home-greeting">
        <div>
          <span>
            {dateLabel(data.period.today, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </span>
          <h1>Hola, {user.name.split(" ")[0]}.</h1>
        </div>
        <button
          aria-label="Ver todos los pendientes"
          onClick={() =>
            document
              .getElementById("gf-home-pending")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          <Bell size={23} />
          {total > 0 && <b>{total}</b>}
        </button>
      </header>
      <div className="gf-home-overview"><section className="gf-home-hero">
        <div className="gf-between">
          <span>Fondos registrados · sin corriente</span>
          <button onClick={() => navigate("cuentas")}>
            Ver cuentas <ArrowRight size={16} />
          </button>
        </div>
        <strong>{money(p?.cash_cents ?? data.summary.balance_cents)}</strong>
        {p?.shortfall_cents > 0 && (
          <button
            className="gf-home-shortfall"
            onClick={() => navigate("cheques")}
          >
            Falta cubrir {money(p.shortfall_cents)} <ChevronRight size={17} />
          </button>
        )}
      </section>
      {!!connectionIssues.length && <button className="gf-sync-status" onClick={() => navigate('conexiones')}>
        <Bell size={18}/><span><strong>Revisar conexión bancaria</strong><small>{connectionIssues.join(' y ')} · los saldos pueden estar desactualizados</small></span><ChevronRight size={18}/>
      </button>}
      <section className="gf-home-actions" aria-label="Accesos rápidos">
        <button onClick={() => open("upload-payment")}>
          <span className="gf-action-main">
            <Upload size={24} />
          </span>
          <strong>Ya pagué</strong>
          <small>Subir comprobante</small>
        </button>
        <button onClick={() => open("quick", { mode: "receipt" })}>
          <span>
            <Camera size={24} />
          </span>
          <strong>Recibí dinero</strong>
          <small>Subir depósito</small>
        </button>
        <button onClick={() => open("quick")}>
          <span>
            <Mic size={24} />
          </span>
          <strong>Hablar con Gema</strong>
          <small>Escribir o hablar</small>
        </button>
        {user.request_payments&&<button onClick={() => open("quick", { mode: "request" })}>
          <span>
            <ArrowUpRight size={24} />
          </span>
          <strong>Pedir pago</strong>
          <small>Contacto y monto</small>
        </button>}
      </section>
      </div>
      <section className="gf-home-pending" id="gf-home-pending">
        <div className="gf-between">
          <h2>Tu bandeja</h2>
          <span>{total} {total===1?'pendiente':'pendientes'}</span>
        </div>
        <div
          className="gf-home-tabs"
          role="group"
          aria-label="Filtrar pendientes"
        >
          {[
            ["payment", "Por pagar", requests.length],
            ["receipt", "Por confirmar", receipts.length],
          ].map(([value, label, count]) => (
            <button
              key={value}
              aria-pressed={tab === value}
              onClick={() => { setTab(value); setExpanded(false); }}
            >
              {label}
              <b>{count}</b>
            </button>
          ))}
        </div>
        <p className="gf-queue-context">{tab === 'payment' ? 'Solicitudes de dinero que debes transferir.' : 'Depósitos de clientes que necesitan tu revisión.'}</p>
        {!queue.length ? (
          <div className="gf-home-empty">
            <CheckCircle2 size={29} />
            <span>
              {total
                ? (tab === 'payment' ? "No tienes pagos pendientes." : "No tienes depósitos por confirmar.")
                : "Todo al día en esta bandeja."}
            </span>
          </div>
        ) : (
          queue.slice(0, expanded ? queue.length : 4).map(({ kind, r }) => (
            <article className="gf-home-pending-card" key={kind + r.id}>
              <button
                className="gf-home-pending-open"
                onClick={() =>
                  open(kind === "payment" ? "pay-request" : "receipt-review", {
                    id: r.id,
                  })
                }
              >
                <span className={`gf-home-pending-icon ${kind}`}>
                  {kind === "payment" ? (
                    <ArrowUpRight size={21} />
                  ) : (
                    <FileCheck2 size={21} />
                  )}
                </span>
                <span>
                  <small>
                    {kind === "payment"
                      ? "Transferencia solicitada"
                      : "Depósito por confirmar"}
                  </small>
                  {r.request_kind==='iess'&&<IessLogo/>}<strong>{r.counterparty}</strong>
                  <small className="gf-request-author">{kind === "payment"?"Solicitado por ":"Enviado por "}{(kind === "payment"?r.requester_name:r.creator_name) || r.created_by || 'Usuario no identificado'}</small>
                  <span>
                    {kind === "payment"
                      ? r.description
                      : null}
                  </span>
                </span>
                <b>
                  {money(
                    kind === "payment" ? r.remaining_cents : r.amount_cents
                  )}
                </b>
                <ChevronRight size={17} />
              </button>
              <footer>
                {kind === "payment" ? (
                  <><DirectPaymentUpload request={r} /><DeleteRequestButton request={r}/></>
                ) : (
                  <Button
                    icon={CheckCircle2}
                    onClick={() => open("receipt-review", { id: r.id })}
                  >
                    Revisar depósito
                  </Button>
                )}
              </footer>
            </article>
          ))
        )}
        {queue.length > 4 && <button className="gf-show-queue" onClick={() => setExpanded(!expanded)}>{expanded ? 'Mostrar menos' : `Ver los ${queue.length} pendientes`} <ChevronRight size={16}/></button>}
      </section>
      <div className="gf-home-secondary"><section className="gf-home-followup" aria-label="Seguimiento bancario y vencimientos">
        {!!upcoming.length && (
          <button
            className="gf-home-reminder"
            onClick={() => open('upcoming-payments')}
          >
            <Wallet size={21} />
            <span>
              <strong>Próximos compromisos</strong>
              <small>
                {upcoming.length} pagos · hasta {dateLabel(p.horizon_day)}
              </small>
            </span>
            <b>{money(p.commitments_cents)}</b>
            <ChevronRight size={18} />
          </button>
        )}
        {extra.bank_notifications > 0 && (
          <button
            className="gf-home-reminder"
            onClick={() => navigate("conexiones")}
          >
            <Bell size={21} />
            <span>
              <strong>Avisos bancarios por revisar</strong>
              <small>
                {extra.bank_notifications} avisos detectados en el celular
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        )}
        {extra.bank_received_unassigned>0&&<button className="gf-home-reminder" onClick={()=>navigate('conexiones')}><Wallet size={21}/><span><strong>Ingresos recibidos por asociar</strong><small>{extra.bank_received_unassigned} ingresos · esperando datos de la cuenta</small></span><ChevronRight size={18}/></button>}
        {extra.mail > 0 && (
          <button
            className="gf-home-reminder"
            onClick={() => open("mail-inbox")}
          >
            <FileCheck2 size={21} />
            <span>
              <strong>Correos bancarios por revisar</strong>
              <small>{extra.mail} avisos pendientes</small>
            </span>
            <ChevronRight size={18} />
          </button>
        )}
      </section>
      <LoanAlertsBar />
      <FundingAlertBar />
      <section className="gf-home-management" aria-label="Locales y asistencia"><h2>Gestionar locales</h2><div className="gf-overview-shortcuts"><RetailShortcut/><AttendanceShortcut/></div></section>
      <details className="gf-home-connections">
        <summary>Avisos y conexiones del celular</summary>
        <PushEnrollment />
        <BankNotificationsShortcut />
      </details>
      </div>
    </div>
  );
}

export function UpcomingPayments({onClose}) {
  const {data, open, navigate} = useFinance();
  function show(item) {
    if (item.kind === 'request') {open('pay-request', {id: Number(item.id.split(':')[1])});return;}
    onClose();
    navigate(({checks:'cheques', loan:'prestamos', card:'tarjetas', reported:'pendientes'})[item.kind] || 'pendientes');
  }
  return <Modal title="Próximos compromisos" subtitle="Cada pago te lleva a su detalle correspondiente." onClose={onClose}><div className="gf-upcoming-list">{(data.liquidity?.obligations || []).map(item => <button key={item.id} onClick={() => show(item)}><span><strong>{item.title}</strong><small>{dateLabel(item.day)}</small></span><b>{item.amount_cents === null ? 'Por indicar' : money(item.amount_cents)}</b><ChevronRight size={18}/></button>)}</div></Modal>;
}
