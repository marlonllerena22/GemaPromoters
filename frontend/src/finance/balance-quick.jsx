import React, {useRef, useState} from 'react';
import {Check, Wallet} from 'lucide-react';
import {useFinance} from './context.jsx';
import {Button, Field, Modal} from './components.jsx';
import {financeApi, money, today} from './api.js';

export function QuickBalance({initial = {}, onClose}) {
  const {data, refresh, notify} = useFinance();
  const rows = [
    ...data.accounts.map(a => ({...a, key: `account:${a.id}`, label: `${a.name}${a.last_four ? ` · ${a.last_four}` : ''}`})),
    ...(data.custody_funds || []).filter(f => f.can_adjust !== false).map(f => ({...f, key: `custody:${f.id}`, label: f.name, custody: true})),
  ];
  const initialKey = initial.custody_id ? `custody:${initial.custody_id}` : initial.id ? `account:${initial.id}` : '';
  const [selected, setSelected] = useState(() => rows.find(a => a.key === initialKey) || null);
  const [value, setValue] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef(crypto.randomUUID()), saving = useRef(false);
  // Accept a decimal comma or dot, but never silently round extra decimal places.
  const valid = /^-?\d+(?:[.,]\d{1,2})?$/.test(value.trim());
  const balance = valid ? Math.round(Number(value.trim().replace(',', '.')) * 100) : null;
  const delta = selected && balance !== null && selected.balance_cents !== null ? balance - selected.balance_cents : null;
  const choose = key => { setSelected(rows.find(a => a.key === key) || null); setValue(''); setError(''); request.current = crypto.randomUUID(); };
  async function save(e) {
    e.preventDefault();
    if (saving.current) return;
    if (!selected || !valid || !Number.isSafeInteger(balance) || (selected.custody && balance < 0)) {setError('Selecciona una cuenta e indica su saldo real, con hasta dos decimales.');return;}
    saving.current = true; setBusy(true); setError('');
    try {
      if (selected.custody) await financeApi(`/custody/${selected.id}/adjust`, {balance_cents: balance, version: selected.version, request_key: request.current, reason: 'Actualización manual del saldo real'});
      else await financeApi(`/accounts/${selected.id}/verify`, {balance_cents: balance, expected_balance_cents: selected.balance_cents, day: today(), update_balance: true});
    } catch (e) {setError(e.message);saving.current = false;setBusy(false);return;}
    onClose();
    notify('Saldo actualizado; diferencia registrada');
    try {await refresh();} catch {notify('El saldo se guardó. Actualiza la pantalla para verlo.', true);}
  }
  return <Modal title="Actualizar saldo" subtitle="Escribe el total que tienes ahora en esa cuenta." onClose={onClose} className="gf-balance-quick">
    <form onSubmit={save}>
      <Field label="Cuenta"><select aria-label="Cuenta" required value={selected?.key || ''} disabled={busy} onChange={e => choose(e.target.value)}><option value="">Selecciona la cuenta</option><optgroup label="Cuentas bancarias y billeteras">{rows.filter(a => !a.custody).map(a => <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>{rows.some(a => a.custody) && <optgroup label="Efectivo y fondos de otras personas">{rows.filter(a => a.custody).map(a => <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>}</select></Field>
      {selected && <div className="gf-balance-current"><Wallet size={20}/><span>Saldo registrado</span><strong>{selected.balance_cents === null ? 'Sin registrar' : money(selected.balance_cents)}</strong></div>}
      <Field label="Saldo real en dólares"><input required inputMode="decimal" autoComplete="off" placeholder="Ej. 1250,50" value={value} disabled={busy || !selected} onChange={e => {setValue(e.target.value);setError('');}}/></Field>
      {delta !== null && <p className="gf-balance-difference" role="status">{delta === 0 ? 'El saldo ya coincide.' : `Se registrará un ajuste de ${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}.`}</p>}
      <p className="gf-balance-help">Se guarda con la fecha de hoy. Es el saldo total, no un depósito adicional.</p>
      {error && <p role="alert" className="gf-error">{error}</p>}
      <Button type="submit" icon={Check} disabled={busy || !selected || !valid}>{busy ? 'Guardando…' : 'Guardar saldo'}</Button>
    </form>
  </Modal>;
}
