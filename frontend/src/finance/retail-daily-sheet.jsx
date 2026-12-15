import React,{useEffect,useRef,useState} from 'react';
import {Download,Share2,RefreshCw} from 'lucide-react';
import {Modal} from './components.jsx';
import {financeApi,saveBlob,shareBlob} from './api.js';
import {useFinance} from './context.jsx';
import './retail-daily-sheet.css';

export function DailySheet({unit,day,onClose}){
 const {notify,user}=useFinance(),[model,setModel]=useState(null),[note,setNote]=useState(''),[blob,setBlob]=useState(null),[url,setUrl]=useState(''),[busy,setBusy]=useState(true),[sharing,setSharing]=useState(false),[error,setError]=useState('');
 const active=useRef(true),query=new URLSearchParams({unit_id:unit,day}).toString();
 const image=async()=>{const r=await fetch('/api/finance/retail/daily-sheet.png?'+query,{credentials:'same-origin',cache:'no-store',headers:{'X-Finance-Request':'1'}});if(!r.ok){let message='No se pudo generar la imagen';try{message=(await r.json()).message||message;}catch{}throw new Error(message);}return r.blob();};
 useEffect(()=>{active.current=true;(async()=>{try{const data=await financeApi('/retail/daily-sheet?'+query);if(!active.current)return;setModel(data);setNote(data.note);const file=await image();if(active.current)setBlob(file);}catch(e){if(active.current)setError(e.message);}finally{if(active.current)setBusy(false);}})();return()=>{active.current=false;};},[query]);
 useEffect(()=>{if(!blob){setUrl('');return;}const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next);},[blob]);
 const dirty=!!model&&note!==model.note;
 const update=async()=>{setBusy(true);setError('');setBlob(null);try{if(!model){const data=await financeApi('/retail/daily-sheet?'+query);if(!active.current)return;setModel(data);setNote(data.note);}if(dirty){const saved=await financeApi('/retail/daily-note',{unit_id:unit,day,note,version:model.note_version});if(!active.current)return;setModel(m=>({...m,note:saved.note,note_version:saved.version}));setNote(saved.note);}const file=await image();if(active.current)setBlob(file);}catch(e){if(active.current)setError(e.message);}finally{if(active.current)setBusy(false);}};
 const deliver=async kind=>{setSharing(true);setError('');try{const filename=`reporte-${unit}-${day}.png`;if(kind==='share')await shareBlob(blob,filename,`Reporte diario · ${model.name} · ${day}`);else{const saved=await saveBlob(blob,filename);if(saved)notify('Imagen guardada. Puedes adjuntarla en WhatsApp.');}}catch(e){if(e.name!=='AbortError'&&!/cancel/i.test(e.message))setError(e.message);}finally{if(active.current)setSharing(false);}};
 return <Modal title="Reporte en una imagen" subtitle={model?`${model.name} · ${day}`:'Preparando el reporte…'} onClose={onClose} className="gr-sheet-modal">
  <div className="gr-sheet-controls">
   <p>Una sola hoja con ventas, comisiones por vendedora, gastos y entregas. Sin saldo de caja.</p>
   {model&&<label className="gr-sheet-note">Observaciones del día <textarea value={note} maxLength={1200} rows={2} disabled={busy||sharing||user.role==='viewer'} onChange={e=>setNote(e.target.value)} placeholder="Ej.: cliente pendiente de retirar un producto"/><small>{note.length}/1200 · Se guardan para este local y fecha.</small></label>}
   {error&&<p role="alert" className="gr-sheet-error">{error}</p>}
   {busy&&<p role="status">Preparando la imagen completa…</p>}
   {!busy&&dirty&&<p role="status">Actualiza la imagen para incluir tus observaciones.</p>}
   <div className="gr-sheet-buttons">
    {dirty||!blob?<button className="gr-primary" disabled={busy||sharing} onClick={update}><RefreshCw size={18}/> {dirty?'Actualizar imagen':'Volver a intentar'}</button>:<>
     <button className="gr-primary" disabled={busy||sharing} onClick={()=>deliver('share')}><Share2 size={18}/> Compartir imagen</button>
     <button disabled={busy||sharing} onClick={()=>deliver('save')}><Download size={18}/> Guardar imagen</button>
    </>}
   </div>
  </div>
  {url&&<div className={'gr-sheet-preview'+(dirty?' gr-sheet-stale':'')}><img src={url} alt={`Reporte diario completo de ${model?.name||'local'} del ${day}`}/><p>Vista previa · el archivo incluye toda la hoja en una sola imagen.</p></div>}
 </Modal>;
}
