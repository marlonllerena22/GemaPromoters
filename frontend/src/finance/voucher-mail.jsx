import React,{useEffect,useRef,useState} from 'react';
import {Mail,RefreshCw,FileText,Download,Unplug} from 'lucide-react';
import {useFinance} from './context.jsx';
import {Button} from './components.jsx';
import {financeApi,saveBlob} from './api.js';

export function VoucherMailPanel(){
 const {user,notify}=useFinance();
 const [state,setState]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[messages,setMessages]=useState(null),[disconnect,setDisconnect]=useState(false);
 const panel=useRef(null),focused=useRef(false);
 const key='sebastians-bosque';
 const load=async()=>{const data=await financeApi('/voucher-mail');setState(data.mailboxes.find(x=>x.key===key));};
 useEffect(()=>{if(user.role!=='owner')return;let alive=true;const update=()=>financeApi('/voucher-mail').then(d=>{if(alive)setState(d.mailboxes.find(x=>x.key===key));}).catch(e=>{if(alive)setError(e.message);});update();const timer=setInterval(update,30000);return()=>{alive=false;clearInterval(timer);};},[user.role]);
 useEffect(()=>{if(state&&!focused.current&&new URLSearchParams(location.search).get('correo')===key){focused.current=true;panel.current?.scrollIntoView({block:'start'});}},[state]);
 if(user.role!=='owner')return null;
 async function run(action){setBusy(true);setError('');try{await action();}catch(e){setError(e.message);}finally{setBusy(false);}}
 const connect=()=>run(async()=>{const data=await financeApi('/integrations/gmail/start',{mailbox:key});window.location.assign(data.url);});
 const sync=()=>run(async()=>{const result=await financeApi('/voucher-mail/'+key+'/sync',{});await load();notify(`${result.imported} correos y ${result.pdfs} PDF nuevos recibidos`);if(messages!==null)setMessages((await financeApi('/voucher-mail/'+key+'/messages')).messages);});
 const show=()=>run(async()=>setMessages((await financeApi('/voucher-mail/'+key+'/messages')).messages));
 const download=id=>run(async()=>{const r=await fetch('/api/finance/voucher-mail/'+key+'/attachments/'+id,{credentials:'same-origin'});if(!r.ok)throw new Error('No se pudo descargar el comprobante');await saveBlob(await r.blob(),'voucher-sebastians.pdf');});
 return <section className="gf-gmail-panel" ref={panel} id="correo-sebastians" style={{scrollMarginTop:80}} aria-labelledby="voucher-mail-heading">
  <div className="gf-gmail-title"><Mail size={26}/><div><h3 id="voucher-mail-heading">Vouchers · Sebastián’s</h3><p style={{overflowWrap:'anywhere'}}>sebastiansbosque@gmail.com</p></div><span>{state?.last_error?'Revisar conexión':state?.connected?'Lectura conectada':'Por activar'}</span></div>
  <p>Correo exclusivo del local Bosque. Recibe vouchers, cierres y liquidaciones para contrastarlos con la facturación.</p>
  <p className="gf-payee-hint">Solo lectura. Revisión automática cada dos minutos de los mensajes relacionados; la primera revisión busca los últimos 45 días. Esta conexión recopila los documentos: no suma ventas ni depósitos a tus cuentas.</p>
  <div className="gf-inline">
   <Button icon={state?.connected&&!state?.last_error?RefreshCw:Mail} loading={busy} disabled={!state?.configured} onClick={state?.connected&&!state?.last_error?sync:connect}>{state?.connected&&!state?.last_error?'Actualizar vouchers':state?.last_error?'Reconectar Sebastián’s':'Conectar correo de Sebastián’s'}</Button>
   {state?.connected&&<Button variant="secondary" icon={FileText} disabled={busy} onClick={show}>Ver documentos · {state.pdf_count}</Button>}
  </div>
  {state?.connected&&<p className="gf-payee-hint">{state.message_count} correos · {state.pdf_count} PDF{state.has_more?' · Recopilando páginas anteriores…':''}{state.last_sync?' · Última lectura: '+new Date(state.last_sync).toLocaleString('es-EC',{timeZone:'America/Guayaquil'}):' · Primera lectura pendiente'}</p>}
  {(error||state?.last_error)&&<p className="gf-error" role="alert">{error||state.last_error}</p>}
  {messages!==null&&<div><h4>Documentos recibidos</h4><p className="gf-payee-hint">Pendientes de validar el formato y vincular con las ventas. Un voucher no confirma que el banco ya haya depositado.</p>{!messages.length&&<p>No se encontraron mensajes relacionados todavía.</p>}{messages.map(m=><article key={m.id} className="gf-panel" style={{padding:14,marginTop:10}}><strong>{m.subject||'Comprobante sin asunto'}</strong><p className="gf-payee-hint" style={{overflowWrap:'anywhere'}}>{m.from} · {new Date(m.received_at).toLocaleString('es-EC',{timeZone:'America/Guayaquil'})}</p>{m.attachments.map(a=><Button key={a.id} icon={Download} variant="secondary" disabled={busy} onClick={()=>download(a.id)}>{a.name}</Button>)}{!m.attachments.length&&<p className="gf-payee-hint">Este mensaje no tiene un PDF disponible.</p>}{m.warnings?.map((w,i)=><p className="gf-payee-hint" key={i}>{w}</p>)}</article>)}</div>}
  {state?.connected&&<details style={{marginTop:16}}><summary>Opciones de esta conexión</summary>{disconnect?<div><p>¿Detener la lectura del correo de Sebastián’s? Los documentos recibidos se conservan.</p><Button disabled={busy} onClick={()=>run(async()=>{await financeApi('/voucher-mail/'+key+'/disconnect',{});setDisconnect(false);await load();notify('Lectura de Sebastián’s desconectada');})}>Desconectar este correo</Button><Button variant="secondary" onClick={()=>setDisconnect(false)}>Cancelar</Button></div>:<Button variant="secondary" icon={Unplug} onClick={()=>setDisconnect(true)}>Desconectar Sebastián’s</Button>}</details>}
 </section>;
}
