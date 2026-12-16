import {AttendanceShortcut} from './staff-clock.jsx';
import {IessLogo} from './iess.jsx';
import React, { useState } from "react";
import {
  ArrowRight,
  Store,
  Grid2X2,
  Sparkles,
  ReceiptText,
  SlidersHorizontal,
  Landmark,
  ArrowUpRight,
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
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
import "./home-launcher.css";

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
  const { user, data, open, navigate } = useFinance();
  const [selectedTab, setTab] = useState(null), [panel, setPanel] = useState(null);
  const requests = data.workflow?.queue || [];
  const receipts = (data.receipt_inbox || []).filter(r => pendingReceipt(r) && storeReceiptRoute(r)?.role !== "local-reviewer");
  const p = data.liquidity, extra = data.review_counts || {}, upcoming = p?.obligations || [];
  const total = requests.length + receipts.length;
  const tab = selectedTab || (requests.length ? 'payment' : 'receipt');
  const queue = (tab === 'payment' ? requests : receipts).map(r => ({kind: tab, r}));
  const connectionIssues = [
    data.mail_status?.last_error && 'Correo bancario',
    data.bank_reader_health && data.bank_reader_health.state !== 'ready' && 'Avisos del celular',
  ].filter(Boolean);
  const bankCount = (extra.bank_notifications || 0) + (extra.bank_received_unassigned || 0) + (extra.mail || 0);
  const needsFunds = p?.shortfall_cents > 0 || data.loan_overview?.loans?.some(l => l.next && l.shortfall_cents > 0) || data.funding_overview?.accounts?.some(a => a.shortfall_now_cents > 0);
  const attendanceCount = data.staff_attendance?.pending?.length || 0;
  const act = fn => { setPanel(null); fn(); };
  const shortcuts = [
    {label:'Ya pagué', icon:Upload, tone:'green', action:() => open('upload-payment')},
    {label:'Recibí dinero', icon:Camera, tone:'blue', action:() => open('quick', {mode:'receipt'})},
    {label:'Gema', icon:Sparkles, tone:'purple', action:() => open('quick'), aria:'Gema: escribir o hablar'},
    {label:'Cuentas', icon:Wallet, tone:'olive', action:() => navigate('cuentas')},
    {label:'Locales', icon:Store, tone:'clay', action:() => navigate('locales')},
    {label:'Más', icon:Grid2X2, tone:'neutral', action:() => setPanel('more'), aria:'Más accesos', count:attendanceCount},
  ];
  const tabs = <div className="gf-home-tabs" role="group" aria-label="Filtrar pendientes">
    {[["payment", "Por pagar", requests.length], ["receipt", "Por confirmar", receipts.length]].map(([value,label,count]) =>
      <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{label}<b>{count}</b></button>)}
  </div>;
  const rows = items => items.map(({kind,r}) => <button className="gf-home-task" key={kind+r.id}
    onClick={() => act(() => open(kind === 'payment' ? 'pay-request' : 'receipt-review', {id:r.id}))}>
    <span className={'gf-home-task-icon '+kind}>{r.request_kind === 'iess' ? <IessLogo/> : kind === 'payment' ? <ArrowUpRight size={20}/> : <FileCheck2 size={20}/>}</span>
    <span className="gf-home-task-person"><strong>{r.counterparty}</strong><small>{kind === 'payment' ? 'Pide: ' : 'Envía: '}{(kind === 'payment' ? r.requester_name : r.creator_name) || r.created_by || 'Usuario no identificado'}</small></span>
    <b>{money(kind === 'payment' ? r.remaining_cents : r.amount_cents)}</b><ChevronRight size={16}/>
  </button>);
  return <div className="gf-owner-home gf-home-launcher">
    <header className="gf-home-greeting">
      <div><span>{dateLabel(data.period.today, {weekday:'long', day:'numeric', month:'long'})}</span><h1>Hola, {user.name.split(' ')[0]}.</h1></div>
    </header>
    <div className="gf-home-overview">
      <section className="gf-home-hero" aria-label="Resumen de fondos">
        <div><span>Mis fondos</span><small>Sin cuenta corriente</small></div>
        <strong>{money(p?.cash_cents ?? data.summary.balance_cents)}</strong>
      </section>
      <nav className="gf-home-tiles" aria-label="Accesos rápidos">
        {shortcuts.map(({label,icon:Icon,tone,action,aria,count}) => <button key={label} onClick={action} aria-label={aria}>
          <span className={'gf-home-tile-icon '+tone}><Icon size={25} strokeWidth={1.8} aria-hidden="true"/>{count > 0 && <b aria-label={`${count} jornadas por revisar`}>{count}</b>}</span><strong>{label}</strong>
        </button>)}
      </nav>
      <button className={'gf-home-status'+(needsFunds || connectionIssues.length ? ' needs-attention' : '')} onClick={() => setPanel('followup')}>
        <span className="gf-home-status-icon"><Landmark size={21}/></span><span><strong>Bancos y vencimientos</strong><small>{needsFunds ? 'Hay pagos que necesitan fondos' : connectionIssues.length ? 'Revisar conexión bancaria' : bankCount ? `${bankCount} avisos por revisar` : upcoming.length ? `${upcoming.length} próximos pagos` : 'Ver avisos, cheques y préstamos'}</small></span><ChevronRight size={18}/>
      </button>
    </div>
    <section className="gf-home-pending" id="gf-home-pending" aria-label="Pendientes de hoy">
      <div className="gf-between"><h2>Para resolver</h2>{total > 2 ? <button className="gf-home-view-all" onClick={() => setPanel('pending')}>Ver todos ({total}) <ChevronRight size={15}/></button> : <span>{total} pendientes</span>}</div>
      {tabs}
      {queue.length ? <div className="gf-home-task-list">{rows(queue.slice(0,2))}</div> : <div className="gf-home-empty"><CheckCircle2 size={25}/><span>{total ? tab === 'payment' ? 'Sin pagos pendientes' : 'Sin depósitos pendientes' : 'Todo al día'}</span></div>}
    </section>
    {panel === 'pending' && <Modal title="Tus pendientes" onClose={() => setPanel(null)} className="gf-home-sheet">{tabs}<div className="gf-home-task-list">{rows(queue)}</div>{!queue.length && <p>No hay pendientes en esta bandeja.</p>}</Modal>}
    {panel === 'more' && <Modal title="Más accesos" onClose={() => setPanel(null)} className="gf-home-sheet">
      <div className="gf-home-more-links">
        <button onClick={() => act(() => open('expense'))}><ReceiptText/><span>Registrar gasto</span><ChevronRight size={18}/></button>
        <button onClick={() => act(() => open('quick-balance'))}><SlidersHorizontal/><span>Actualizar saldo</span><ChevronRight size={18}/></button>
        {user.request_payments && <button onClick={() => act(() => open('quick', {mode:'request'}))}><ArrowUpRight/><span>Pedir pago</span><ChevronRight size={18}/></button>}
        <AttendanceShortcut/>
        <button onClick={() => act(() => navigate('reportes'))}><FileCheck2/><span>Reportes</span><ChevronRight size={18}/></button>
        <button onClick={() => act(() => navigate('conexiones'))}><Landmark/><span>Conexiones bancarias</span><ChevronRight size={18}/></button>
      </div>
      <details className="gf-home-connections"><summary>Avisos del celular</summary><PushEnrollment/><BankNotificationsShortcut/></details>
    </Modal>}
    {panel === 'followup' && <Modal title="Bancos y vencimientos" onClose={() => setPanel(null)} className="gf-home-sheet">
      {!!connectionIssues.length && <button className="gf-sync-status" onClick={() => act(() => navigate('conexiones'))}><Bell size={18}/><span><strong>Revisar conexión bancaria</strong><small>{connectionIssues.join(' y ')} · los saldos pueden estar desactualizados</small></span><ChevronRight size={18}/></button>}
      <div className="gf-home-followup">
        {!!upcoming.length && <button className="gf-home-reminder" onClick={() => act(() => open('upcoming-payments'))}><Wallet size={21}/><span><strong>Próximos compromisos</strong><small>{upcoming.length} pagos · hasta {dateLabel(p.horizon_day)}</small></span><b>{money(p.commitments_cents)}</b><ChevronRight size={18}/></button>}
        {extra.bank_notifications > 0 && <button className="gf-home-reminder" onClick={() => act(() => navigate('conexiones'))}><Bell size={21}/><span><strong>Avisos bancarios por revisar</strong><small>{extra.bank_notifications} avisos del celular</small></span><ChevronRight size={18}/></button>}
        {extra.bank_received_unassigned > 0 && <button className="gf-home-reminder" onClick={() => act(() => navigate('conexiones'))}><Wallet size={21}/><span><strong>Ingresos por asociar</strong><small>{extra.bank_received_unassigned} ingresos sin cuenta</small></span><ChevronRight size={18}/></button>}
        {extra.mail > 0 && <button className="gf-home-reminder" onClick={() => act(() => open('mail-inbox'))}><FileCheck2 size={21}/><span><strong>Correos bancarios</strong><small>{extra.mail} por revisar</small></span><ChevronRight size={18}/></button>}
      </div>
      <LoanAlertsBar/><FundingAlertBar/>
      {p?.shortfall_cents > 0 && <p className="gf-home-funding-note">Falta cubrir {money(p.shortfall_cents)} de los compromisos registrados.</p>}
      <div className="gf-home-more-links"><button onClick={() => act(() => navigate('cheques'))}><FileCheck2/><span>Chequera</span><ChevronRight size={18}/></button><button onClick={() => act(() => navigate('prestamos'))}><Wallet/><span>Préstamos</span><ChevronRight size={18}/></button></div>
    </Modal>}
  </div>;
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
