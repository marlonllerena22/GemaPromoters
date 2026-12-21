import React,{useEffect,useRef,useState} from 'react';
import {Check,Plus,Package,ChevronRight} from 'lucide-react';
import {api} from './api.js';
const request=(path,body)=>api(`/ticketing/distribution${path}`,body===undefined?undefined:{method:'POST',body:JSON.stringify(body)});
export const parseRanges=value=>{try{return typeof value==='string'?JSON.parse(value):value||[];}catch{return [];}};
export const rangeText=value=>parseRanges(value).map(r=>`${r.from} – ${r.to}`).join(' · ');
export function TicketColor({color}) {return <i className="td-ticket-color" style={{backgroundColor:color||'#64748b'}} aria-hidden="true"/>;}

function ColorForm({row,Sheet,onClose,onSaved}) {
  const [color,setColor]=useState(row.color),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const palette=[['Amarillo','#facc15'],['Naranja','#f97316'],['Morado','#9333ea'],['Verde','#22c55e'],['Azul','#2563eb'],['Rojo','#ef4444'],['Rosa','#ec4899'],['Blanco','#ffffff'],['Negro','#171717']];
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);try{await request('/colors',{ticket_type_id:row.id,color});onSaved('Color de localidad guardado.');}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <Sheet title={`Color · ${row.name}`} busy={busy} onClose={onClose}><form onSubmit={save}><div className="td-color-palette">{palette.map(([name,hex])=><button type="button" key={hex} disabled={busy} aria-pressed={color===hex} onClick={()=>setColor(hex)}><TicketColor color={hex}/>{name}{color===hex&&<Check size={15}/>}</button>)}</div><label>Otro color<input type="color" value={color} disabled={busy} onChange={e=>setColor(e.target.value)}/></label><p className="td-help">Este color identifica las entradas físicas de esta localidad en este evento.</p>{error&&<p className="td-error" role="alert">{error}</p>}<button className="td-primary" disabled={busy}>{busy?'Guardando…':'Guardar color'}</button></form></Sheet>;
}

export function SerialRanges({value,onChange,disabled=false}) {
  const rows=value.length?value:[{from:'',to:''}];
  const total=rows.reduce((n,r)=>n+(r.from!==''&&r.to!==''&&Number(r.to)>=Number(r.from)?Number(r.to)-Number(r.from)+1:0),0);
  return <details className="td-serials"><summary>Numeración de entradas <small>Opcional</small></summary>
    <p className="td-help">Ingresa los números impresos. Puedes agregar otro tramo si no son consecutivos.</p>
    {rows.map((r,i)=><div className="td-range-row" key={i}><label>Desde el número<input inputMode="numeric" pattern="[0-9]{1,12}" maxLength={12} placeholder="0001" value={r.from} disabled={disabled} onChange={e=>onChange(rows.map((x,j)=>j===i?{...x,from:e.target.value}:x))}/></label><label>Hasta el número<input inputMode="numeric" pattern="[0-9]{1,12}" maxLength={12} placeholder="0100" value={r.to} disabled={disabled} onChange={e=>onChange(rows.map((x,j)=>j===i?{...x,to:e.target.value}:x))}/></label><button type="button" className="td-text" disabled={disabled} aria-label={`Quitar tramo ${i+1}`} onClick={()=>onChange(rows.filter((_,j)=>j!==i))}>Quitar</button></div>)}
    <div className="td-range-footer"><span>{total} entradas numeradas</span><button type="button" className="td-text" disabled={disabled||rows.length>=50} onClick={()=>onChange([...rows,{from:'',to:''}])}>＋ Otro tramo</button></div>
  </details>;
}

function PlanForm({rows,Sheet,onClose,onSaved}) {
  const [values,setValues]=useState(()=>rows.map(r=>({...r,quantity:r.planned===null?'':String(r.planned)}))),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);setError('');try{await request('/plans',{items:values.map(r=>({ticket_type_id:r.id,quantity:r.quantity,version:r.version}))});onSaved('Total previsto guardado.');}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <Sheet title="Total de entradas físicas" busy={busy} onClose={onClose}><form onSubmit={save}><p className="td-help">Define cuántas habrá por localidad para este evento. Podrás pedirlas a Ticketmas por partes.</p><fieldset disabled={busy}>{values.map((r,i)=><label key={r.id}>{r.name}<input required type="number" inputMode="numeric" min="0" max="100000" step="1" placeholder="Cantidad total prevista" value={r.quantity} onChange={e=>setValues(v=>v.map((x,j)=>i===j?{...x,quantity:e.target.value}:x))}/></label>)}</fieldset><div className="td-form-total"><span>Total del evento</span><strong>{values.reduce((n,r)=>n+Number(r.quantity||0),0)} entradas</strong></div>{error&&<p role="alert" className="td-error">{error}</p>}<button className="td-primary" disabled={busy}><Check size={18}/>{busy?'Guardando…':'Guardar total'}</button></form></Sheet>;
}

