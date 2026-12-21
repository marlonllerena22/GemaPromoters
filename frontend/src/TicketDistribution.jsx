import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, BarChart3, Check, ChevronRight, Download, Home, LogOut, MapPin, Package, Plus, RefreshCw, Store, Ticket, X } from 'lucide-react';
import { api, setToken, setUser } from './api.js';
import './ticket-distribution.css';
import TicketDistributionSupply,{SerialRanges,rangeText,TicketColor} from './TicketDistributionSupply.jsx';

const money = cents => new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'}).format((cents || 0)/100);
const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date = value => new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'numeric',month:'short',year:'numeric', ...(value?.includes('T') ? {hour:'2-digit',minute:'2-digit'} : {})}).format(new Date(value?.includes('T') ? value : `${value}T12:00:00-05:00`));
const request = (path, options) => api(`/ticketing/distribution${path}`,options);
const post = (path, body) => request(path,{method:'POST',body:JSON.stringify(body)});

function EventPhoto({event}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[event?.image_url]);
  return event?.image_url && !failed
    ? <img className="td-event-photo" src={event.image_url} alt={`Afiche de ${event.title}`} loading="lazy" onError={()=>setFailed(true)}/>
    : <span className="td-event-photo td-event-placeholder" aria-hidden="true"><Ticket size={24}/></span>;
}

function EventPicker({events,value,onChange,allowAll=false}) {
  return <fieldset className="td-event-picker"><legend>Evento</legend>
    {allowAll && <button type="button" className="td-all-events" aria-pressed={!value} onClick={()=>onChange('')}>Todos los actuales</button>}
    <div className="td-event-options">{events.map(event=><button type="button" className="td-event-option" key={event.id} aria-pressed={String(value)===String(event.id)} onClick={()=>onChange(String(event.id))}>
      <EventPhoto event={event}/><span><strong>{event.title}</strong><small>{event.city}</small><small>{new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'numeric',month:'short',year:'numeric'}).format(new Date(event.event_date))}</small></span>
      {String(value)===String(event.id) && <Check className="td-event-check" size={17} aria-hidden="true"/>}
    </button>)}</div>
    {!events.length && <p className="td-help">No hay eventos actuales disponibles.</p>}
  </fieldset>;
}

export function TicketDistributionAccess({onAuthenticated}) {
  const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function login(e){e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{const data=await api('/ticketing/validator/login',{method:'POST',body:JSON.stringify({username,password})});
      if(data.user.role!=='ticket_distribution')throw new Error('Esta cuenta no tiene acceso a puntos de venta.');
      setToken(data.token);setUser(data.user);setPassword('');onAuthenticated(data.token,data.user);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <div className="td-app td-login"><section className="td-sales-card"><img src="/protickets/protickets-logo.png" width="170" alt="ProTickets"/><p className="td-eyebrow">PUNTOS DE VENTA</p><h1>Todo en un solo lugar.</h1><p className="td-help">Tus entregas, tus locales y las ventas de cada evento.</p><form onSubmit={login}><label>Usuario<input autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={e=>setUsername(e.target.value)} /></label><label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p className="td-error" role="alert">{error}</p>}<button className="td-primary" disabled={busy}>{busy?'Ingresando…':'Ingresar'}</button></form></section></div>;
}

function Sheet({ title, children, onClose, busy }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement, overflow = document.body.style.overflow;
    ref.current.showModal(); document.body.style.overflow='hidden';
    return () => { document.body.style.overflow=overflow; previous?.focus?.(); };
  },[]);
  return <dialog ref={ref} className="td-sheet" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header><h2>{title}</h2><button type="button" className="td-icon" aria-label="Cerrar" disabled={busy} onClick={onClose}><X/></button></header>{children}
  </dialog>;
}

