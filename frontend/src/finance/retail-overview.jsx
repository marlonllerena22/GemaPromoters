import React,{useState} from 'react';
import {ArrowUpRight,ChevronRight,Download,Info,Activity} from 'lucide-react';
import {money} from './api.js';
import './retail-overview.css';

const names={'marjorie-norte':'Norte','marjorie-sur':'Sur','marjorie-valle':'Valle','marjorie-bosque':'Bosque'};
const logo=id=>id==='marjorie-bosque'?'/content-studio/brands/sebastians-transparent.png':'/marjorie-botas-logo-transparent.png';
const sum=(xs,get)=>xs.reduce((n,x)=>n+get(x),0);
const amount=n=>n===null||n===undefined?'—':money(n);
const shortDate=d=>d?new Intl.DateTimeFormat('es-EC',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')):'Sin envíos';

export function RetailOverview({data,mode,onSelect,onPdf,busy}){
 const [view,setView]=useState('sales'),[showExpenses,setShowExpenses]=useState(false),[showDays,setShowDays]=useState(false);
 const stores=data.stores,missing=stores.filter(s=>!s.invoicing?.received_sales),hasPartial=missing.length>0||stores.some(s=>s.invoicing?.missing_details||s.invoicing?.payment_mismatches);
 const metrics=s=>{
  const ready=s.sales.count>0||s.invoicing?.received_sales>0;
  const sales=s.sales.net_cents,expenses=s.management?.operating_cents||0;
  const net=mode==='month'?s.management?.net_provisional_cents:(s.notebook.totals.after_fees_cents===null?null:s.notebook.totals.after_fees_cents-expenses);
  if(!ready)return [null,null,null];
  if(view==='payments')return [s.sales.breakdown.cash,s.sales.breakdown.transfer,s.sales.breakdown.card+s.sales.breakdown.payphone+s.sales.breakdown.other];
  if(view==='result')return [expenses,s.notebook.totals.calculated_commission_cents===null?null:(mode==='month'?s.management.commission_cents:s.notebook.totals.calculated_commission_cents)+s.notebook.totals.card_fee_cents,net];
  return [sales,s.notebook.totals.quantity,mode==='week'&&showExpenses?sales-s.notebook.expenses_cents:net];
 };
 const columns=view==='payments'?['Efectivo','Transfer.','Tarj. / otros']:view==='result'?['Gastos','Com. + banco','Neto estimado']:['Ventas','Pares',mode==='week'&&showExpenses?'Venta − gastos':'Neto estimado'];
 const max=Math.max(...stores.map(s=>s.sales.net_cents),1),total=data.total.sales_cents;
 const days=stores[0]?.notebook.days||[];
 return <section className="gr-overview" aria-label="Comparación de locales">
  <div className="gr-overview-hero">
   <div><span>{mode==='day'?'VENTAS DEL DÍA':mode==='week'?'VENTAS DE LA SEMANA':'VENTAS DEL MES'}</span><strong>{money(total)}</strong><small>{shortDate(data.period.from)}{data.period.to!==data.period.from?' — '+shortDate(data.period.to):''} · {sum(stores,s=>s.sales.count)} ventas registradas</small></div>
   <div className="gr-overview-pairs"><b>{sum(stores,s=>s.sales.pairs)}</b><span>Pares{stores.some(s=>s.invoicing?.missing_details)?' conocidos':''}</span>{hasPartial&&<small>Datos parciales</small>}</div>
  </div>
  <div className="gr-compare-switch" role="group" aria-label="Datos de la comparación">
   {[['sales','Ventas'],['result','Resultado'],['payments','Formas de pago']].map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>setView(id)}>{label}</button>)}
  </div>
  {mode==='week'&&view==='sales'&&<label className="gr-compare-check"><input type="checkbox" checked={showExpenses} onChange={e=>setShowExpenses(e.target.checked)}/> Comparar venta menos gastos</label>}
  <div className="gr-compare-board">
   <table className="gr-compare-table"><caption className="gr-sr-only">Los cuatro locales, {columns.join(', ')}</caption><thead><tr><th scope="col">Local</th>{columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead>
    <tbody>{stores.map(s=><tr key={s.unit_id} className={!s.invoicing?.received_sales?'gr-feed-missing':''}>
     <th scope="row"><button onClick={()=>onSelect(s.unit_id)} aria-label={'Ver reporte de '+names[s.unit_id]}><img src={logo(s.unit_id)} alt=""/><span><b>{names[s.unit_id]||s.name}</b><small>{!s.invoicing?.received_sales?'Sin facturación':s.unit_id==='marjorie-bosque'?'Sebastián’s':'Marjorie Botas'}</small><i aria-hidden="true"><i style={{width:Math.max(0,s.sales.net_cents/max*100)+'%'}}/></i></span><ChevronRight size={13}/></button></th>
     {metrics(s).map((n,i)=><td key={i} className={i===2?'gr-compare-net':''}>{view==='sales'&&i===1?(n??'—'):amount(n)}</td>)}
    </tr>)}</tbody>
    <tfoot><tr><th scope="row">Total{hasPartial?' parcial':''}</th>{[0,1,2].map(i=>{const values=stores.filter(s=>s.sales.count>0||s.invoicing?.received_sales>0).map(metrics).map(m=>m[i]),n=!values.length||values.some(v=>v===null)?null:sum(values,v=>v);return <td key={i}>{view==='sales'&&i===1?(n??'—'):amount(n)}</td>;})}</tr></tfoot>
   </table>
  </div>
  {missing.length>0&&<p className="gr-feed-warning"><Info size={16}/><span>{missing.map(s=>names[s.unit_id]).join(', ')}: aún no hay facturación recibida. El total incluye únicamente los datos registrados.</span></p>}
  <div className="gr-overview-foot"><p><ArrowUpRight size={14}/> Toca un local para abrir su reporte.</p>{mode==='month'&&<button onClick={onPdf} disabled={busy}><Download size={16}/> PDF mensual</button>}{mode==='week'&&<button onClick={()=>setShowDays(!showDays)} aria-expanded={showDays}>{showDays?'Ocultar días':'Ver día a día'}</button>}</div>
  {mode==='week'&&showDays&&<div className="gr-compare-days"><table className="gr-compare-table"><caption>{showExpenses?'Ventas menos gastos por día':'Ventas por día'}</caption><thead><tr><th>Día</th>{stores.map(s=><th key={s.unit_id}>{names[s.unit_id]}</th>)}</tr></thead><tbody>{days.map(d=><tr key={d.day}><th>{shortDate(d.day)}</th>{stores.map(s=>{const day=s.notebook.days.find(x=>x.day===d.day);return <td key={s.unit_id}>{s.invoicing?.received_sales?amount(showExpenses?day?.after_expenses_cents:day?.sales_cents):'—'}</td>;})}</tr>)}</tbody></table></div>}
  <details className="gr-compare-notes"><summary><Activity size={16}/> Facturación y datos por completar</summary>
   {stores.map(s=><div className="gr-feed-row" key={s.unit_id}><strong>{s.name}</strong><span>{s.invoicing?.received_sales?`Última venta recibida: ${shortDate(s.invoicing.last_sale_day)} · ${s.invoicing.period_sales} en este período`:'Aún no se ha recibido ninguna venta de facturación.'}</span>{s.invoicing?.missing_details>0&&<span>{s.invoicing.missing_details} ventas sin detalle completo de productos y vendedora.</span>}{s.invoicing?.missing_documents>0&&<span>{s.invoicing.missing_documents} ventas sin número de comprobante.</span>}{s.invoicing?.payment_mismatches>0&&<span>{s.invoicing.payment_mismatches} ventas con cobros por conciliar.</span>}<button onClick={()=>onSelect(s.unit_id)}>Revisar {names[s.unit_id]}</button></div>)}
   <p>Recibir ventas no garantiza que estén todas: se debe cotejar el cierre con facturación.</p>
  </details>
  <details className="gr-compare-notes"><summary><Info size={16}/> Cómo se calcula el resultado</summary><p>{mode==='month'?'El neto mensual es provisional: resta costos del calzado, comisiones, banco, gastos, sueldos y fijos según la configuración. Abre el local para revisar los valores pendientes.':'El neto descuenta la comisión calculada por par, el banco y los gastos operativos. No descuenta calzado, sueldos ni fijos mensuales. La comisión se paga al alcanzar los 60 pares del mes.'} Las entregas de caja no se restan otra vez. Un guion indica un dato pendiente, no cero.</p></details>
 </section>;
}
