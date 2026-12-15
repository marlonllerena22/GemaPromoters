import React from 'react';
import {ArrowUpRight, Camera, ChevronRight, Mic, ReceiptText, Upload, Wallet} from 'lucide-react';
import {useFinance} from './context.jsx';
import {Modal} from './components.jsx';
import {canUseFinanceAssistant} from '../../../shared/finance-workflow.mjs';

export function RegisterMenu({onClose}) {
  const {user, open} = useFinance();
  const options = [
    user.role === 'owner' && {icon: Upload, title: 'Ya pagué una solicitud', detail: 'Elige el pago y sube su comprobante.', action: () => open('upload-payment')},
    !user.warehouse_only && {icon: Camera, title: 'Recibí un depósito', detail: 'Foto o archivo del comprobante recibido.', action: () => open(user.store_staff ? 'store-receipt' : 'quick', {mode: 'receipt'})},
    (user.role === 'owner' || user.store_staff) && {icon: ReceiptText, title: 'Registrar un gasto', detail: 'Completa el monto, la cuenta y el motivo.', action: () => open(user.store_staff ? 'store-expense' : 'expense')},
    user.role === 'owner' && {icon: Wallet, title: 'Actualizar saldo', detail: 'Elige la cuenta y escribe cuánto tienes ahora.', action: () => open('quick-balance')},
    user.request_payments && {icon: ArrowUpRight, title: 'Pedir una transferencia', detail: 'Indica a quién, cuánto y para qué.', action: () => open('quick', {mode: 'request'})},
    canUseFinanceAssistant(user) && {icon: Mic, title: 'Hablar con Gema', detail: 'Cuéntale lo que pasó y revisa su propuesta.', action: () => open('quick')},
  ].filter(Boolean);
  return <Modal title="¿Qué quieres registrar?" subtitle="Elige una acción para empezar." onClose={onClose} className="gf-register-modal">
    <div className="gf-register-options">{options.map(({icon:Icon,title,detail,action})=><button key={title} onClick={action}><span><Icon size={22}/></span><div><strong>{title}</strong><small>{detail}</small></div><ChevronRight size={18}/></button>)}</div>
  </Modal>;
}