function DeliveryForm({catalog,initialEvent,onClose,onSaved}) {
  const initialType=catalog.events.find(e=>String(e.id)===String(initialEvent))?.ticket_types[0];
  const initialPoints=catalog.outlets.filter(p=>p.event_ids?.includes(Number(initialEvent)));
  const [form,setForm]=useState({event_id:initialEvent || '',ticket_type_id:initialType ? String(initialType.id) : '',outlet_id:initialPoints.length===1 ? String(initialPoints[0].id) : '',outlet_name:'',outlet_city:'',outlet_address:'',quantity:'',unit_price:initialType ? String(initialType.price) : '',delivered_on:today(),note:'',serial_ranges:[]});
  const [busy,setBusy]=useState(false), [error,setError]=useState('');
  const requestKey=useRef(crypto.randomUUID());
  const event=catalog.events.find(e=>String(e.id)===String(form.event_id));
  const outlets=catalog.outlets.filter(p=>p.event_ids?.includes(Number(form.event_id)));
  const outlet=outlets.find(p=>String(p.id)===form.outlet_id);
  const change=(key,value)=>{setError('');setForm(f=>({...f,[key]:value}));requestKey.current=crypto.randomUUID();};
  const setEvent=value=>{const type=catalog.events.find(e=>String(e.id)===String(value))?.ticket_types[0];const points=catalog.outlets.filter(p=>p.event_ids?.includes(Number(value)));setForm(f=>({...f,event_id:value,ticket_type_id:type?String(type.id):'',unit_price:type?String(type.price):'',outlet_id:points.length===1?String(points[0].id):''}));requestKey.current=crypto.randomUUID();};
  async function save(e) {
    e.preventDefault();if(busy)return;if(!event){setError('Selecciona un evento disponible.');return;}setBusy(true);setError('');
    try { const result=await post('/deliveries',{...form,outlet_id:form.outlet_id==='__new'?'':form.outlet_id,request_key:requestKey.current});onSaved(result); }
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <Sheet title="Nueva entrega" onClose={onClose} busy={busy}><form onSubmit={save}>
    <fieldset disabled={busy}>
      <EventPicker events={catalog.events} value={form.event_id} onChange={setEvent}/>
      <label>Punto de venta<select required disabled={!event} value={form.outlet_id} onChange={e=>change('outlet_id',e.target.value)}><option value="">Selecciona el punto de venta</option>{outlets.map(p=><option key={p.id} value={p.id}>{p.name}{p.city ? ` · ${p.city}` : ''}</option>)}<option value="__new">＋ Agregar otro punto</option></select></label>
      {outlet && <p className="td-help td-point-address"><MapPin size={15}/>{outlet.address || 'Dirección por confirmar'} · {outlet.city}</p>}
      {form.outlet_id==='__new' && <><div className="td-fields"><label>Nuevo punto de venta<input required maxLength={100} placeholder="Ej. Hotel Emperador" value={form.outlet_name} onChange={e=>change('outlet_name',e.target.value)}/></label><label>Ciudad<input maxLength={80} placeholder="Ej. Ambato" value={form.outlet_city} onChange={e=>change('outlet_city',e.target.value)}/></label></div><label>Dirección (opcional)<input maxLength={200} value={form.outlet_address} onChange={e=>change('outlet_address',e.target.value)}/></label></>}
      {event && <fieldset className="td-locality-picker"><legend>Localidad</legend><div>{event.ticket_types.map(type=><button type="button" key={type.id} aria-pressed={String(type.id)===String(form.ticket_type_id)} onClick={()=>{setForm(f=>({...f,ticket_type_id:String(type.id),unit_price:String(type.price)}));requestKey.current=crypto.randomUUID();}}><span><TicketColor color={type.color}/>{type.name}</span><strong>{money(type.price*100)}</strong>{String(type.id)===String(form.ticket_type_id) && <Check size={16}/>}</button>)}</div>{!event.ticket_types.length&&<p className="td-help">Este evento todavía no tiene localidades configuradas.</p>}</fieldset>}
      <div className="td-fields td-quantity-price"><label>¿Cuántas dejas?<input required inputMode="numeric" type="number" min="1" max="100000" step="1" placeholder="0" value={form.quantity} onChange={e=>change('quantity',e.target.value)}/></label><label>Precio por entrada ($)<input required inputMode="decimal" type="number" min="0" max="999999" step="0.01" value={form.unit_price} onChange={e=>change('unit_price',e.target.value)}/><small>Puedes editarlo para esta entrega</small></label></div>
      <SerialRanges value={form.serial_ranges} onChange={value=>change('serial_ranges',value)} disabled={busy}/>
      <label>Fecha de entrega<input required type="date" value={form.delivered_on} onChange={e=>change('delivered_on',e.target.value)}/></label>
      <label>Nota <small>Opcional · series, persona que recibe…</small><textarea rows="2" maxLength={500} value={form.note} onChange={e=>change('note',e.target.value)}/></label>
    </fieldset>
    <div className="td-form-total"><span>Valor de las entradas entregadas</span><strong>{money(Number(form.quantity)*Number(form.unit_price)*100)}</strong></div>
    <p className="td-help">Entrega física. No descuenta entradas en línea ni registra un cobro.</p>
    {error && <p className="td-error" role="alert">{error}</p>}
    <button className="td-primary" disabled={busy} type="submit"><Check size={20}/>{busy ? 'Guardando…' : 'Guardar entrega'}</button>
  </form></Sheet>;
}

function DeliveryDetail({ id,onClose,onChanged,catalog }) {
  const [d,setD]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [action,setAction]=useState(null),[qty,setQty]=useState(''),[note,setNote]=useState('');
  const requestKey=useRef(crypto.randomUUID());
  async function load(){try{setD(await request(`/deliveries/${id}`));}catch(e){setError(e.message);}}
  useEffect(()=>{load();},[id]);
  function choose(value){setAction(value);setQty('');setNote('');setError('');requestKey.current=crypto.randomUUID();}
  async function submit(e){
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{
      if(action.kind==='void-delivery') await post(`/deliveries/${id}/void`,{reason:note});
      else if(action.kind==='void-movement') await post(`/movements/${action.id}/void`,{reason:note});
      else await post(`/deliveries/${id}/movements`,{kind:action.kind,quantity:Number(qty),note,request_key:requestKey.current});
      setAction(null);await load();onChanged();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const correction=action?.kind.startsWith('void');
  return <Sheet title={d?.outlet_name || 'Detalle de entrega'} onClose={onClose} busy={busy}>
    {error && <p className="td-error" role="alert">{error}</p>}
    {!d ? <p>Cargando…</p> : <>
      <p className="td-eyebrow">{d.event_title}</p><h3><TicketColor color={catalog.events.flatMap(e=>e.ticket_types).find(t=>t.id===d.ticket_type_id)?.color}/>{d.ticket_name} · {money(d.unit_price_cents)} c/u</h3>
      <p className="td-help">Entrega #{d.id} · {date(d.delivered_on)} · {d.created_by}</p>
      {d.note && <p className="td-note">{d.note}</p>}
      {rangeText(d.serial_ranges) && <details className="td-serials"><summary>Numeración entregada</summary><p>N.º {rangeText(d.serial_ranges)}</p></details>}
      {d.voided_at ? <p className="td-error">Entrega anulada: {d.void_reason}</p> : <>
        <div className="td-stats three"><div><b>{d.quantity}</b><span>Entregadas</span></div><div><b>{d.sold}</b><span>Vendidas</span></div><div><b>{d.remaining}</b><span>En el local</span></div></div>
        <p className="td-help">Devueltas: {d.returned} · Venta reportada: {money(d.sold*d.unit_price_cents)}</p>
        {!action && <div className="td-detail-actions"><button className="td-primary" disabled={!d.remaining} onClick={()=>choose({kind:'sale'})}><BarChart3 size={18}/>Registrar venta</button><button className="td-secondary" disabled={!d.remaining} onClick={()=>choose({kind:'return'})}><ArrowDownLeft size={18}/>Devolución</button></div>}
      </>}
      {action && <form className="td-action-form" onSubmit={submit}><h3>{correction ? 'Corregir registro' : action.kind==='sale' ? '¿Cuántas se vendieron?' : '¿Cuántas regresaron?'}</h3>
        {!correction && <label>Cantidad adicional<input autoFocus required type="number" inputMode="numeric" min="1" step="1" max={d.remaining} value={qty} disabled={busy} onChange={e=>{setQty(e.target.value);requestKey.current=crypto.randomUUID();}}/></label>}
        <label>{correction ? 'Motivo de la anulación' : 'Nota (opcional)'}<input required={correction} minLength={correction ? 3 : undefined} maxLength={500} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);requestKey.current=crypto.randomUUID();}}/></label>
        <p className="td-help">{correction ? 'Se conservará el historial de esta corrección.' : action.kind==='sale' ? `Se sumará una venta física de ${money(Number(qty)*d.unit_price_cents)}. No crea boletos QR ni confirma pagos en línea.` : 'Las entradas regresarán al control físico, sin cambiar el cupo en línea.'}</p>
        <div className="td-detail-actions"><button className="td-primary" disabled={busy}>{busy?'Guardando…':'Confirmar'}</button><button type="button" className="td-secondary" disabled={busy} onClick={()=>setAction(null)}>Cancelar</button></div>
      </form>}
      <h3 className="td-history-title">Historial</h3><ul className="td-history"><li><Ticket size={18}/><div><strong>{d.quantity} entregadas</strong><small>{date(d.created_at)} · {d.created_by}</small></div></li>
        {d.movements.map(m=><li key={m.id} className={m.voided_at?'td-voided':''}><ArrowUpRight size={18}/><div><strong>{m.quantity} {m.kind==='sale'?'vendidas':'devueltas'}{m.voided_at?' · Anulado':''}</strong><small>{date(m.created_at)} · {m.created_by}</small>{m.note && <small>{m.note}</small>}{m.void_reason && <small>Corrección: {m.void_reason}</small>}</div>{!m.voided_at && !action && <button className="td-text" onClick={()=>choose({kind:'void-movement',id:m.id})}>Corregir</button>}</li>)}
      </ul>
      {!d.voided_at && !d.sold && !d.returned && !action && <button className="td-text td-danger" onClick={()=>choose({kind:'void-delivery'})}>Anular esta entrega por error</button>}
    </>}
  </Sheet>;
}