function BatchForm({rows,Sheet,today,onClose,onSaved}) {
  const [form,setForm]=useState({ticket_type_id:String(rows[0]?.id||''),quantity:'',requested_on:today(),note:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const key=useRef(crypto.randomUUID()),row=rows.find(r=>String(r.id)===form.ticket_type_id);
  function change(k,v){setForm(f=>({...f,[k]:v}));key.current=crypto.randomUUID();}
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);setError('');try{await request('/supply/batches',{...form,request_key:key.current});onSaved('Solicitud registrada en el control.');}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <Sheet title="Solicitud a Ticketmas" busy={busy} onClose={onClose}><form onSubmit={save}><fieldset disabled={busy}><label>Localidad<select value={form.ticket_type_id} onChange={e=>change('ticket_type_id',e.target.value)}>{rows.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label><p className="td-help">{row?.planned===null?'Total opcional: puedes solicitar entradas y definirlo después.':`${row?.to_request||0} entradas por solicitar de esta localidad.`}</p><label>¿Cuántas pides esta vez?<input required type="number" inputMode="numeric" min="1" max={row?.to_request??100000} step="1" value={form.quantity} onChange={e=>change('quantity',e.target.value)}/></label><label>Fecha de solicitud<input required type="date" value={form.requested_on} onChange={e=>change('requested_on',e.target.value)}/></label><label>Nota (opcional)<input maxLength={500} placeholder="Referencia o persona de contacto" value={form.note} onChange={e=>change('note',e.target.value)}/></label></fieldset><p className="td-help">Registra aquí lo que pides por tu canal habitual. No se envía un mensaje a Ticketmas.</p>{error&&<p role="alert" className="td-error">{error}</p>}<button className="td-primary" disabled={busy}>{busy?'Guardando…':'Guardar solicitud'}</button></form></Sheet>;
}

function ReceiptForm({batch,Sheet,date,onClose,onSaved}) {
  const [received,setReceived]=useState(String(batch.received)),[ranges,setRanges]=useState(()=>parseRanges(batch.serial_ranges)),[reason,setReason]=useState(''),[cancel,setCancel]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);setError('');try{await request(`/supply/batches/${batch.id}`,{version:batch.version,received,serial_ranges:ranges,reason,void:cancel});onSaved(cancel?'Solicitud anulada; se conservó el historial.':'Recepción actualizada.');}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <Sheet title={`Solicitud #${batch.id}`} busy={busy} onClose={onClose}><p className="td-eyebrow">{batch.ticket_name} · {date(batch.requested_on)}</p><div className="td-stats"><div><b>{batch.quantity}</b><span>Solicitadas</span></div><div><b>{batch.received}</b><span>Recibidas</span></div></div>{batch.note&&<p className="td-note">{batch.note}</p>}<form onSubmit={save}><fieldset disabled={busy}>{!cancel&&<><label>Total recibido de esta solicitud<input required type="number" inputMode="numeric" min="0" max={batch.quantity} step="1" value={received} onChange={e=>setReceived(e.target.value)}/></label><p className="td-help">Escribe el acumulado. Si antes recibiste 50 y ahora otras 20, pon 70.</p><SerialRanges value={ranges} onChange={setRanges} disabled={busy}/></>}<label>{cancel||Number(received)<batch.received?'Motivo de la corrección':'Nota de recepción (opcional)'}<input required={cancel||Number(received)<batch.received} minLength={cancel||Number(received)<batch.received?3:undefined} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>{error&&<p role="alert" className="td-error">{error}</p>}<button className="td-primary" disabled={busy}>{busy?'Guardando…':cancel?'Confirmar anulación':'Guardar recepción'}</button>{!batch.received&&<button type="button" className="td-text td-danger" disabled={busy} onClick={()=>setCancel(!cancel)}>{cancel?'Volver a recepción':'Anular solicitud por error'}</button>}</form></Sheet>;
}

export default function TicketDistributionSupply({event,revision,Sheet,date,today,onChanged}) {
  const [data,setData]=useState(null),[error,setError]=useState(''),[modal,setModal]=useState(null),[loading,setLoading]=useState(false),[showVoided,setShowVoided]=useState(false);
  useEffect(()=>{let active=true;setData(null);setModal(null);setError('');if(!event)return;setLoading(true);request(`/supply?event_id=${event.id}`).then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[event?.id,revision]);
  const saved=message=>{setModal(null);onChanged(message);};
  if(!event)return <div className="td-empty"><Package size={38}/><h2>Elige un evento arriba</h2><p>Define el total y controla lo que pides, recibes y repartes.</p></div>;
  if(error)return <p role="alert" className="td-error">{error}</p>;
  if(loading||!data)return <p className="td-empty">Cargando control de Ticketmas…</p>;
  const rows=data.rows,totals=rows.reduce((a,r)=>Object.fromEntries(Object.keys(a).map(k=>[k,a[k]+(r[k]||0)])),{planned:0,requested:0,received:0,delivered:0,returned:0,pending_receipt:0,to_request:0,in_hand:0});
  const allDefined=rows.every(r=>r.planned!==null),batches=data.batches.filter(b=>showVoided||!b.voided_at);
  return <section className="td-supply"><div className="td-supply-heading"><div><p className="td-eyebrow">TICKETMAS → TUS LOCALES</p><h2>Entradas por etapas</h2></div><button className="td-secondary" onClick={()=>setModal('plan')}>{allDefined?'Editar total':'Definir total'}</button></div>
    <div className="td-supply-steps">{[['01','Total previsto',allDefined?totals.planned:'—'],['02','Solicitadas',totals.requested],['03','Recibidas',totals.received],['04','Enviadas a locales',totals.delivered]].map(([n,label,value])=><div key={n}><small>{n}</small><strong>{value}</strong><span>{label}</span></div>)}</div>
    <div className="td-supply-pending"><span><b>{allDefined?totals.to_request:'—'}</b> por solicitar</span><span><b>{totals.pending_receipt}</b> por recibir</span><span><b>{totals.in_hand<0?'—':totals.in_hand}</b> en tus manos</span></div>
    <p className="td-help">{totals.returned} devueltas por locales. El total enviado incluye cada entrega, incluso si se vuelve a repartir una devolución.</p>
    {rows.some(r=>r.in_hand<0)&&<p className="td-error">Hay entregas a locales sin suficientes recepciones registradas. Revisa las solicitudes y lo recibido de Ticketmas.</p>}
    <button className="td-primary td-add" disabled={!rows.length} onClick={()=>setModal('batch')}><Plus size={20}/>Registrar solicitud a Ticketmas</button>
    <div className="td-supply-localities">{rows.map(r=><article key={r.id} style={{borderTop:`4px solid ${r.color}`}}><div className="td-locality-color-title"><strong><TicketColor color={r.color}/>{r.name}</strong><button className="td-text" aria-label={`Cambiar color de ${r.name}`} onClick={()=>setModal({colorRow:r})}>Color</button></div><span>{r.planned===null?`${r.requested} solicitadas · total sin definir`:`${r.requested} de ${r.planned} solicitadas`}</span><progress aria-label={`Solicitudes de ${r.name}`} max={r.planned||1} value={r.planned===null?0:r.requested}/><small>{r.received} recibidas · {r.delivered} enviadas · {r.pending_receipt} por recibir</small></article>)}</div>
    <h3>Solicitudes y recepciones</h3><label className="td-check"><input type="checkbox" checked={showVoided} onChange={e=>setShowVoided(e.target.checked)}/>Mostrar anuladas</label>
    {!batches.length&&<p className="td-help">Todavía no hay solicitudes registradas para este evento.</p>}
    <div className="td-supply-batches">{batches.map(b=><button className={`td-supply-batch ${b.voided_at?'td-voided':''}`} key={b.id} disabled={!!b.voided_at} onClick={()=>setModal(b)}><div><strong><TicketColor color={rows.find(r=>r.id===b.ticket_type_id)?.color}/>{b.ticket_name} · {b.quantity} entradas</strong><small>Solicitud #{b.id} · {date(b.requested_on)}</small><span>{b.voided_at?'Anulada':`${b.received} recibidas · ${b.quantity-b.received} pendientes`}</span>{rangeText(b.serial_ranges)&&<small>N.º {rangeText(b.serial_ranges)}</small>}{b.void_reason&&<small>{b.void_reason}</small>}</div><ChevronRight size={20}/></button>)}</div>
    {modal==='plan'&&<PlanForm rows={rows} Sheet={Sheet} onClose={()=>setModal(null)} onSaved={saved}/>}
    {modal==='batch'&&<BatchForm rows={rows} Sheet={Sheet} today={today} onClose={()=>setModal(null)} onSaved={saved}/>}
    {modal?.colorRow&&<ColorForm row={modal.colorRow} Sheet={Sheet} onClose={()=>setModal(null)} onSaved={saved}/>}
    {modal?.id&&<ReceiptForm batch={modal} Sheet={Sheet} date={date} onClose={()=>setModal(null)} onSaved={saved}/>}
  </section>;
}