function downloadCsv(deliveries){
  const escape=value=>{let s=String(value??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const rows=[['Entrega','Evento','Punto de venta','Ciudad','Localidad','Fecha','Valor unitario USD','Entregadas','Vendidas','Devueltas','En el local','Venta reportada USD','Estado','Numeración'],...deliveries.map(d=>[d.id,d.event_title,d.outlet_name,d.outlet_city,d.ticket_name,d.delivered_on,(d.unit_price_cents/100).toFixed(2),d.quantity,d.sold,d.returned,d.remaining,(d.sold*d.unit_price_cents/100).toFixed(2),d.voided_at?'Anulada':'Activa',rangeText(d.serial_ranges)])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(escape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=`puntos-venta-${today()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function TicketDistribution({user,onLogout,embedded=false}) {
  const [catalog,setCatalog]=useState({events:[],outlets:[]}),[data,setData]=useState(null),[error,setError]=useState('');
  const [eventId,setEventId]=useState(''),[outletId,setOutletId]=useState(''),[view,setView]=useState('home');
  const [create,setCreate]=useState(false),[detail,setDetail]=useState(null),[query,setQuery]=useState(''),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(true),[showVoided,setShowVoided]=useState(false),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  useEffect(()=>{let active=true;api('/ticketing/distribution/catalog').then(d=>{if(active){setCatalog(d);setEventId(current=>current && !d.events.some(e=>String(e.id)===String(current)) ? '' : current);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[revision]);
  useEffect(()=>{let active=true;setLoading(true);setError('');request(`/overview?event_id=${eventId || 0}&outlet_id=${outletId || 0}`).then(d=>{if(active)setData(d);}).catch(e=>{if(active){setError(e.message);setData(null);}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[eventId,outletId,revision]);
  useEffect(()=>{setPage(1);},[eventId,outletId,query,showVoided]);
  const refresh=()=>setRevision(r=>r+1);
  const deliveries=(data?.deliveries || []).filter(d=>(showVoided || !d.voided_at) && `${d.outlet_name} ${d.outlet_city} ${d.event_title} ${d.ticket_name}`.toLowerCase().includes(query.toLowerCase()));
  const totals=data?.totals, online=data?.online;
  const filteredEvent=catalog.events.find(e=>String(e.id)===String(eventId));
  const eventOutlets=catalog.outlets.filter(p=>!eventId || p.event_ids?.includes(Number(eventId)));
  function selectEvent(id){setEventId(id);setOutletId('');}
  return <div className={`td-app ${embedded?'td-embedded':''}`}>
    {!embedded && <header className="td-top"><a href="/puntos-venta" aria-label="ProTickets puntos de venta"><img src="/protickets/protickets-logo.png" alt="ProTickets"/></a><div><span>{user?.name || user?.username}</span>{onLogout && <button className="td-icon" onClick={onLogout} aria-label="Cerrar sesión"><LogOut size={20}/></button>}</div></header>}
    <main className="td-main"><div className="td-heading"><div><p className="td-eyebrow">CONTROL DE ENTRADAS FÍSICAS</p><h1>{view==='home'?'Inicio':view==='supply'?'Ticketmas':view==='sales'?'Ventas':'Entregas'}</h1></div><button className="td-icon" aria-label="Actualizar" disabled={loading} onClick={refresh}><RefreshCw size={20}/></button></div>
      <nav className="td-tabs" aria-label="Apartados"><button aria-current={view==='home'?'page':undefined} onClick={()=>setView('home')}><Home size={19}/>Inicio</button><button aria-current={view==='supply'?'page':undefined} onClick={()=>setView('supply')}><Ticket size={19}/>Ticketmas</button><button aria-current={view==='deliveries'?'page':undefined} onClick={()=>setView('deliveries')}><Store size={19}/>Entregas</button><button aria-current={view==='sales'?'page':undefined} onClick={()=>setView('sales')}><BarChart3 size={19}/>Ventas</button></nav>
      <EventPicker events={catalog.events} value={eventId} onChange={selectEvent} allowAll/>
      {(view==='deliveries'||view==='sales') && <div className="td-filters td-outlet-filter"><label>Punto de venta<select value={outletId} onChange={e=>setOutletId(e.target.value)}><option value="">Todos los puntos</option>{eventOutlets.map(p=><option key={p.id} value={p.id}>{p.name}{p.city?` · ${p.city}`:''}</option>)}</select></label></div>}
      {(view==='deliveries'||view==='sales') && filteredEvent && <details className="td-point-directory" key={eventId}><summary>Ver puntos de venta de este evento ({eventOutlets.length})</summary>{eventOutlets.map(p=><button type="button" key={p.id} onClick={()=>setOutletId(String(p.id))}><MapPin size={18}/><span><strong>{p.name} · {p.city}</strong><small>{p.address || 'Dirección por confirmar'}</small></span><ChevronRight size={18}/></button>)}{!eventOutlets.length && <p className="td-help">Puedes agregar un punto al registrar la primera entrega.</p>}</details>}
      {notice && <div className="td-notice" role="status"><Check size={19}/>{notice}<button className="td-icon" aria-label="Cerrar aviso" onClick={()=>setNotice('')}><X size={18}/></button></div>}
      {error && <div className="td-error" role="alert">{error} <button className="td-text" onClick={refresh}>Reintentar</button></div>}
      {loading ? <p className="td-empty" role="status">Actualizando registros…</p> : data && <>
        {view==='home' ? <section className="td-home"><h2>¿Qué quieres hacer?</h2><p className="td-help">{filteredEvent ? filteredEvent.title : 'Puedes elegir un evento por su foto o hacerlo en el siguiente paso.'}</p><div className="td-home-actions"><button onClick={()=>setView('supply')}><span className="td-home-icon"><Package size={27}/></span><span><strong>Pedir o recibir de Ticketmas</strong><small>Registra solicitudes, recepciones y numeración. El total previsto es opcional.</small></span><ChevronRight size={22}/></button><button onClick={()=>{setView('deliveries');setCreate(true);}} disabled={!catalog.events.length}><span className="td-home-icon"><Store size={27}/></span><span><strong>Entregar a un local</strong><small>Elige el punto de venta, la localidad y cuántas entradas dejas.</small></span><ChevronRight size={22}/></button><button onClick={()=>setView('sales')}><span className="td-home-icon"><BarChart3 size={27}/></span><span><strong>Ver ventas</strong><small>Consulta ventas físicas y en línea de cada evento.</small></span><ChevronRight size={22}/></button></div><button className="td-secondary td-home-history" onClick={()=>setView('deliveries')}>Ver entregas anteriores<ChevronRight size={18}/></button></section> : view==='supply' ? <TicketDistributionSupply event={filteredEvent} revision={revision} Sheet={Sheet} date={date} today={today} onChanged={message=>{setNotice(message);refresh();}}/> : view==='deliveries' ? <>
          <div className="td-stats three"><div><b>{totals.delivered}</b><span>Entregadas</span></div><div><b>{totals.sold}</b><span>Vendidas</span></div><div className="td-highlight"><b>{totals.remaining}</b><span>En los locales</span></div></div>
          <button className="td-primary td-add" disabled={!catalog.events.length} onClick={()=>setCreate(true)}><Plus/>Registrar entrega</button>
          <div className="td-list-tools"><input aria-label="Buscar entrega" placeholder="Buscar local o localidad…" value={query} onChange={e=>setQuery(e.target.value)}/><button className="td-icon" title="Descargar Excel (CSV)" aria-label="Descargar registros CSV" disabled={!deliveries.length} onClick={()=>downloadCsv(deliveries)}><Download size={20}/></button></div>
          <label className="td-check"><input type="checkbox" checked={showVoided} onChange={e=>setShowVoided(e.target.checked)}/>Mostrar anuladas</label>
          {!deliveries.length && <div className="td-empty"><Store size={36}/><h2>{query || outletId || eventId ? 'Sin entregas con estos filtros' : 'Tu cuaderno, ahora aquí'}</h2><p>Registra un local y las entradas que le dejas. Todo quedará ordenado por evento.</p></div>}
          <div className="td-deliveries">{deliveries.slice((page-1)*12,page*12).map(d=><button className={`td-delivery ${d.voided_at?'td-voided':''}`} key={d.id} onClick={()=>setDetail(d.id)}><div className="td-delivery-top"><span><MapPin size={16}/>{d.outlet_city || 'Punto de venta'}</span><small>{date(d.delivered_on)}</small></div><h2>{d.outlet_name}<ChevronRight size={20}/></h2><p>{d.event_title}</p><div className="td-delivery-bottom"><strong><TicketColor color={catalog.events.flatMap(e=>e.ticket_types).find(t=>t.id===d.ticket_type_id)?.color}/>{d.ticket_name} <small>· {money(d.unit_price_cents)} c/u</small></strong><span>{d.voided_at?'Anulada':`${d.remaining} en el local`}</span></div><div className="td-progress" aria-hidden="true"><i style={{width:`${d.quantity?100*d.sold/d.quantity:0}%`}}/></div><small>{d.sold} vendidas · {d.quantity} entregadas · {d.returned} devueltas</small></button>)}</div>
          {deliveries.length>12 && <div className="td-pagination"><button className="td-secondary" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>{page} / {Math.ceil(deliveries.length/12)}</span><button className="td-secondary" disabled={page*12>=deliveries.length} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>}
        </> : <>
          <section className="td-sales-card"><p className="td-eyebrow">PUNTOS DE VENTA · REGISTRO MANUAL</p><h2>{money(totals.sales_cents)}</h2><p>Venta física reportada · {totals.sold} entradas</p><div className="td-stats three"><div><b>{totals.remaining}</b><span>En locales</span></div><div><b>{totals.returned}</b><span>Devueltas</span></div><div><b>{totals.delivered}</b><span>Entregadas</span></div></div><p className="td-help">Registrar una venta no confirma que el local haya entregado el dinero.</p></section>
          <section className="td-sales-card td-online"><p className="td-eyebrow">TICKETERA · PEDIDOS PAGADOS</p><h2>{money(online.sales_cents)}</h2><p>Valor de entradas, sin cargos de servicio</p><div className="td-stats"><div><b>{online.tickets}</b><span>Boletos emitidos</span></div><div><b>{online.orders}</b><span>Pedidos pagados</span></div></div><p className="td-help">{filteredEvent?.title || 'Todos los eventos actuales'}. La venta en línea no se filtra por punto físico.</p></section>
          <section className="td-sales-card"><h3>En línea por localidad</h3>{data.online_localities.length ? data.online_localities.map((r,i)=><div className="td-locality" key={i}><div><strong>{r.ticket_name}</strong>{!eventId && <small>{r.event_title}</small>}<small>{r.quantity} unidades compradas</small></div><b>{money(r.sales_cents)}</b></div>) : <p className="td-help">Todavía no hay pedidos pagados.</p>}<p className="td-help">Una promoción puede emitir más de un boleto por unidad comprada. Las entregas físicas y las ventas en línea se muestran por separado.</p></section>
        </>}
        <p className="td-updated">Actualizado {date(data.generated_at)} · Hora Ecuador</p>
      </>}
    </main>
    {create && <DeliveryForm catalog={catalog} initialEvent={eventId} onClose={()=>setCreate(false)} onSaved={d=>{setCreate(false);setNotice(`Entrega #${d.id} guardada: ${d.quantity} entradas en ${d.outlet_name}.`);refresh();}}/>}
    {detail && <DeliveryDetail catalog={catalog} id={detail} onClose={()=>setDetail(null)} onChanged={refresh}/>}
  </div>;
}
