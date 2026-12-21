import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Copy,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Link as LinkIcon,
  Lock,
  LogOut,
  Mail,
  Medal,
  Menu,
  Plus,
  Search,
  Share2,
  Shirt,
  Sparkles,
  Settings,
  Ticket,
  ToggleLeft,
  ToggleRight,
  UserRound,
  UsersRound,
  WalletCards
} from 'lucide-react';
import { api, clearToken, getToken, getUser, setToken, setUser } from './api.js';
import ProducalzaApp from './ProducalzaApp.jsx';
import RenjiApp, { RenjiPublicRegistration } from './RenjiApp.jsx';
import LocalAttendancePage from './LocalAttendancePage.jsx';
import ProTicketsApp, { ProTicketsPublicSite, ProTicketsSalesViewerAccess } from './ProTicketsApp.jsx';
import { MarjoriePromoterApp, MarjoriePromotersAdmin, MarjorieReferralPage, MarjorieRegistration } from './MarjoriePromotersApp.jsx';
const ContentStudioApp = lazy(() => import('./ContentStudioApp.jsx'));
const ContentStudioLanding = lazy(() => import('./ContentStudioLanding.jsx'));
const ContentStudioAccess = lazy(() => import('./ContentStudioAccess.jsx'));
const ContentStudioPrivacy = lazy(() => import('./ContentStudioLegal.jsx').then((module) => ({ default: module.ContentStudioPrivacy })));
const ContentStudioTerms = lazy(() => import('./ContentStudioLegal.jsx').then((module) => ({ default: module.ContentStudioTerms })));
const ContentStudioDataDeletion = lazy(() => import('./ContentStudioLegal.jsx').then((module) => ({ default: module.ContentStudioDataDeletion })));
const OfflineTicketScanner = lazy(() => import('./OfflineTicketScanner.jsx'));
const TicketDistribution = lazy(() => import('./TicketDistribution.jsx'));
const TicketDistributionAccess = lazy(() => import('./TicketDistribution.jsx').then(module => ({default:module.TicketDistributionAccess})));
import './styles.css';

const emptyPromoter = {
  name: '',
  cedula: '',
  email: '',
  whatsapp: '',
  instagram: '',
  photo_url: '',
  referral_code: '',
  branch_id: '',
  code: '',
  username: '',
  password: '',
  status: 'active'
};

const emptyLevels = {
  bronze: 1,
  silver: 10,
  gold: 25,
  benefits: {
    bronze: ['Acceso a preventas internas', 'Material digital GEMASHOW', 'Reconocimiento como Bronze promoter'],
    silver: ['Prioridad en localidades de alta demanda', 'Bonos especiales por metas', 'Insignia Silver en el perfil'],
    gold: ['Beneficios VIP de promotor top', 'Prioridad maxima en cupos', 'Reconocimiento Gold GEMASHOW']
  },
  commissions: {
    starter: 0,
    bronze: 2,
    silver: 5,
    gold: 10
  },
  referralPoints: 3
};

const levelOrder = {
  starter: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
  diamond: 3
};

const emptySale = {
  promoter_id: '',
  customer: '',
  customer_whatsapp: '',
  location: '',
  quantity: 1,
  unit_price: 0,
  sale_date: new Date().toISOString().slice(0, 10),
  payment_status: 'pending'
};

const emptyLocation = {
  name: '',
  price: 0,
  commission_type: 'percent',
  commission_value: 3,
  commission_min_quantity: 1,
  level_points: 1,
  status: 'active'
};

const emptyEvent = {
  name: '',
  description: '',
  status: 'active'
};

const emptyBanner = {
  image_url: '',
  title: '',
  sort_order: 0,
  status: 'active'
};

const emptyWithdrawal = {
  bank: '',
  account_holder: '',
  account_number: '',
  cedula: ''
};

const emptyEstablishment = {
  name: '',
  display_name: '',
  business_type: 'event',
  module_type: 'promoters',
  code_prefix: '',
  theme: '',
  logo_url: '',
  admin_username: '',
  admin_password: '',
  admin_email: '',
  status: 'active',
  promoter_sales_enabled: true
};

const emptyBranch = {
  name: '',
  address: '',
  status: 'active'
};

const physicalPaymentLabels = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
  other: 'Otro'
};

const emptyPhysicalSaleItem = {
  location: '',
  quantity: 1,
  unit_price: 0
};

const emptyPhysicalStockItem = {
  location: '',
  quantity: '',
  notes: ''
};

const emptyEventBoxOfficeSale = {
  sale_date: new Date().toISOString().slice(0, 10),
  location: '',
  quantity: 1,
  unit_price: ''
};

const emptyEventBoxOfficeExpense = {
  expense_date: new Date().toISOString().slice(0, 10),
  description: '',
  amount: ''
};

const emptyComplimentaryStockItem = {
  location: '',
  quantity: '',
  notes: ''
};

const emptyComplimentaryRedemption = {
  redemption_date: new Date().toISOString().slice(0, 10),
  promoter_id: '',
  recipient_name: '',
  recipient_cedula: '',
  location: '',
  quantity: 1
};

const emptyBoxOfficeExchange = {
  registered_date: new Date().toISOString().slice(0, 10),
  recipient_name: '',
  recipient_cedula: '',
  location: '',
  quantity: 1,
  notes: ''
};

const emptyRegister = {
  establishment_id: '',
  name: '',
  cedula: '',
  email: '',
  whatsapp: '',
  instagram: '',
  referral_code: ''
};

function money(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.96));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function drawWrappedCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const visible = lines.slice(0, maxLines);
  visible.forEach((item, index) => ctx.fillText(item, x, y + index * lineHeight));
  return visible.length * lineHeight;
}

function longSpanishDate(value) {
  const date = value ? new Date(`${value}T12:00:00`) : new Date();
  const formatted = new Intl.DateTimeFormat('es-EC', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

async function createPhysicalDailyReportImage(report, reportDate, reportNote = '') {
  const current = report || {};
  const totals = current.totals || {};
  const sales = current.sales || [];
  const expenses = current.expenses || [];
  const paymentKeys = ['cash', 'transfer', 'card'];
  const rowsByLocation = new Map();
  const discountRowsByLocation = new Map();
  const paymentTotals = { cash: 0, transfer: 0, card: 0 };
  const quantityTotals = { cash: 0, transfer: 0, card: 0 };
  const standardPrices = current.standard_prices_by_location || {};
  const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

  for (const sale of sales) {
    const method = paymentKeys.includes(sale.payment_method) ? sale.payment_method : 'cash';
    paymentTotals[method] += Number(sale.total || 0);
    const saleSubtotal = Number(sale.subtotal || 0);
    const saleTotal = Number(sale.total || 0);
    const hasDiscount = Number(sale.discount_value || 0) > 0 && saleSubtotal > 0;
    for (const item of sale.items || []) {
      const location = item.location || 'Sin localidad';
      const quantity = Number(item.quantity || 0);
      const effectiveUnitPrice = hasDiscount
        ? Math.max(0, Number(item.unit_price || 0) * (saleTotal / saleSubtotal))
        : Number(item.unit_price || 0);
      const standardPrice = Number(standardPrices[location] || 0);
      const hasSpecialPrice = hasDiscount || (standardPrice > 0 && Math.abs(effectiveUnitPrice - standardPrice) >= 0.01);
      const rowLabel = hasSpecialPrice ? `${location} (${money(effectiveUnitPrice)})` : location;
      const rowKey = hasSpecialPrice ? `${location}-${effectiveUnitPrice.toFixed(2)}` : location;
      const targetMap = hasSpecialPrice ? discountRowsByLocation : rowsByLocation;
      const row = targetMap.get(rowKey) || {
        location: rowLabel,
        cash: 0,
        transfer: 0,
        card: 0,
        total: 0,
        cashAmount: 0,
        transferAmount: 0,
        cardAmount: 0,
        totalAmount: 0,
        discounted: hasSpecialPrice
      };
      const itemAmount = roundMoney(quantity * effectiveUnitPrice);
      row[method] += quantity;
      row[`${method}Amount`] = roundMoney(row[`${method}Amount`] + itemAmount);
      row.total += quantity;
      row.totalAmount = roundMoney(row.totalAmount + itemAmount);
      quantityTotals[method] += quantity;
      targetMap.set(rowKey, row);
    }
  }

  const tableRows = [
    ...[...rowsByLocation.values()].sort((a, b) => a.location.localeCompare(b.location)),
    ...[...discountRowsByLocation.values()].sort((a, b) => a.location.localeCompare(b.location))
  ];
  const totalQuantity = paymentKeys.reduce((sum, key) => sum + quantityTotals[key], 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const withdrawalTotal = (current.withdrawals || []).reduce((sum, withdrawal) => sum + Number(withdrawal.total || 0), 0);
  const currentCashBox = current.all_totals?.cashBox ?? totals.cashBox;
  const cardBalanceTotal = (current.all_sales || current.sales || [])
    .filter((sale) => sale.payment_method === 'card')
    .reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cashAndCardTotal = roundMoney(Number(currentCashBox || 0) + cardBalanceTotal);
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4;
  ctx.strokeRect(34, 34, canvas.width - 68, canvas.height - 68);

  ctx.fillStyle = '#111827';
  ctx.font = '800 30px Arial';
  ctx.fillText('PROMOTERS / GEMASHOW', 70, 96);
  ctx.font = '900 50px Arial';
  ctx.fillText('Resumen diario de entradas', 70, 154);
  ctx.fillStyle = '#6d28d9';
  ctx.font = '800 28px Arial';
  ctx.fillText(`Fecha: ${longSpanishDate(current.date_from || reportDate)}`, 70, 205);

  const summary = [
    ['Entradas vendidas', totals.soldQuantity || 0],
    ['Efectivo', money(paymentTotals.cash)],
    ['Transferencia', money(paymentTotals.transfer)],
    ['Tarjeta', money(paymentTotals.card)],
    ['Venta total', money(totals.total)],
    ['Neto', money(totals.net)]
  ];
  summary.forEach(([label, value], index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const x = 70 + col * 365;
    const y = 255 + row * 115;
    ctx.fillStyle = '#f5f3ff';
    ctx.fillRect(x, y, 330, 82);
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 330, 82);
    ctx.fillStyle = '#4c1d95';
    ctx.font = '800 20px Arial';
    ctx.fillText(label.toUpperCase(), x + 18, y + 29);
    ctx.fillStyle = '#111827';
    ctx.font = '900 32px Arial';
    ctx.fillText(String(value), x + 18, y + 66);
  });

  const tableX = 70;
  let tableY = 510;
  const tableWidth = 1100;
  const colWidths = [315, 180, 230, 175, 200];
  const rowHeight = Math.max(48, Math.min(74, Math.floor(760 / Math.max(3, tableRows.length + 2))));
  const headers = ['LOCALIDAD', 'EFECTIVO', 'TRANSFERENCIA', 'TARJETA', 'TOTAL'];
  ctx.fillStyle = '#111827';
  ctx.font = '900 30px Arial';
  ctx.fillText('Ventas por localidad y forma de pago', tableX, tableY - 24);

  function drawCell(text, x, y, width, height, options = {}) {
    ctx.fillStyle = options.fill || '#ffffff';
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = options.color || '#111827';
    ctx.font = options.font || '800 25px Arial';
    ctx.textAlign = options.align || 'center';
    ctx.textBaseline = 'middle';
    const textX = options.align === 'left' ? x + 18 : x + width / 2;
    if (options.wrap) {
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      drawWrappedCanvasText(ctx, text, x + 16, y + Math.min(34, height / 2 + 8), width - 28, 26, 2);
    } else {
      ctx.fillText(String(text), textX, y + height / 2 + 1);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  let x = tableX;
  headers.forEach((header, index) => {
    drawCell(header, x, tableY, colWidths[index], 58, { fill: '#4c1d95', color: '#ffffff', font: '900 22px Arial' });
    x += colWidths[index];
  });
  tableY += 58;

  const displayRows = tableRows.length ? tableRows : [{ location: 'Sin ventas registradas', cash: 0, transfer: 0, card: 0, total: 0, cashAmount: 0, transferAmount: 0, cardAmount: 0, totalAmount: 0 }];
  displayRows.forEach((row, rowIndex) => {
    const fill = rowIndex % 2 === 0 ? '#ffffff' : '#f8fafc';
    let cellX = tableX;
    drawCell(row.location, cellX, tableY, colWidths[0], rowHeight, { fill, font: '800 24px Arial', align: 'left', wrap: true });
    cellX += colWidths[0];
    paymentKeys.forEach((key, keyIndex) => {
      const quantity = row[key] || 0;
      const amount = row[`${key}Amount`] || 0;
      const value = quantity ? `${quantity} (${money(amount)})` : '0';
      drawCell(value, cellX, tableY, colWidths[keyIndex + 1], rowHeight, { fill, font: '900 24px Arial' });
      cellX += colWidths[keyIndex + 1];
    });
    const totalValue = row.total ? `${row.total} (${money(row.totalAmount)})` : '0';
    drawCell(totalValue, cellX, tableY, colWidths[4], rowHeight, { fill: '#f5f3ff', font: '900 24px Arial' });
    tableY += rowHeight;
  });
  x = tableX;
  drawCell('TOTAL', x, tableY, colWidths[0], 62, { fill: '#111827', color: '#ffffff', font: '900 26px Arial', align: 'left' });
  x += colWidths[0];
  paymentKeys.forEach((key, index) => {
    drawCell(`${quantityTotals[key]} (${money(paymentTotals[key])})`, x, tableY, colWidths[index + 1], 62, { fill: '#111827', color: '#ffffff', font: '900 24px Arial' });
    x += colWidths[index + 1];
  });
  drawCell(`${totalQuantity} (${money(totals.total)})`, x, tableY, colWidths[4], 62, { fill: '#6d28d9', color: '#ffffff', font: '900 24px Arial' });
  tableY += 104;

  const totalBoxes = [
    ['TOTAL VENTA', money(totals.total)],
    ['GASTOS', money(expenseTotal)],
    ['RETIROS', money(withdrawalTotal)],
    ['CAJA ACTUAL', money(currentCashBox)],
    ['EFECTIVO TOTAL (TARJETA + CAJA)', money(cashAndCardTotal)]
  ];
  totalBoxes.forEach(([label, value], index) => {
    const boxWidth = 204;
    const boxGap = 20;
    const boxX = 70 + index * (boxWidth + boxGap);
    const isMainBalance = index >= 3;
    ctx.fillStyle = isMainBalance ? '#ecfdf5' : '#f8fafc';
    ctx.fillRect(boxX, tableY, boxWidth, 118);
    ctx.strokeStyle = isMainBalance ? '#059669' : '#111827';
    ctx.lineWidth = 3;
    ctx.strokeRect(boxX, tableY, boxWidth, 118);
    ctx.fillStyle = isMainBalance ? '#047857' : '#374151';
    ctx.font = '900 17px Arial';
    drawWrappedCanvasText(ctx, label, boxX + 14, tableY + 31, boxWidth - 24, 18, 2);
    ctx.fillStyle = '#111827';
    ctx.font = '900 29px Arial';
    ctx.fillText(value, boxX + 14, tableY + 94);
  });

  const cleanReportNote = String(reportNote || '').trim();
  let noteY = tableY + 158;
  if (cleanReportNote) {
    ctx.fillStyle = '#111827';
    ctx.font = '900 24px Arial';
    ctx.fillText('Observacion del reporte', 70, noteY);
    noteY += 34;
    ctx.fillStyle = '#374151';
    ctx.font = '700 20px Arial';
    drawWrappedCanvasText(ctx, cleanReportNote, 70, noteY, 1060, 24, 3);
    noteY += 86;
  }

  const withdrawalNotes = (current.withdrawals || []).filter((withdrawal) => withdrawal.notes);
  if (withdrawalNotes.length) {
    ctx.fillStyle = '#111827';
    ctx.font = '900 24px Arial';
    ctx.fillText('Retiros registrados', 70, noteY);
    noteY += 36;
    ctx.fillStyle = '#374151';
    ctx.font = '700 20px Arial';
    withdrawalNotes.slice(0, 4).forEach((withdrawal) => {
      const line = `${money(withdrawal.total)} - ${withdrawal.notes}`;
      drawWrappedCanvasText(ctx, line, 70, noteY, 1060, 24, 1);
      noteY += 30;
    });
  }

  ctx.fillStyle = '#6b7280';
  ctx.font = '16px Arial';
  ctx.fillText('Reporte generado por PROMOTERS', 70, 1685);
  return canvasToBlob(canvas);
}

async function createEventBoxOfficeReportImage(report, reportDate) {
  const current = report || {};
  const totals = current.totals || {};
  const allTotals = current.all_totals || {};
  const sales = current.sales || [];
  const expenses = current.expenses || [];
  const byLocation = current.by_location || [];
  const inventory = current.inventory_by_location || [];
  const currentCashBox = allTotals.cashBox ?? totals.cashBox;
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 5;
  ctx.strokeRect(34, 34, canvas.width - 68, canvas.height - 68);

  ctx.fillStyle = '#14532d';
  ctx.font = '800 30px Arial';
  ctx.fillText('PROMOTERS / GEMASHOW', 70, 96);
  ctx.font = '900 50px Arial';
  ctx.fillText('Reporte boleteria evento', 70, 154);
  ctx.fillStyle = '#15803d';
  ctx.font = '800 28px Arial';
  ctx.fillText(`Fecha: ${longSpanishDate(current.date_from || reportDate)}`, 70, 205);

  const summary = [
    ['Stock total', totals.stockQuantity || 0],
    ['Vendidas', totals.soldQuantity || 0],
    ['Canjeadas online', totals.exchangedQuantity || 0],
    ['Faltantes', totals.remainingQuantity || 0],
    ['Total vendido', money(totals.total)],
    ['Gastos', money(totals.expenses)],
    ['Caja inicial', money(totals.cashStart)],
    ['Caja actual', money(currentCashBox)]
  ];
  summary.forEach(([label, value], index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = 70 + col * 275;
    const y = 250 + row * 106;
    ctx.fillStyle = index === 7 ? '#dcfce7' : '#f0fdf4';
    ctx.fillRect(x, y, 246, 78);
    ctx.strokeStyle = index === 7 ? '#16a34a' : '#bbf7d0';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 246, 78);
    ctx.fillStyle = '#166534';
    ctx.font = '800 17px Arial';
    drawWrappedCanvasText(ctx, label.toUpperCase(), x + 14, y + 26, 220, 18, 2);
    ctx.fillStyle = '#052e16';
    ctx.font = '900 29px Arial';
    ctx.fillText(String(value), x + 14, y + 63);
  });

  function drawTable(title, headers, rows, startY, options = {}) {
    const x = 70;
    const width = 1100;
    const colWidths = options.colWidths || headers.map(() => width / headers.length);
    let y = startY;
    ctx.fillStyle = '#14532d';
    ctx.font = '900 29px Arial';
    ctx.fillText(title, x, y);
    y += 22;
    let cellX = x;
    headers.forEach((header, index) => {
      ctx.fillStyle = '#166534';
      ctx.fillRect(cellX, y, colWidths[index], 42);
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 2;
      ctx.strokeRect(cellX, y, colWidths[index], 42);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 18px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(header, cellX + colWidths[index] / 2, y + 22);
      cellX += colWidths[index];
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    y += 42;
    const visibleRows = rows.length ? rows : [headers.map((_, index) => index === 0 ? 'Sin registros' : '-')];
    visibleRows.slice(0, options.maxRows || 12).forEach((row, rowIndex) => {
      const height = options.rowHeight || 50;
      let rowX = x;
      row.forEach((value, index) => {
        ctx.fillStyle = rowIndex % 2 === 0 ? '#ffffff' : '#f8fafc';
        ctx.fillRect(rowX, y, colWidths[index], height);
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rowX, y, colWidths[index], height);
        ctx.fillStyle = '#111827';
        ctx.font = index === 0 ? '800 20px Arial' : '700 20px Arial';
        if (String(value).length > 22) {
          drawWrappedCanvasText(ctx, value, rowX + 12, y + 24, colWidths[index] - 20, 20, 2);
        } else {
          ctx.fillText(String(value), rowX + 12, y + 32);
        }
        rowX += colWidths[index];
      });
      y += height;
    });
    return y + 48;
  }

  const locationRows = byLocation.map((row) => [row.location, row.quantity, money(row.total)]);
  let y = drawTable('Ventas por localidad', ['Localidad', 'Cantidad', 'Total'], locationRows, 480, { colWidths: [560, 220, 320], rowHeight: 50, maxRows: 8 });
  const expenseRows = expenses.map((row) => [row.description, money(row.amount)]);
  y = drawTable('Gastos del dia', ['Detalle', 'Valor'], expenseRows, y, { colWidths: [760, 340], rowHeight: 48, maxRows: 7 });
  const inventoryRows = inventory.map((row) => [row.location, row.stock_quantity, row.sold_quantity, row.exchanged_quantity, row.remaining_quantity]);
  drawTable('Stock actual por localidad', ['Localidad', 'Stock', 'Vendidas', 'Online', 'Faltantes'], inventoryRows, y, { colWidths: [380, 170, 180, 170, 200], rowHeight: 45, maxRows: 9 });

  ctx.fillStyle = '#6b7280';
  ctx.font = '16px Arial';
  ctx.fillText(`Ventas registradas en el dia: ${sales.length}`, 70, 1685);
  ctx.fillText('Reporte generado por PROMOTERS', 860, 1685);
  return canvasToBlob(canvas);
}

async function createBoxOfficeTicketExchangeReportImage(report) {
  const current = report || {};
  const exchanges = current.exchanges || [];
  const groups = [
    { key: 'courtesy', title: 'CORTESIAS', color: '#92400e', fill: '#fffbeb' },
    { key: 'ticketmas', title: 'TICKETMAS', color: '#1d4ed8', fill: '#eff6ff' }
  ];
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4;
  ctx.strokeRect(34, 34, canvas.width - 68, canvas.height - 68);

  ctx.fillStyle = '#111827';
  ctx.font = '800 30px Arial';
  ctx.fillText('PROMOTERS / GEMASHOW', 70, 96);
  ctx.font = '900 48px Arial';
  ctx.fillText('Reporte canje boleteria', 70, 154);
  ctx.fillStyle = '#6b7280';
  ctx.font = '700 22px Arial';
  ctx.fillText(`Generado: ${longSpanishDate(new Date().toISOString().slice(0, 10))}`, 70, 202);

  function drawGroup(group, startY) {
    const rows = exchanges.filter((row) => (row.source_type || 'courtesy') === group.key);
    const exchanged = rows.filter((row) => row.status === 'exchanged');
    const pending = rows.filter((row) => row.status !== 'exchanged');
    const exchangedQty = exchanged.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
    const pendingQty = pending.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
    let y = startY;
    ctx.fillStyle = group.fill;
    ctx.fillRect(70, y, 1100, 78);
    ctx.strokeStyle = group.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(70, y, 1100, 78);
    ctx.fillStyle = group.color;
    ctx.font = '900 30px Arial';
    ctx.fillText(group.title, 94, y + 50);
    ctx.fillStyle = '#111827';
    ctx.font = '900 24px Arial';
    ctx.fillText(`Canjeadas: ${exchangedQty}`, 530, y + 34);
    ctx.fillText(`No canjeadas: ${pendingQty}`, 530, y + 63);
    ctx.fillText(`Total: ${exchangedQty + pendingQty}`, 875, y + 50);
    y += 112;

    function drawStatus(title, list, statusColor) {
      ctx.fillStyle = statusColor;
      ctx.font = '900 25px Arial';
      ctx.fillText(title, 70, y);
      y += 20;
      const byLocation = new Map();
      for (const row of list) {
        const currentRow = byLocation.get(row.location) || { location: row.location, quantity: 0, people: 0 };
        currentRow.quantity += Number(row.quantity || 0);
        currentRow.people += 1;
        byLocation.set(row.location, currentRow);
      }
      const rowsToDraw = [...byLocation.values()].sort((a, b) => a.location.localeCompare(b.location));
      const tableRows = rowsToDraw.length ? rowsToDraw : [{ location: 'Sin registros', quantity: 0, people: 0 }];
      const colWidths = [560, 250, 290];
      const headers = ['Localidad', 'Entradas', 'Personas'];
      let x = 70;
      headers.forEach((header, index) => {
        ctx.fillStyle = '#111827';
        ctx.fillRect(x, y, colWidths[index], 38);
        ctx.strokeStyle = '#111827';
        ctx.strokeRect(x, y, colWidths[index], 38);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 17px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(header, x + colWidths[index] / 2, y + 20);
        x += colWidths[index];
      });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      y += 38;
      tableRows.slice(0, 8).forEach((row, index) => {
        x = 70;
        const values = [row.location, row.quantity, row.people];
        values.forEach((value, valueIndex) => {
          ctx.fillStyle = index % 2 === 0 ? '#ffffff' : '#f8fafc';
          ctx.fillRect(x, y, colWidths[valueIndex], 36);
          ctx.strokeStyle = '#d1d5db';
          ctx.strokeRect(x, y, colWidths[valueIndex], 36);
          ctx.fillStyle = '#111827';
          ctx.font = valueIndex === 0 ? '800 18px Arial' : '900 18px Arial';
          ctx.fillText(String(value), x + 12, y + 24);
          x += colWidths[valueIndex];
        });
        y += 36;
      });
      return y + 34;
    }

    y = drawStatus('Canjeadas', exchanged, '#15803d');
    y = drawStatus('No canjeadas', pending, '#b91c1c');
    return y + 18;
  }

  let y = 260;
  groups.forEach((group) => {
    y = drawGroup(group, y);
  });
  ctx.fillStyle = '#6b7280';
  ctx.font = '16px Arial';
  ctx.fillText('Reporte generado por PROMOTERS', 70, 1685);
  return canvasToBlob(canvas);
}

function benefitsText(items) {
  return Array.isArray(items) ? items.join('\n') : String(items || '');
}

function normalizeLevelForm(levels = emptyLevels) {
  return {
    bronze: levels.bronze ?? emptyLevels.bronze,
    silver: levels.silver ?? emptyLevels.silver,
    gold: levels.gold ?? levels.diamond ?? emptyLevels.gold,
    referral_points: levels.referralPoints ?? emptyLevels.referralPoints,
    bronze_commission: levels.commissions?.bronze ?? emptyLevels.commissions.bronze,
    silver_commission: levels.commissions?.silver ?? emptyLevels.commissions.silver,
    gold_commission: levels.commissions?.gold ?? levels.commissions?.diamond ?? emptyLevels.commissions.gold,
    bronze_benefits: benefitsText(levels.benefits?.bronze || emptyLevels.benefits.bronze),
    silver_benefits: benefitsText(levels.benefits?.silver || emptyLevels.benefits.silver),
    gold_benefits: benefitsText(levels.benefits?.gold || levels.benefits?.diamond || emptyLevels.benefits.gold)
  };
}

function levelCatalogFromProfile(level) {
  const catalog = level?.catalog || [];
  if (catalog.length) {
    return catalog;
  }

  return [
    { key: 'bronze', name: 'Bronze', min: level?.settings?.bronze || 1, benefits: emptyLevels.benefits.bronze },
    { key: 'silver', name: 'Silver', min: level?.settings?.silver || 10, benefits: emptyLevels.benefits.silver },
    { key: 'gold', name: 'Gold', min: level?.settings?.gold || level?.settings?.diamond || 25, benefits: emptyLevels.benefits.gold }
  ];
}

function imageFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }

    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecciona un archivo de imagen'));
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('La imagen debe pesar maximo 8 MB'));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const maxSize = 720;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.onerror = () => reject(new Error('No se pudo procesar la imagen'));
      image.src = reader.result;
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(file);
  });
}

function estimateCommission(form, promoters, levels, promoterId = form.promoter_id) {
  if (form.payment_status !== 'paid') {
    return 0;
  }

  const promoter = promoters.find((item) => String(item.id) === String(promoterId));
  const levelKey = promoter?.level?.key || 'starter';
  const rate = Number(levels?.commissions?.[levelKey] || 0);
  return Number(form.quantity || 0) * Number(form.unit_price || 0) * (rate / 100);
}

function paymentLabel(status) {
  return status === 'paid' ? 'Confirmada' : 'Por confirmar';
}

function saleOrderNumber(sale) {
  return sale.order_number || `PED-${String(sale.id || '').padStart(6, '0')}`;
}

function receiptWhatsappUrl(promoterName, sale) {
  const message = `Hola, soy *${promoterName}*. Envio el comprobante de pago del pedido *${saleOrderNumber(sale)}*. Quedo atento/a a la confirmacion del administrador. Muchas gracias.`;
  return `https://wa.me/593990465362?text=${encodeURIComponent(message)}`;
}

function withEvent(path, eventId) {
  const separator = path.includes('?') ? '&' : '?';
  return eventId ? `${path}${separator}event_id=${eventId}` : path;
}

function withScope(path, eventId, establishmentId) {
  let nextPath = withEvent(path, eventId);
  const separator = nextPath.includes('?') ? '&' : '?';
  return establishmentId ? `${nextPath}${separator}establishment_id=${establishmentId}` : nextPath;
}

function App() {
  const [token, saveToken] = useState(getToken());
  const [user, saveUser] = useState(getUser());
  const pathname = window.location.pathname;
  const publicPathname = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const isStudioDomain = ['estudioscreativos.com', 'www.estudioscreativos.com'].includes(window.location.hostname.toLowerCase());
  const isNativeScanner = import.meta.env.VITE_NATIVE_SCANNER === 'true' || window.location.protocol === 'capacitor:';
  const scannerRequested = isNativeScanner || pathname === '/scanner';
  const isRenjiSession =
    user?.establishment_module_type === 'clothing' ||
    String(user?.establishment_name || '').toUpperCase() === 'RENJI';

  if (pathname === '/privacidad') {
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioPrivacy /></Suspense>;
  }
  if (pathname === '/terminos') {
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioTerms /></Suspense>;
  }
  if (pathname === '/eliminar-datos') {
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioDataDeletion /></Suspense>;
  }

  if (pathname === '/estudio-creativo' || (isStudioDomain && pathname === '/')) {
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioLanding /></Suspense>;
  }

  if (pathname === '/ingresar') {
    const isStudioUser = user?.establishment_module_type === 'content_studio' || String(user?.establishment_name || '').toUpperCase() === 'ESTUDIOS CREATIVOS';
    if (token && isStudioUser) {
      return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioApp user={user} onLogout={() => {
        window.google?.accounts?.id?.disableAutoSelect?.();
        clearToken(); saveToken(null); saveUser(null);
      }} /></Suspense>;
    }
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioAccess onAuthenticated={(nextToken, nextUser) => { saveToken(nextToken); saveUser(nextUser); }} /></Suspense>;
  }

  if (scannerRequested) {
    if (!token) {
      return <Login onLogin={(nextToken, nextUser) => { saveToken(nextToken); saveUser(nextUser); }} />;
    }
    const ticketingAccess = user?.role === 'ticket_validator' || user?.role === 'supreme' ||
      (user?.role === 'admin' && (user?.establishment_module_type === 'ticketing' || String(user?.establishment_name || '').toUpperCase() === 'PROTICKETS'));
    if (!ticketingAccess) {
      return <main className="login-shell"><section className="login-panel"><div className="alert error">Esta cuenta no tiene permiso para validar boletos de ProTickets.</div><button className="primary-button" type="button" onClick={() => { clearToken(); saveToken(null); saveUser(null); }}>Usar otra cuenta</button></section></main>;
    }
    return <Suspense fallback={<div className="studio-route-loading"/>}><OfflineTicketScanner user={user} onLogout={() => {
      clearToken(); saveToken(null); saveUser(null);
    }} /></Suspense>;
  }

  if (pathname === '/reporte-jose-andrea' || pathname.startsWith('/reporte-jose-andrea/')) {
    return <ProTicketsSalesViewerAccess user={user} onAuthenticated={(nextToken, nextUser) => {
      saveToken(nextToken);
      saveUser(nextUser);
    }} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  if (publicPathname === '/puntos-venta' || (publicPathname === '/' && user?.role === 'ticket_distribution')) {
    if (!token) return <Suspense fallback={<p>Cargando…</p>}><TicketDistributionAccess onAuthenticated={(nextToken,nextUser)=>{saveToken(nextToken);saveUser(nextUser);}}/></Suspense>;
    const allowed = user?.role === 'ticket_distribution' || user?.role === 'supreme' ||
      (user?.role === 'admin' && user?.establishment_module_type === 'ticketing');
    if (!allowed) return <main className="login-shell"><section className="login-panel"><p>Esta cuenta no tiene acceso a puntos de venta.</p><button className="primary-button" onClick={()=>{clearToken();saveToken(null);saveUser(null);}}>Usar otra cuenta</button></section></main>;
    return <Suspense fallback={<p>Cargando puntos de venta…</p>}><TicketDistribution user={user} onLogout={()=>{clearToken();saveToken(null);saveUser(null);}}/></Suspense>;
  }

  if (window.location.pathname === '/tickets' || window.location.pathname.startsWith('/tickets/')) {
    return <ProTicketsPublicSite />;
  }

  if (window.location.pathname === '/verificar') {
    return <VerifyPage />;
  }

  if (window.location.pathname === '/registro') {
    return <RegisterPage />;
  }

  if (window.location.pathname === '/marjorie/registro') {
    return <MarjorieRegistration />;
  }

  if (/^\/r\/MB-[^/]+$/i.test(window.location.pathname)) {
    return <MarjorieReferralPage code={decodeURIComponent(window.location.pathname.split('/').pop())} />;
  }

  if (publicPathname === '/renji' || publicPathname === '/renji-tienda') {
    if (publicPathname === '/renji' && token && isRenjiSession) {
      return <RenjiApp user={user} onLogout={() => {
        clearToken();
        saveToken(null);
        saveUser(null);
      }} />;
    }
    return <RenjiPublicRegistration mode="shop" />;
  }

  if (publicPathname === '/renji-registro') {
    return <RenjiPublicRegistration mode="paid" />;
  }

  if (publicPathname === '/renji-separar') {
    return <RenjiPublicRegistration mode="separation" />;
  }

  if (publicPathname === '/itadori' || publicPathname === '/renji/itadori' || publicPathname === '/renji-separar-itadori') {
    return <RenjiPublicRegistration mode="itadori-separation" />;
  }

  if (window.location.pathname === '/asistencia-locales' || window.location.pathname === '/asistencia') {
    return <LocalAttendancePage />;
  }

  if (!token) {
    return <Login onLogin={(nextToken, nextUser) => {
      saveToken(nextToken);
      saveUser(nextUser);
    }} />;
  }

  if (user?.must_change_password) {
    return <TemporaryPasswordChange user={user} onComplete={(nextToken) => {
      const nextUser = { ...user, must_change_password: false };
      setToken(nextToken);
      setUser(nextUser);
      saveToken(nextToken);
      saveUser(nextUser);
    }} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  if (user?.role === 'promoter') {
    return <PromoterAppPremium user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  if (user?.role === 'marjorie_promoter') {
    return <MarjoriePromoterApp user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  if (user?.role === 'marjorie_admin') {
    return <MarjoriePromotersAdmin user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  const isProductionSession =
    ['production_admin', 'production_vendor'].includes(user?.role) ||
    user?.establishment_module_type === 'production' ||
    String(user?.establishment_name || '').toUpperCase() === 'PRODUCALZA';

  if (isProductionSession) {
    return <ProducalzaApp user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  if (isRenjiSession) {
    return <RenjiApp user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  const isTicketingSession =
    user?.establishment_module_type === 'ticketing' ||
    String(user?.establishment_name || '').toUpperCase() === 'PROTICKETS';

  if (isTicketingSession) {
    return <ProTicketsApp user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} />;
  }

  const isContentStudioSession =
    user?.establishment_module_type === 'content_studio' ||
    String(user?.establishment_name || '').toUpperCase() === 'ESTUDIOS CREATIVOS';

  if (isContentStudioSession) {
    return <Suspense fallback={<div className="studio-route-loading"/>}><ContentStudioApp user={user} onLogout={() => {
      clearToken();
      saveToken(null);
      saveUser(null);
    }} /></Suspense>;
  }

  return <AdminApp user={user} onLogout={() => {
    clearToken();
    saveToken(null);
    saveUser(null);
  }} />;
}

function Login({ onLogin }) {
  const isStudioLogin = ['estudioscreativos.com', 'www.estudioscreativos.com'].includes(window.location.hostname.toLowerCase());
  const savedCredentials = (() => {
    try {
      return JSON.parse(localStorage.getItem('promoters_remember_credentials') || '{}');
    } catch {
      return {};
    }
  })();
  const [form, setForm] = useState({ username: savedCredentials.username || '', password: savedCredentials.password || '' });
  const [rememberMe, setRememberMe] = useState(Boolean(savedCredentials.username && savedCredentials.password));
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState(savedCredentials.username || '');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  useEffect(() => {
    if (!isStudioLogin) return undefined;
    const previousTitle = document.title;
    document.title = 'Ingresar | Estudios Creativos';
    return () => { document.title = previousTitle; };
  }, [isStudioLogin]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const paths = ['/auth/login', '/ticketing/validator/login', '/marjorie/auth/login', '/auth/promoter-login'];
      let data = null;
      let lastError = null;

      for (const path of paths) {
        try {
          data = await api(path, {
            method: 'POST',
            body: JSON.stringify(form)
          });
          break;
        } catch (err) {
          lastError = err;
        }
      }

      if (!data) {
        throw lastError;
      }

      setToken(data.token);
      setUser(data.user);
      if (rememberMe && !data.user?.must_change_password) {
        localStorage.setItem('promoters_remember_credentials', JSON.stringify(form));
      } else {
        localStorage.removeItem('promoters_remember_credentials');
      }
      onLogin(data.token, data.user);
    } catch (err) {
      setError(err.message);
    }
  }

  async function recoverPassword(event) {
    event.preventDefault();
    setRecoveryBusy(true);
    setRecoveryMessage('');
    try {
      const result = await api('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: recoveryIdentifier })
      });
      setRecoveryMessage(result.message);
    } catch (err) {
      setRecoveryMessage(err.message);
    } finally {
      setRecoveryBusy(false);
    }
  }

  return (
    <main className={`login-shell${isStudioLogin ? ' studio-login-shell' : ''}`}>
      <section className="login-panel">
        <div className="login-brand-row">
          <div className="brand-mark">{isStudioLogin ? <Sparkles size={24} /> : 'P'}</div>
          <div>
            <span className="login-eyebrow">{isStudioLogin ? 'Tu espacio creativo' : 'Plataforma oficial'}</span>
            <h1>{isStudioLogin ? 'Estudios Creativos' : 'PROMOTERS'}</h1>
          </div>
        </div>
        <p>{isStudioLogin ? 'Ingresa para crear, revisar y descargar el contenido de tu negocio.' : 'Acceso unificado para administradores, promotores y negocios aliados.'}</p>
        <div className="login-premium-note">
          <Sparkles size={18} />
          {isStudioLogin ? 'Tus imágenes, marcas e historial están listos para ti.' : 'El sistema reconoce tu cuenta y abre tu espacio automaticamente.'}
        </div>
        <form onSubmit={submit} className="form-grid">
          <label>
            Usuario o correo
            <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </label>
          <label>
            Contrasena
            <span className="login-password-field">
              <input
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </span>
          </label>
          {!isStudioLogin && <button className="login-forgot-button" type="button" onClick={() => {
            setRecoveryIdentifier(form.username || recoveryIdentifier);
            setRecoveryOpen((value) => !value);
            setRecoveryMessage('');
          }}>Olvidé mi contraseña</button>}
          <label className="remember-control">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
            />
            Recordar mis datos en este dispositivo
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <KeyRound size={18} />
            Entrar
          </button>
        </form>
        {recoveryOpen && <form className="login-recovery-card" onSubmit={recoverPassword}>
          <div><Mail size={20} /><span><strong>Recupera tu acceso</strong><small>Te enviaremos una contraseña temporal al correo registrado.</small></span></div>
          <label>Usuario o correo<input required autoComplete="username" value={recoveryIdentifier} onChange={(event) => setRecoveryIdentifier(event.target.value)} /></label>
          {recoveryMessage && <div className="alert info">{recoveryMessage}</div>}
          <button className="primary-button" type="submit" disabled={recoveryBusy}>{recoveryBusy ? 'Enviando…' : 'Enviar contraseña temporal'}</button>
        </form>}
        {isStudioLogin ? <div className="login-secondary-actions studio-login-back"><a href="/">Volver a Estudios Creativos</a></div> : <div className="login-secondary-actions">
          <a href="/registro">Quiero registrarme como promotor</a>
          <a href="/marjorie/registro">Promotoras Marjorie Botas</a>
          <a href="/verificar">Verificar codigo de promotor</a>
        </div>}
      </section>
    </main>
  );
}

function TemporaryPasswordChange({ user, onComplete, onLogout }) {
  const [form, setForm] = useState({ password: '', confirmation: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (form.password !== form.confirmation) return setError('Las contraseñas no coinciden');
    setBusy(true);
    try {
      const result = await api('/auth/change-temporary-password', {
        method: 'POST',
        body: JSON.stringify({ new_password: form.password })
      });
      onComplete(result.token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-shell">
    <section className="login-panel forced-password-panel">
      <div className="login-brand-row"><div className="brand-mark"><Lock size={23} /></div><div><span className="login-eyebrow">Protege tu cuenta</span><h1>Nueva contraseña</h1></div></div>
      <p>Hola {user?.name || user?.username}. La contraseña que recibiste era temporal. Crea una nueva para continuar.</p>
      <form className="form-grid" onSubmit={submit}>
        <label>Nueva contraseña<span className="login-password-field"><input required minLength="8" autoComplete="new-password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></label>
        <label>Confirmar contraseña<input required minLength="8" autoComplete="new-password" type={showPassword ? 'text' : 'password'} value={form.confirmation} onChange={(event) => setForm({ ...form, confirmation: event.target.value })} /></label>
        {error && <div className="alert error">{error}</div>}
        <button className="primary-button" type="submit" disabled={busy}><KeyRound size={18} />{busy ? 'Guardando…' : 'Guardar y continuar'}</button>
        <button className="login-cancel-button" type="button" onClick={onLogout}>Salir</button>
      </form>
    </section>
  </main>;
}

function RegisterPage() {
  const [form, setForm] = useState(emptyRegister);
  const [establishments, setEstablishments] = useState([]);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const selectedEstablishment = establishments.find((item) => String(item.id) === String(form.establishment_id)) || establishments[0];

  useEffect(() => {
    api('/public-establishments')
      .then((rows) => {
        setEstablishments(rows);
        if (rows.length) {
          const defaultEstablishment =
            rows.find((item) =>
              item.theme === 'sacugroup' ||
              item.code_prefix === 'SACU' ||
              /sacu/i.test(`${item.display_name || ''} ${item.name || ''}`)
            ) ||
            rows.find((item) =>
              item.theme === 'digitalesclub' ||
              item.code_prefix === 'DGCLUB' ||
              /digitales/i.test(`${item.display_name || ''} ${item.name || ''}`)
            ) || rows[0];
          setForm((current) => ({
            ...current,
            establishment_id: current.establishment_id || String(defaultEstablishment.id)
          }));
        }
      })
      .catch(() => setEstablishments([]));
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setResult(null);
    try {
      const response = await api('/promoter-register', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setResult(response);
      setForm({ ...emptyRegister, establishment_id: form.establishment_id });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="register-shell">
      <section className="register-panel">
        <div className="login-brand-row">
          <div className="brand-mark">P</div>
          <div>
            <span className="login-eyebrow">Registro oficial</span>
            <h1>PROMOTERS</h1>
          </div>
        </div>
        <p>Crea tu cuenta de promotor {selectedEstablishment?.display_name || selectedEstablishment?.name || 'PROMOTERS'}. Tus accesos se enviaran al correo registrado.</p>
        <form className="form-grid" onSubmit={submit}>
          {establishments.length > 1 && (
            <label>
              Marca
              <select value={form.establishment_id} onChange={(event) => setForm({ ...form, establishment_id: event.target.value })}>
                {establishments.map((establishment) => (
                  <option value={establishment.id} key={establishment.id}>
                    {establishment.display_name || establishment.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Input label="Nombre completo" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Input label="Cedula" value={form.cedula} onChange={(cedula) => setForm({ ...form, cedula })} />
          <Input type="email" label="Correo electronico" value={form.email} onChange={(email) => setForm({ ...form, email })} />
          <Input label="WhatsApp" value={form.whatsapp} onChange={(whatsapp) => setForm({ ...form, whatsapp })} />
          <Input label="Instagram" value={form.instagram} onChange={(instagram) => setForm({ ...form, instagram })} />
          <Input label="Codigo de referido (opcional)" value={form.referral_code} onChange={(referral_code) => setForm({ ...form, referral_code })} />
          {error && <div className="alert error">{error}</div>}
          {result && (
            <div className={result.email_sent ? 'alert success' : 'alert warning'}>
              {result.message} Usuario generado: {result.username}
            </div>
          )}
          <button className="primary-button" type="submit">
            <UserRound size={18} />
            Crear mi cuenta
          </button>
        </form>
        <div className="login-secondary-actions">
          <a href="/">Ya tengo cuenta</a>
          <a href="/verificar">Verificar codigo</a>
        </div>
      </section>
    </main>
  );
}

function AdminApp({ user, onLogout }) {
  const [view, setView] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState({
    dashboard: null,
    establishments: [],
    branches: [],
    events: [],
    promoters: [],
    sales: [],
    ranking: [],
    withdrawals: [],
    locations: [],
    physicalTickets: null,
    complimentaryTickets: null,
    boxOfficeTickets: null,
    levels: emptyLevels,
    banners: []
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [selectedEstablishmentId, setSelectedEstablishmentId] = useState(user?.establishment_id ? String(user.establishment_id) : '');
  const [selectedEventId, setSelectedEventId] = useState('');

  async function loadAll(nextEventId = selectedEventId, nextEstablishmentId = selectedEstablishmentId) {
    setLoading(true);
    const establishments = await api('/establishments');
    const defaultEstablishment = establishments.find((item) => item.name === 'GEMASHOW') || establishments[0];
    const establishmentId = nextEstablishmentId || defaultEstablishment?.id || '';
    const nextEstablishment = establishments.find((item) => String(item.id) === String(establishmentId));
    if (nextEstablishment?.theme === 'marjorie' && !['marjorie-promoters', 'branches', 'establishments'].includes(view)) {
      setView('marjorie-promoters');
    } else if (nextEstablishment?.theme !== 'marjorie' && view === 'marjorie-promoters') {
      setView('dashboard');
    }
    if (['production', 'clothing', 'ticketing', 'content_studio'].includes(nextEstablishment?.module_type)) {
      if (view !== 'establishments') {
        setView(nextEstablishment.module_type === 'production'
          ? 'production'
          : nextEstablishment.module_type === 'clothing'
            ? 'renji'
            : nextEstablishment.module_type === 'ticketing'
              ? 'ticketing'
              : 'content-studio');
      }
      if (establishmentId && String(establishmentId) !== String(selectedEstablishmentId)) {
        setSelectedEstablishmentId(String(establishmentId));
      }
      setSelectedEventId('');
      setData((current) => ({
        ...current,
        establishments,
        branches: [],
        events: [],
        promoters: [],
        sales: [],
        ranking: [],
        withdrawals: [],
        locations: [],
        physicalTickets: null,
        boxOfficeTickets: null,
        banners: []
      }));
      setLoading(false);
      return;
    }
    if (['production', 'renji', 'ticketing', 'content-studio'].includes(view)) {
      setView('dashboard');
    }
    if (nextEstablishment?.business_type === 'commercial' && view === 'events') {
      setView('branches');
    }
    if (nextEstablishment?.business_type !== 'commercial' && view === 'branches') {
      setView('dashboard');
    }
    if (establishmentId && String(establishmentId) !== String(selectedEstablishmentId)) {
      setSelectedEstablishmentId(String(establishmentId));
    }

    const events = await api(establishmentId ? `/events?establishment_id=${establishmentId}` : '/events');
    const activeEvent = events.find((event) => event.is_active) || events[0];
    const eventExists = events.some((event) => String(event.id) === String(nextEventId));
    const eventId = eventExists ? nextEventId : activeEvent?.id || '';

    if (eventId && String(eventId) !== String(selectedEventId)) {
      setSelectedEventId(String(eventId));
    }

    const [dashboard, promoters, sales, ranking, withdrawals, locations, levels, banners, branches, physicalTickets, complimentaryTickets] = await Promise.all([
      api(withScope('/dashboard', eventId, establishmentId)),
      api(withScope('/promoters', eventId, establishmentId)),
      api(withScope('/sales', eventId, establishmentId)),
      api(withScope('/ranking', eventId, establishmentId)),
      api(withScope('/withdrawals', eventId, establishmentId)),
      api(withScope('/locations', eventId, establishmentId)),
      api(withScope('/level-settings', eventId, establishmentId)),
      api(withScope('/event-banners', eventId, establishmentId)),
      api(withScope('/branches', '', establishmentId)),
      api(withScope('/physical-tickets/report', eventId, establishmentId)),
      api(withScope('/complimentary-tickets/report', eventId, establishmentId))
    ]);
    setData({ dashboard, establishments, branches, events, promoters, sales, ranking, withdrawals, locations, physicalTickets, complimentaryTickets, boxOfficeTickets: null, levels, banners });
    setLoading(false);
  }

  useEffect(() => {
    loadAll().catch((err) => {
      onLogout();
    });
  }, []);

  async function refresh(message) {
    await loadAll();
    setNotice(message);
    setTimeout(() => setNotice(''), 2400);
  }

  const currentEstablishment = data.establishments.find((item) => String(item.id) === String(selectedEstablishmentId));
  const isCommercialBusiness = currentEstablishment?.business_type === 'commercial';
  const isProductionBusiness = currentEstablishment?.module_type === 'production';
  const isClothingBusiness = currentEstablishment?.module_type === 'clothing';
  const isTicketingBusiness = currentEstablishment?.module_type === 'ticketing';
  const isContentStudioBusiness = currentEstablishment?.module_type === 'content_studio';
  const isMarjorieBusiness = currentEstablishment?.theme === 'marjorie';
  const canSwitchBusiness = user?.role === 'supreme' && data.establishments.length > 1;
  const nav = isProductionBusiness ? [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['production', 'Producalza', Settings]
  ] : isClothingBusiness ? [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['renji', 'Renji', Shirt]
  ] : isTicketingBusiness ? [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['ticketing', 'ProTickets', Ticket]
  ] : isContentStudioBusiness ? [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['content-studio', 'Estudios Creativos', Sparkles]
  ] : isMarjorieBusiness ? [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['marjorie-promoters', 'Promotoras', UsersRound],
    ['branches', 'Locales', Building2]
  ] : [
    ...(user?.role === 'supreme' ? [['establishments', 'Negocios', Building2]] : []),
    ['dashboard', 'Panel', BarChart3],
    ...(!isCommercialBusiness ? [['events', 'Eventos', CalendarDays]] : []),
    ...(isCommercialBusiness ? [['branches', 'Sucursales', Building2]] : []),
    ['promoters', 'Promotores', UsersRound],
    ['sales', 'Ventas', Ticket],
    ...(!isCommercialBusiness ? [['physical-tickets', 'Entradas fisicas', WalletCards]] : []),
    ...(!isCommercialBusiness ? [['event-box-office', 'Boleteria evento', CircleDollarSign]] : []),
    ...(!isCommercialBusiness ? [['complimentary-tickets', 'Canje entradas', CheckCircle2]] : []),
    ...(!isCommercialBusiness ? [['box-office-tickets', 'Canje boleteria', Ticket]] : []),
    ['ranking', 'Ranking', Medal],
    ['withdrawals', 'Retiros', CreditCard],
    ['settings', 'Localidades', Settings],
    ['levels', 'Niveles', BadgeCheck],
    ['banners', 'Banners', Sparkles]
  ];

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark small">P</div>
          <div>
            <strong>PROMOTERS</strong>
            <span>{user?.role === 'supreme' ? 'Administrador supremo' : user?.establishment_display_name || currentEstablishment?.display_name || 'Negocio'}</span>
          </div>
        </div>
        <button className="mobile-admin-menu-toggle" type="button" onClick={() => setMobileMenuOpen((open) => !open)}>
          <Menu size={18} />
          Menu del panel
        </button>
        <nav className={mobileMenuOpen ? 'open' : ''}>
          {nav.map(([key, label, Icon]) => (
            <button key={key} className={view === key ? 'active' : ''} onClick={() => { setView(key); setMobileMenuOpen(false); }}>
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        <div className={`mobile-sidebar-actions ${mobileMenuOpen ? 'open' : ''}`}>
          {user?.role === 'supreme' && <a className="public-link" href="/finanzas"><WalletCards size={17} />Centro financiero</a>}
          <a className="public-link" href="/verificar" target="_blank" rel="noreferrer">
            <Search size={17} />
            Verificar codigo
          </a>
          <button className="logout" onClick={onLogout}>
            <LogOut size={18} />
            Salir
          </button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div>
            <p>{currentEstablishment?.display_name || 'PROMOTERS'}</p>
            <h2>{nav.find(([key]) => key === view)?.[1]}</h2>
          </div>
          {canSwitchBusiness && (
            <label className="event-selector">
              Negocio
              <select value={selectedEstablishmentId} onChange={(e) => loadAll('', e.target.value)}>
                {data.establishments.map((establishment) => (
                  <option value={establishment.id} key={establishment.id}>
                    {establishment.display_name || establishment.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!isCommercialBusiness && !isProductionBusiness && !isClothingBusiness && !isTicketingBusiness && !isContentStudioBusiness && (
            <label className="event-selector">
              Evento
              <select value={selectedEventId} onChange={(e) => loadAll(e.target.value)}>
                {data.events.map((event) => (
                  <option value={event.id} key={event.id}>{event.name}</option>
                ))}
              </select>
            </label>
          )}
          {notice && <div className="alert success">{notice}</div>}
        </header>

        {loading ? (
          <div className="empty-state">Cargando informacion...</div>
        ) : (
          <>
            {view === 'establishments' && (
              <Establishments establishments={data.establishments} onRefresh={refresh} />
            )}
            {view === 'production' && isProductionBusiness && (
              <ProducalzaApp
                embedded
                establishmentId={selectedEstablishmentId}
                user={{ ...user, establishment_id: Number(selectedEstablishmentId), role: user.role === 'supreme' ? 'supreme' : 'admin' }}
              />
            )}
            {view === 'renji' && isClothingBusiness && (
              <RenjiApp
                embedded
                establishmentId={selectedEstablishmentId}
                user={{ ...user, establishment_id: Number(selectedEstablishmentId), role: user.role === 'supreme' ? 'supreme' : 'admin' }}
              />
            )}
            {view === 'ticketing' && isTicketingBusiness && (
              <ProTicketsApp
                embedded
                user={{ ...user, establishment_id: Number(selectedEstablishmentId) }}
              />
            )}
            {view === 'content-studio' && isContentStudioBusiness && (
              <ContentStudioApp
                embedded
                establishmentId={selectedEstablishmentId}
                user={{ ...user, establishment_id: Number(selectedEstablishmentId) }}
              />
            )}
            {view === 'dashboard' && !isProductionBusiness && !isClothingBusiness && !isTicketingBusiness && !isContentStudioBusiness && !isMarjorieBusiness && <Dashboard stats={data.dashboard} sales={data.sales} />}
            {view === 'marjorie-promoters' && isMarjorieBusiness && <MarjoriePromotersAdmin embedded />}
            {view === 'branches' && isCommercialBusiness && (
              <Branches branches={data.branches} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'events' && !isCommercialBusiness && (
              <Events events={data.events} selectedEventId={selectedEventId} establishmentId={selectedEstablishmentId} onSelect={(eventId) => loadAll(eventId)} onRefresh={refresh} />
            )}
            {view === 'promoters' && (
              <Promoters promoters={data.promoters} branches={data.branches} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'sales' && (
              <Sales promoters={data.promoters} sales={data.sales} locations={data.locations} levels={data.levels} eventId={selectedEventId} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'physical-tickets' && !isCommercialBusiness && (
              <PhysicalTickets
                locations={data.locations}
                initialReport={data.physicalTickets}
                eventId={selectedEventId}
                establishmentId={selectedEstablishmentId}
                onRefresh={refresh}
              />
            )}
            {view === 'event-box-office' && !isCommercialBusiness && (
              <EventBoxOffice
                locations={data.locations}
                eventId={selectedEventId}
                establishmentId={selectedEstablishmentId}
                onRefresh={refresh}
              />
            )}
            {view === 'complimentary-tickets' && !isCommercialBusiness && (
              <ComplimentaryTickets
                locations={data.locations}
                promoters={data.promoters}
                initialReport={data.complimentaryTickets}
                eventId={selectedEventId}
                establishmentId={selectedEstablishmentId}
                onRefresh={refresh}
              />
            )}
            {view === 'box-office-tickets' && !isCommercialBusiness && (
              <BoxOfficeTicketExchange
                locations={data.locations}
                initialReport={data.boxOfficeTickets}
                eventId={selectedEventId}
                establishmentId={selectedEstablishmentId}
                onRefresh={refresh}
              />
            )}
            {view === 'ranking' && <Ranking ranking={data.ranking} />}
            {view === 'withdrawals' && (
              <Withdrawals withdrawals={data.withdrawals} promoters={data.promoters} eventId={selectedEventId} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'settings' && (
              <Locations locations={data.locations} eventId={selectedEventId} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'levels' && (
              <Levels levels={data.levels} eventId={selectedEventId} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
            {view === 'banners' && (
              <Banners banners={data.banners} eventId={selectedEventId} establishmentId={selectedEstablishmentId} onRefresh={refresh} />
            )}
          </>
        )}
      </section>
    </main>
  );
}

function Dashboard({ stats, sales }) {
  const cards = [
    ['Promotores activos', stats.activePromoters, UsersRound],
    ['Total vendido', money(stats.totalSold), CircleDollarSign],
    ['Comisiones', money(stats.totalCommissions), WalletCards],
    ['Ventas del dia', money(stats.todaySales), CalendarDays]
  ];

  return (
    <div className="stack">
      <section className="metric-grid">
        {cards.map(([label, value, Icon]) => (
          <article className="metric-card" key={label}>
            <Icon size={22} />
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Ultimas ventas</h3>
        </div>
        <DataTable
          columns={['Pedido', 'Promotor', 'Cliente', 'Localidad', 'Total', 'Comision', 'Estado']}
          rows={sales.slice(0, 8).map((sale) => [
            saleOrderNumber(sale),
            sale.promoter_name,
            sale.customer,
            sale.location,
            money(sale.total),
            money(sale.commission),
            sale.deleted_at ? 'Eliminada' : paymentLabel(sale.payment_status)
          ])}
        />
      </section>
    </div>
  );
}

function Establishments({ establishments, onRefresh }) {
  const [form, setForm] = useState(emptyEstablishment);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  function edit(establishment) {
    setEditingId(establishment.id);
    setForm({
      name: establishment.name,
      display_name: establishment.display_name || establishment.name,
      business_type: establishment.business_type || 'event',
      module_type: establishment.module_type || 'promoters',
      code_prefix: establishment.code_prefix || '',
      theme: establishment.theme || '',
      logo_url: establishment.logo_url || '',
      admin_username: establishment.admin_username || '',
      admin_password: establishment.admin_password || '',
      admin_email: establishment.admin_email || '',
      status: establishment.status,
      promoter_sales_enabled: Boolean(establishment.promoter_sales_enabled)
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(editingId ? `/establishments/${editingId}` : '/establishments', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyEstablishment);
      setEditingId(null);
      onRefresh(editingId ? 'Negocio actualizado' : 'Negocio creado');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar negocio' : 'Nuevo negocio'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Nombre interno" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Input label="Nombre visible" value={form.display_name} onChange={(display_name) => setForm({ ...form, display_name })} />
          <Input label="Prefijo de usuarios" value={form.code_prefix} onChange={(code_prefix) => setForm({ ...form, code_prefix })} />
          <Input label="Tema visual" value={form.theme} onChange={(theme) => setForm({ ...form, theme })} />
          <Input label="Logo URL" value={form.logo_url} onChange={(logo_url) => setForm({ ...form, logo_url })} />
          <label>
            Modulo del negocio
            <select
              value={form.module_type}
              onChange={(e) => {
                const module_type = e.target.value;
                const isSpecialModule = ['production', 'clothing', 'ticketing', 'content_studio'].includes(module_type);
                setForm({
                  ...form,
                  module_type,
                  business_type: ['production', 'clothing', 'content_studio'].includes(module_type) ? 'commercial' : 'event',
                  promoter_sales_enabled: isSpecialModule ? false : form.promoter_sales_enabled
                });
              }}
            >
              <option value="promoters">Promotores, eventos o local comercial</option>
              <option value="production">Produccion y pedidos</option>
              <option value="clothing">Ropa, stock y envios</option>
              <option value="ticketing">Ticketera publica</option>
              <option value="content_studio">Creador de contenido con IA</option>
            </select>
          </label>
          <label>
            Tipo de negocio
            <select
              value={form.business_type}
              disabled={['production', 'clothing', 'ticketing', 'content_studio'].includes(form.module_type)}
              onChange={(e) => {
                const business_type = e.target.value;
                setForm({
                  ...form,
                  business_type,
                  promoter_sales_enabled: business_type === 'event' ? form.promoter_sales_enabled : false
                });
              }}
            >
              <option value="event">Evento o concierto</option>
              <option value="commercial">Local comercial</option>
            </select>
          </label>
          <Input label="Usuario administrador del negocio" value={form.admin_username} onChange={(admin_username) => setForm({ ...form, admin_username })} />
          <Input label="Contrasena administrador del negocio" value={form.admin_password} onChange={(admin_password) => setForm({ ...form, admin_password })} />
          <Input type="email" label="Correo para recuperar la contraseña" value={form.admin_email} onChange={(admin_email) => setForm({ ...form, admin_email })} />
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activo</option>
              <option value="inactive">Inactivo</option>
            </select>
          </label>
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={form.promoter_sales_enabled}
              disabled={form.business_type === 'commercial' || form.module_type !== 'promoters'}
              onChange={(e) => setForm({ ...form, promoter_sales_enabled: e.target.checked })}
            />
            {form.module_type === 'production'
              ? 'Produccion: usuarios, clientes y pedidos propios'
              : form.module_type === 'clothing'
                ? 'Ropa: clientes, prendas, inventario y guias'
                : form.module_type === 'ticketing'
                  ? 'Ticketera: eventos publicos, pagos y entradas digitales'
                  : form.module_type === 'content_studio'
                    ? 'Estudios Creativos: productos, referencias y contenido profesional con IA'
              : form.business_type === 'commercial'
                ? 'Local comercial: ventas solo por administrador'
                : 'Promotores pueden registrar ventas desde su cuenta'}
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Building2 size={18} />
            Guardar
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Negocios PROMOTERS</h3>
        </div>
        <div className="list">
          {establishments.map((establishment) => (
            <article className="person-row" key={establishment.id}>
              <div>
                <strong>{establishment.display_name || establishment.name}</strong>
                <span>{establishment.status === 'active' ? 'Activo' : 'Inactivo'} · {establishment.promoter_sales_enabled ? 'Promotores venden' : 'Ventas solo por admin'}</span>
                <small>{establishment.name} · Prefijo {establishment.code_prefix || 'PROMO'}</small>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => edit(establishment)}>Editar</button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function Branches({ branches, establishmentId, onRefresh }) {
  const [form, setForm] = useState(emptyBranch);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  function edit(branch) {
    setEditingId(branch.id);
    setForm({
      name: branch.name,
      address: branch.address || '',
      status: branch.status
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope(editingId ? `/branches/${editingId}` : '/branches', '', establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyBranch);
      setEditingId(null);
      onRefresh(editingId ? 'Sucursal actualizada' : 'Sucursal creada');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar sucursal' : 'Nueva sucursal'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Nombre de sucursal" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Input label="Direccion opcional" value={form.address} onChange={(address) => setForm({ ...form, address })} />
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activa</option>
              <option value="inactive">Inactiva</option>
            </select>
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Building2 size={18} />
            Guardar sucursal
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Sucursales</h3>
        </div>
        <div className="list">
          {branches.map((branch) => (
            <article className="person-row" key={branch.id}>
              <div>
                <strong>{branch.name}</strong>
                <span>{branch.status === 'active' ? 'Activa' : 'Inactiva'}</span>
                <small>{branch.address || 'Sin direccion'}</small>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => edit(branch)}>Editar</button>
              </div>
            </article>
          ))}
          {!branches.length && <div className="empty-state">Sin sucursales registradas</div>}
        </div>
      </section>
    </div>
  );
}

function Events({ events, selectedEventId, establishmentId, onSelect, onRefresh }) {
  const [form, setForm] = useState(emptyEvent);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  function edit(event) {
    setEditingId(event.id);
    setForm({
      name: event.name,
      description: event.description || '',
      status: event.status
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope(editingId ? `/events/${editingId}` : '/events', '', establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyEvent);
      setEditingId(null);
      onRefresh(editingId ? 'Evento actualizado' : 'Evento creado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function activate(eventId) {
    await api(withScope(`/events/${eventId}/active`, '', establishmentId), { method: 'PATCH' });
    await onSelect(String(eventId));
    onRefresh('Evento activo actualizado');
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar evento' : 'Nuevo evento'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Nombre del evento" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <label>
            Descripcion
            <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={4} />
          </label>
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activo</option>
              <option value="inactive">Inactivo</option>
            </select>
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <CalendarDays size={18} />
            {editingId ? 'Guardar' : 'Crear evento'}
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Eventos</h3>
        </div>
        <div className="list">
          {events.map((event) => (
            <article className="person-row" key={event.id}>
              <div>
                <strong>{event.name}</strong>
                <span>{event.status === 'active' ? 'Activo' : 'Inactivo'} · {event.is_active ? 'Evento visible para promotores' : 'No visible'}</span>
                <small>{event.description || 'Sin descripcion'}</small>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => onSelect(String(event.id))}>Seleccionar</button>
                <button className="ghost-button" onClick={() => edit(event)}>Editar</button>
                <button className="ghost-button" disabled={event.is_active || event.status !== 'active'} onClick={() => activate(event.id)}>
                  Activar
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function Promoters({ promoters, branches, establishmentId, onRefresh }) {
  const [form, setForm] = useState(emptyPromoter);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  async function pickPhoto(file) {
    setError('');
    try {
      const photo_url = await imageFileToDataUrl(file);
      setForm({ ...form, photo_url });
    } catch (err) {
      setError(err.message);
    }
  }

  function edit(promoter) {
    setEditingId(promoter.id);
    setForm({
      name: promoter.name,
      cedula: promoter.cedula,
      email: promoter.email || '',
      whatsapp: promoter.whatsapp,
      instagram: promoter.instagram || '',
      photo_url: promoter.photo_url || '',
      referral_code: promoter.referrer_code || '',
      branch_id: promoter.branch_id || '',
      code: promoter.code,
      username: promoter.username || promoter.code,
      password: promoter.password || promoter.cedula,
      status: promoter.status
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope(editingId ? `/promoters/${editingId}` : '/promoters', '', establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyPromoter);
      setEditingId(null);
      onRefresh(editingId ? 'Promotor actualizado' : 'Promotor creado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggle(promoter) {
    await api(withScope(`/promoters/${promoter.id}/status`, '', establishmentId), {
      method: 'PATCH',
      body: JSON.stringify({ status: promoter.status === 'active' ? 'inactive' : 'active' })
    });
    onRefresh('Estado actualizado');
  }

  async function toggleSelling(promoter) {
    await api(withScope(`/promoters/${promoter.id}/selling`, '', establishmentId), {
      method: 'PATCH',
      body: JSON.stringify({ can_sell: !promoter.can_sell })
    });
    onRefresh(promoter.can_sell ? 'Venta deshabilitada' : 'Venta habilitada');
  }

  async function updateManualPoints(promoter, value) {
    await api(withScope(`/promoters/${promoter.id}/manual-points`, '', establishmentId), {
      method: 'PATCH',
      body: JSON.stringify({ manual_points: value })
    });
    onRefresh('Puntos actualizados');
  }

  async function removePromoter(promoter) {
    const confirmed = window.confirm(`Seguro quieres eliminar la cuenta de ${promoter.name}? El promotor no podra ingresar ni vender, pero el historial se conserva.`);
    if (!confirmed) {
      return;
    }

    await api(withScope(`/promoters/${promoter.id}`, '', establishmentId), { method: 'DELETE' });
    onRefresh('Promotor eliminado');
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar promotor' : 'Nuevo promotor'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Nombre" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Input label="Cedula" value={form.cedula} onChange={(cedula) => setForm({ ...form, cedula })} />
          <Input type="email" label="Correo electronico" value={form.email} onChange={(email) => setForm({ ...form, email })} />
          <Input label="WhatsApp" value={form.whatsapp} onChange={(whatsapp) => setForm({ ...form, whatsapp })} />
          <Input label="Instagram" value={form.instagram} onChange={(instagram) => setForm({ ...form, instagram })} />
          <Input
            label="Referido por codigo de promotor"
            value={form.referral_code}
            onChange={(referral_code) => setForm({ ...form, referral_code })}
          />
          {!!branches.length && (
            <label>
              Sucursal
              <select value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                <option value="">Sin sucursal</option>
                {branches.map((branch) => (
                  <option value={branch.id} key={branch.id}>{branch.name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Foto de perfil opcional
            <input type="file" accept="image/*" onChange={(event) => pickPhoto(event.target.files?.[0])} />
          </label>
          {form.photo_url && (
            <div className="photo-preview">
              <img src={form.photo_url} alt="Vista previa" />
              <button type="button" className="ghost-button" onClick={() => setForm({ ...form, photo_url: '' })}>
                Quitar foto
              </button>
            </div>
          )}
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activo</option>
              <option value="inactive">Inactivo</option>
            </select>
          </label>
          {!editingId && (
            <div className="computed">
              <span>El codigo, usuario y contrasena se crean automaticamente.</span>
              <strong>La contrasena inicial sera la cedula.</strong>
            </div>
          )}
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Plus size={18} />
            {editingId ? 'Guardar' : 'Crear'}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-title">
          <h3>Promotores</h3>
        </div>
        <div className="list">
          {promoters.map((promoter) => (
            <article className="person-row" key={promoter.id}>
              <div>
                <strong>{promoter.name}</strong>
                <span>{promoter.code} · {promoter.whatsapp}</span>
                <small>{promoter.email || 'Sin correo registrado'}</small>
                <small>{promoter.photo_url ? 'Foto configurada' : 'Sin foto de perfil'}</small>
                {promoter.branch_name && <small>Sucursal: {promoter.branch_name}</small>}
                <small>Usuario: {promoter.username || promoter.code} · Clave: {promoter.password || promoter.cedula}</small>
                <small>{promoter.can_sell ? 'Puede vender' : 'Venta deshabilitada'} · {promoter.manual_points || 0} puntos manuales</small>
                <small>Referido por: {promoter.referrer_code ? `${promoter.referrer_code} - ${promoter.referrer_name}` : 'Sin referido'}</small>
                <small>Referidos logrados: {promoter.referral_count || 0} · {promoter.referral_points_earned || 0} puntos</small>
                <small>{promoter.instagram || 'Sin Instagram'} · {promoter.registered_at}</small>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => edit(promoter)}>Editar</button>
                <button className="danger-button" onClick={() => removePromoter(promoter)}>Eliminar</button>
                <button className="ghost-button" onClick={() => toggleSelling(promoter)}>
                  {promoter.can_sell ? 'Bloquear venta' : 'Habilitar venta'}
                </button>
                <input
                  className="points-input"
                  min="0"
                  type="number"
                  title="Puntos manuales"
                  defaultValue={promoter.manual_points || 0}
                  onBlur={(event) => updateManualPoints(promoter, event.target.value)}
                />
                <button className="icon-button" title="Cambiar estado" onClick={() => toggle(promoter)}>
                  {promoter.status === 'active' ? <ToggleRight /> : <ToggleLeft />}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function Sales({ promoters, sales, locations, levels, eventId, establishmentId, onRefresh }) {
  const [form, setForm] = useState(emptySale);
  const [promoterCode, setPromoterCode] = useState('');
  const [promoterFilter, setPromoterFilter] = useState('');
  const [error, setError] = useState('');
  const activePromoters = promoters.filter((promoter) => promoter.status === 'active');
  const filteredSales = promoterFilter ? sales.filter((sale) => String(sale.promoter_id) === String(promoterFilter)) : sales;
  const estimatedTotal = useMemo(() => Number(form.quantity || 0) * Number(form.unit_price || 0), [form]);
  const estimatedCommission = useMemo(
    () => estimateCommission(form, promoters, levels, form.promoter_id),
    [form, promoters, levels]
  );
  const activeLocations = locations.filter((location) => location.status === 'active');

  function selectByCode(value) {
    setPromoterCode(value);
    const lookup = value.replace(/[^a-z0-9]/gi, '').toUpperCase();
    const promoter = activePromoters.find((item) => item.code.replace(/[^a-z0-9]/gi, '').toUpperCase() === lookup);
    if (promoter) {
      setForm({ ...form, promoter_id: promoter.id });
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/sales', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptySale);
      setPromoterCode('');
      onRefresh('Venta registrada');
    } catch (err) {
      setError(err.message);
    }
  }

  async function confirmSale(saleId) {
    await api(withScope(`/sales/${saleId}/pay`, eventId, establishmentId), { method: 'PATCH' });
    onRefresh('Venta confirmada');
  }

  async function removeSale(sale) {
    const confirmed = window.confirm(
      `Seguro quieres eliminar la venta de ${sale.customer}? La venta quedara archivada y sus datos se conservaran en la base.`
    );
    if (!confirmed) {
      return;
    }

    await api(withScope(`/sales/${sale.id}`, eventId, establishmentId), { method: 'DELETE' });
    onRefresh('Venta archivada');
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>Registrar venta</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Promotor
            <select value={form.promoter_id} onChange={(e) => setForm({ ...form, promoter_id: e.target.value })}>
              <option value="">Seleccionar</option>
              {activePromoters.map((promoter) => (
                <option value={promoter.id} key={promoter.id}>{promoter.name} · {promoter.code}</option>
              ))}
            </select>
          </label>
          <Input label="Codigo de promotor" value={promoterCode} onChange={selectByCode} />
          <Input label="Cliente" value={form.customer} onChange={(customer) => setForm({ ...form, customer })} />
          <Input label="WhatsApp cliente" value={form.customer_whatsapp} onChange={(customer_whatsapp) => setForm({ ...form, customer_whatsapp })} />
          <label>
            Localidad
            <select
              value={form.location}
              onChange={(e) => {
                const selected = activeLocations.find((location) => location.name === e.target.value);
                setForm({ ...form, location: e.target.value, unit_price: selected ? selected.price : form.unit_price });
              }}
            >
              <option value="">Seleccionar</option>
              {activeLocations.map((location) => (
                <option value={location.name} key={location.id}>{location.name} · {money(location.price)}</option>
              ))}
            </select>
          </label>
          <Input type="number" label="Cantidad" value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />
          <Input type="number" label="Precio unitario" value={form.unit_price} onChange={(unit_price) => setForm({ ...form, unit_price })} />
          <Input type="date" label="Fecha" value={form.sale_date} onChange={(sale_date) => setForm({ ...form, sale_date })} />
          <label>
            Estado
            <select value={form.payment_status} onChange={(e) => setForm({ ...form, payment_status: e.target.value })}>
              <option value="pending">Por confirmar</option>
              <option value="paid">Confirmada por admin</option>
            </select>
          </label>
          <div className="computed">
            <span>Total {money(estimatedTotal)}</span>
            <strong>Comision {money(estimatedCommission)}</strong>
          </div>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Ticket size={18} />
            Registrar
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-title">
          <h3>Ventas</h3>
        </div>
        <label className="filter-control">
          Filtrar por promotor
          <select value={promoterFilter} onChange={(event) => setPromoterFilter(event.target.value)}>
            <option value="">Todos los promotores</option>
            {promoters.map((promoter) => (
              <option value={promoter.id} key={promoter.id}>{promoter.name} - {promoter.code}</option>
            ))}
          </select>
        </label>
        <DataTable
          columns={['Pedido', 'Promotor', 'Cliente', 'Localidad', 'Cantidad', 'Total', 'Comision', 'Estado', 'Acciones']}
          rows={filteredSales.map((sale) => [
            saleOrderNumber(sale),
            sale.promoter_name,
            sale.customer,
            sale.location,
            sale.quantity,
            money(sale.total),
            money(sale.commission),
            sale.deleted_at ? 'Eliminada' : paymentLabel(sale.payment_status),
            <div className="row-actions compact-actions">
              {!sale.deleted_at && sale.payment_status !== 'paid' && (
                <button className="ghost-button" onClick={() => confirmSale(sale.id)}>
                  <CheckCircle2 size={16} />
                  Confirmar
                </button>
              )}
              {sale.deleted_at ? (
                <small>Archivada: {sale.deleted_at}</small>
              ) : (
                <button className="danger-button" onClick={() => removeSale(sale)}>
                  Eliminar
                </button>
              )}
            </div>
          ])}
        />
      </section>
    </div>
  );
}

function PhysicalTickets({ locations, initialReport, eventId, establishmentId, onRefresh }) {
  const today = new Date().toISOString().slice(0, 10);
  const [reportDate, setReportDate] = useState(today);
  const [report, setReport] = useState(initialReport);
  const [saleForm, setSaleForm] = useState({
    sale_date: today,
    payment_method: 'cash',
    discount_value: '',
    notes: '',
    items: [{ ...emptyPhysicalSaleItem }]
  });
  const [stockForm, setStockForm] = useState({ entry_date: today, items: [{ ...emptyPhysicalStockItem }] });
  const [expenseForm, setExpenseForm] = useState({ expense_date: today, description: '', amount: '' });
  const [withdrawalForm, setWithdrawalForm] = useState({ withdrawal_date: today, quantity: 1, amount: '', notes: '' });
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [printMode, setPrintMode] = useState('');
  const [printReportData, setPrintReportData] = useState(null);
  const [printReportNote, setPrintReportNote] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [editingSaleId, setEditingSaleId] = useState(null);
  const [editingStockId, setEditingStockId] = useState(null);
  const [reportOptionsOpen, setReportOptionsOpen] = useState(false);
  const activeLocations = locations.filter((location) => location.status === 'active');
  const saleSubtotal = saleForm.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0), 0);
  const saleTotal = Math.max(0, saleSubtotal - Number(saleForm.discount_value || 0));
  const remainingTotal = (report?.inventory_by_location || []).reduce((sum, row) => sum + Number(row.remaining_quantity || 0), 0);
  const summaryTotals = report?.all_totals || report?.totals || {};
  const accumulatedCardTotal = (report?.all_sales || report?.sales || [])
    .filter((sale) => sale.payment_method === 'card')
    .reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cashAndCardTotal = Number(summaryTotals.cashBox || 0) + accumulatedCardTotal;
  const groupUrl = 'https://chat.whatsapp.com/KIp2zRsasGG1BM6e1mBQdA?s=cl&p=a&ilr=0&amv=3';

  useEffect(() => {
    setReport(initialReport);
  }, [initialReport]);

  async function fetchReportForDate(date = reportDate) {
    const query = new URLSearchParams({ date_from: date, date_to: date });
    return api(withScope(`/physical-tickets/report?${query.toString()}`, eventId, establishmentId));
  }

  async function loadReport(date = reportDate) {
    setError('');
    try {
      const nextReport = await fetchReportForDate(date);
      setReport(nextReport);
      setStatusMessage(`Reporte generado para ${date}`);
      setTimeout(() => setStatusMessage(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  function updateSaleItem(index, patch) {
    setSaleForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)
    }));
  }

  function selectLocation(index, value) {
    const selected = activeLocations.find((location) => location.name === value);
    updateSaleItem(index, { location: value, unit_price: selected ? selected.price : 0 });
  }

  function resetSaleForm(date = saleForm.sale_date) {
    setSaleForm({ sale_date: date, payment_method: 'cash', discount_value: '', notes: '', items: [{ ...emptyPhysicalSaleItem }] });
    setEditingSaleId(null);
  }

  function resetStockForm(date = stockForm.entry_date) {
    setStockForm({ entry_date: date, items: [{ ...emptyPhysicalStockItem }] });
    setEditingStockId(null);
  }

  function editSale(sale) {
    setEditingSaleId(sale.id);
    setSaleForm({
      sale_date: sale.sale_date,
      payment_method: sale.payment_method || 'cash',
      discount_value: sale.discount_value || '',
      notes: sale.notes || '',
      items: (sale.items || []).map((item) => ({
        location: item.location,
        quantity: item.quantity,
        unit_price: item.unit_price
      }))
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function editStock(entry) {
    setEditingStockId(entry.id);
    setStockForm({
      entry_date: entry.entry_date,
      items: [{
        location: entry.location,
        quantity: entry.quantity,
        notes: entry.notes || ''
      }]
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateStockItem(index, patch) {
    setStockForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)
    }));
  }

  async function submitSale(event) {
    event.preventDefault();
    setError('');
    try {
      const endpoint = editingSaleId ? `/physical-tickets/sales/${editingSaleId}` : '/physical-tickets/sales';
      await api(withScope(endpoint, eventId, establishmentId), {
        method: editingSaleId ? 'PUT' : 'POST',
        body: JSON.stringify(saleForm)
      });
      resetSaleForm(saleForm.sale_date);
      setReportDate(saleForm.sale_date);
      await loadReport(saleForm.sale_date);
      onRefresh(editingSaleId ? 'Venta fisica actualizada' : 'Venta fisica registrada');
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitStock(event) {
    event.preventDefault();
    setError('');
    try {
      const firstItem = stockForm.items[0] || {};
      const endpoint = editingStockId ? `/physical-tickets/stock/${editingStockId}` : '/physical-tickets/stock';
      const body = editingStockId ? { entry_date: stockForm.entry_date, ...firstItem } : stockForm;
      await api(withScope(endpoint, eventId, establishmentId), {
        method: editingStockId ? 'PUT' : 'POST',
        body: JSON.stringify(body)
      });
      resetStockForm(stockForm.entry_date);
      setReportDate(stockForm.entry_date);
      await loadReport(stockForm.entry_date);
      onRefresh(editingStockId ? 'Ingreso de entradas actualizado' : 'Ingreso de entradas registrado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteSale(sale) {
    if (!window.confirm(`Seguro quieres eliminar la venta ${sale.sale_number}? No se podra recuperar.`)) return;
    setError('');
    try {
      await api(withScope(`/physical-tickets/sales/${sale.id}`, eventId, establishmentId), { method: 'DELETE' });
      await loadReport(reportDate);
      onRefresh('Venta fisica eliminada');
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteStock(entry) {
    if (!window.confirm(`Seguro quieres eliminar el ingreso de ${entry.location}? No se podra recuperar.`)) return;
    setError('');
    try {
      await api(withScope(`/physical-tickets/stock/${entry.id}`, eventId, establishmentId), { method: 'DELETE' });
      await loadReport(reportDate);
      onRefresh('Ingreso de entradas eliminado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitExpense(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/physical-tickets/expenses', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(expenseForm)
      });
      setExpenseForm({ expense_date: expenseForm.expense_date, description: '', amount: '' });
      setReportDate(expenseForm.expense_date);
      await loadReport(expenseForm.expense_date);
      onRefresh('Gasto diario registrado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitWithdrawal(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/physical-tickets/withdrawals', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(withdrawalForm)
      });
      setWithdrawalForm({ withdrawal_date: withdrawalForm.withdrawal_date, quantity: 1, amount: '', notes: '' });
      setReportDate(withdrawalForm.withdrawal_date);
      await loadReport(withdrawalForm.withdrawal_date);
      onRefresh('Retiro de caja registrado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function shareReport() {
    const dailyReport = await fetchReportForDate(reportDate);
    setReport(dailyReport);
    const blob = await createPhysicalDailyReportImage(dailyReport, reportDate, reportNote);
    const filename = `Reporte entradas fisicas ${dailyReport?.date_from || reportDate}.png`;
    let copied = false;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        copied = true;
      }
    } catch {
      copied = false;
    }
    downloadBlob(blob, filename);
    setStatusMessage(copied ? 'Imagen copiada y descargada. Pegala en WhatsApp.' : 'Imagen descargada. Adjuntala en WhatsApp.');
    setTimeout(() => setStatusMessage(''), 4200);
    window.open(groupUrl, '_blank', 'noopener,noreferrer');
  }

  async function printReport(mode) {
    const dailyReport = await fetchReportForDate(reportDate);
    setReport(dailyReport);
    setPrintReportData(dailyReport);
    setPrintReportNote(mode === 'daily' ? reportNote : '');
    setPrintMode(mode);
    window.setTimeout(() => window.print(), 80);
    window.setTimeout(() => {
      setPrintMode('');
      setPrintReportData(null);
      setPrintReportNote('');
    }, 700);
  }

  return (
    <div className="stacked-layout physical-ticket-admin">
      {error && <div className="alert error">{error}</div>}
      {statusMessage && <div className="alert success">{statusMessage}</div>}
      <section className="panel">
        <div className="panel-title physical-report-header">
          <h3>Reporte entradas fisicas</h3>
          <button type="button" className="ghost-button physical-report-toggle" onClick={() => setReportOptionsOpen((open) => !open)}>
            <Settings size={17} />
            Opciones del reporte
          </button>
          <div className={`row-actions physical-report-toolbar ${reportOptionsOpen ? 'open' : ''}`}>
            <Input type="date" label="Fecha reporte" value={reportDate} onChange={(value) => setReportDate(value)} />
            <Input label="Observacion del reporte" value={reportNote} onChange={setReportNote} />
            <button className="ghost-button" onClick={() => loadReport(reportDate)}>Generar</button>
            <button className="ghost-button" onClick={() => printReport('daily')}>Imprimir diario</button>
            <button className="ghost-button" onClick={() => printReport('stock')}>Reporte ingreso de entradas</button>
            <button className="primary-button" onClick={shareReport}>Crear imagen y abrir WhatsApp</button>
            <button className="ghost-button physical-mobile-shortcut" onClick={() => document.getElementById('physical-sale-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ir a venta</button>
            <button className="ghost-button physical-mobile-shortcut" onClick={() => document.getElementById('physical-stock-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ir a ingresos</button>
            <button className="ghost-button physical-mobile-shortcut" onClick={() => document.getElementById('physical-daily-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Ir a detalle</button>
          </div>
        </div>
        <div className="stats-grid">
          <article><span>Entradas vendidas</span><strong>{summaryTotals.soldQuantity || 0}</strong></article>
          <article><span>Entradas faltantes</span><strong>{remainingTotal}</strong></article>
          <article><span>Subtotal</span><strong>{money(summaryTotals.subtotal)}</strong></article>
          <article><span>Descuentos</span><strong>{money(summaryTotals.discounts)}</strong></article>
          <article><span>Venta total</span><strong>{money(summaryTotals.total)}</strong></article>
          <article><span>Gastos</span><strong>{money(summaryTotals.expenses)}</strong></article>
          <article><span>Retiros</span><strong>{money(summaryTotals.withdrawals)}</strong></article>
          <article><span>Valor ingresado a caja</span><strong>{money(summaryTotals.cashIncome)}</strong></article>
          <article><span>Caja actual</span><strong>{money(summaryTotals.cashBox)}</strong></article>
          <article><span>Efectivo total (tarjeta + caja)</span><strong>{money(cashAndCardTotal)}</strong></article>
        </div>
      </section>

      <section className="panel physical-inventory-panel">
        <div className="panel-title"><h3>Entradas faltantes por localidad</h3></div>
        <div className="physical-inventory-grid">
          {(report?.inventory_by_location || []).map((row) => (
            <article key={row.location} className={Number(row.remaining_quantity || 0) <= 0 ? 'empty' : ''}>
              <strong>{row.location}</strong>
              <span>Ingresadas: {row.stock_quantity}</span>
              <span>Vendidas: {row.sold_quantity}</span>
              <b>Faltantes: {row.remaining_quantity}</b>
            </article>
          ))}
        </div>
      </section>

      <div className="two-column">
        <section className="panel" id="physical-sale-form">
          <div className="panel-title">
            <h3>{editingSaleId ? 'Editar venta fisica' : 'Registrar venta fisica'}</h3>
            {editingSaleId && <button type="button" className="ghost-button" onClick={() => resetSaleForm()}>Cancelar edicion</button>}
          </div>
          <form className="form-grid" onSubmit={submitSale}>
            <Input type="date" label="Fecha" value={saleForm.sale_date} onChange={(sale_date) => setSaleForm({ ...saleForm, sale_date })} />
            <label>Forma de pago
              <select value={saleForm.payment_method} onChange={(event) => setSaleForm({ ...saleForm, payment_method: event.target.value })}>
                {Object.entries(physicalPaymentLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
            <Input type="number" label="Descuento $" value={saleForm.discount_value} onChange={(discount_value) => setSaleForm({ ...saleForm, discount_value })} />
            <Input label="Observacion" value={saleForm.notes} onChange={(notes) => setSaleForm({ ...saleForm, notes })} />
            <div className="span-2 physical-items">
              {saleForm.items.map((item, index) => (
                <article key={index}>
                  <label>Localidad
                    <select value={item.location} onChange={(event) => selectLocation(index, event.target.value)}>
                      <option value="">Seleccionar</option>
                      {activeLocations.map((location) => <option value={location.name} key={location.id}>{location.name} - {money(location.price)}</option>)}
                    </select>
                  </label>
                  <Input type="number" label="Cantidad" value={item.quantity} onChange={(quantity) => updateSaleItem(index, { quantity })} />
                  <Input type="number" label="Precio" value={item.unit_price} onChange={(unit_price) => updateSaleItem(index, { unit_price })} />
                  <div className="computed"><span>Total linea</span><strong>{money(Number(item.quantity || 0) * Number(item.unit_price || 0))}</strong></div>
                  {saleForm.items.length > 1 && <button type="button" className="danger-button" onClick={() => setSaleForm({ ...saleForm, items: saleForm.items.filter((_, itemIndex) => itemIndex !== index) })}>Quitar</button>}
                </article>
              ))}
              <button type="button" className="ghost-button" onClick={() => setSaleForm({ ...saleForm, items: [...saleForm.items, { ...emptyPhysicalSaleItem }] })}>
                <Plus size={16} />Agregar mas entradas
              </button>
            </div>
            <div className="computed span-2"><span>Subtotal {money(saleSubtotal)}</span><strong>Total {money(saleTotal)}</strong></div>
            <button className="primary-button span-2" type="submit"><Ticket size={18} />{editingSaleId ? 'Guardar cambios de venta' : 'Registrar venta fisica'}</button>
          </form>
        </section>

        <section className="panel" id="physical-stock-form">
          <div className="panel-title">
            <h3>{editingStockId ? 'Editar ingreso de entradas' : 'Entradas ingresadas, gastos y retiros'}</h3>
            {editingStockId && <button type="button" className="ghost-button" onClick={() => resetStockForm()}>Cancelar edicion</button>}
          </div>
          <form className="form-grid" onSubmit={submitStock}>
            <Input type="date" label="Fecha ingreso" value={stockForm.entry_date} onChange={(entry_date) => setStockForm({ ...stockForm, entry_date })} />
            <div className="span-2 physical-items">
              {stockForm.items.map((item, index) => (
                <article key={index}>
                  <label>Localidad
                    <select value={item.location} onChange={(event) => updateStockItem(index, { location: event.target.value })}>
                      <option value="">Seleccionar</option>
                      {locations.map((location) => <option value={location.name} key={location.id}>{location.name}</option>)}
                    </select>
                  </label>
                  <Input type="number" label="Cantidad ingresada" value={item.quantity} onChange={(quantity) => updateStockItem(index, { quantity })} />
                  <Input label="Nota" value={item.notes} onChange={(notes) => updateStockItem(index, { notes })} />
                  {stockForm.items.length > 1 && <button type="button" className="danger-button" onClick={() => setStockForm({ ...stockForm, items: stockForm.items.filter((_, itemIndex) => itemIndex !== index) })}>Quitar</button>}
                </article>
              ))}
              {!editingStockId && (
                <button type="button" className="ghost-button" onClick={() => setStockForm({ ...stockForm, items: [...stockForm.items, { ...emptyPhysicalStockItem }] })}>
                  <Plus size={16} />Agregar otra localidad
                </button>
              )}
            </div>
            <button className="ghost-button span-2" type="submit">{editingStockId ? 'Guardar ingreso' : 'Registrar ingreso'}</button>
          </form>
          <form className="form-grid expense-form" onSubmit={submitExpense}>
            <Input type="date" label="Fecha gasto" value={expenseForm.expense_date} onChange={(expense_date) => setExpenseForm({ ...expenseForm, expense_date })} />
            <Input label="Detalle gasto" value={expenseForm.description} onChange={(description) => setExpenseForm({ ...expenseForm, description })} />
            <Input type="number" label="Valor gasto" value={expenseForm.amount} onChange={(amount) => setExpenseForm({ ...expenseForm, amount })} />
            <button className="ghost-button" type="submit">Registrar gasto</button>
          </form>
          <form className="form-grid expense-form" onSubmit={submitWithdrawal}>
            <Input type="date" label="Fecha retiro" value={withdrawalForm.withdrawal_date} onChange={(withdrawal_date) => setWithdrawalForm({ ...withdrawalForm, withdrawal_date })} />
            <Input type="number" label="Cantidad" value={withdrawalForm.quantity} onChange={(quantity) => setWithdrawalForm({ ...withdrawalForm, quantity })} />
            <Input type="number" label="Valor" value={withdrawalForm.amount} onChange={(amount) => setWithdrawalForm({ ...withdrawalForm, amount })} />
            <Input label="Observacion retiro" value={withdrawalForm.notes} onChange={(notes) => setWithdrawalForm({ ...withdrawalForm, notes })} />
            <button className="ghost-button span-2" type="submit">Registrar retiro de caja</button>
          </form>
        </section>
      </div>

      <section className="panel physical-report-print" id="physical-daily-detail">
        <div className="panel-title"><h3>Detalle de ventas</h3></div>
        <DataTable
          columns={['Venta', 'Fecha', 'Pago', 'Entradas', 'Subtotal', 'Descuento', 'Total', 'Acciones']}
          rows={(report?.all_sales || report?.sales || []).map((sale) => [
            sale.sale_number,
            sale.sale_date,
            physicalPaymentLabels[sale.payment_method],
            sale.items.map((item) => `${item.location} x${item.quantity}`).join(', '),
            money(sale.subtotal),
            money(sale.discount_value),
            money(sale.total),
            <div className="row-actions compact-actions">
              <button className="ghost-button" onClick={() => editSale(sale)}>Editar</button>
              <button className="danger-button" onClick={() => deleteSale(sale)}>Eliminar</button>
            </div>
          ])}
        />
        <div className="report-columns">
          <DataTable columns={['Localidad', 'Vendido', 'Total']} rows={(report?.by_location || []).map((row) => [row.location, row.quantity, money(row.total)])} />
          <DataTable columns={['Gasto', 'Fecha', 'Valor']} rows={(report?.all_expenses || report?.expenses || []).map((row) => [row.description, row.expense_date, money(row.amount)])} />
          <DataTable columns={['Fecha', 'Cantidad', 'Valor', 'Total', 'Observacion']} rows={(report?.all_withdrawals || report?.withdrawals || []).map((row) => [row.withdrawal_date, row.quantity, money(row.amount), money(row.total), row.notes || '-'])} />
        </div>
      </section>
      <section className="panel">
        <div className="panel-title"><h3>Ingresos de entradas</h3></div>
        <DataTable
          columns={['Fecha', 'Localidad', 'Cantidad', 'Nota', 'Acciones']}
          rows={(report?.all_stock_entries || report?.stock_entries || []).map((row) => [
            row.entry_date,
            row.location,
            row.quantity,
            row.notes || '-',
            <div className="row-actions compact-actions">
              <button className="ghost-button" onClick={() => editStock(row)}>Editar</button>
              <button className="danger-button" onClick={() => deleteStock(row)}>Eliminar</button>
            </div>
          ])}
        />
      </section>
      {printMode && (
        <section className="physical-print-root">
          {printMode === 'daily' ? (
            <PhysicalDailyPrint report={printReportData || report} reportDate={reportDate} reportNote={printReportNote} />
          ) : (
            <PhysicalStockPrint report={printReportData || report} reportDate={reportDate} />
          )}
        </section>
      )}
    </div>
  );
}

function EventBoxOffice({ locations, eventId, establishmentId, onRefresh }) {
  const today = new Date().toISOString().slice(0, 10);
  const [reportDate, setReportDate] = useState(today);
  const [report, setReport] = useState(null);
  const [saleForm, setSaleForm] = useState(emptyEventBoxOfficeSale);
  const [expenseForm, setExpenseForm] = useState(emptyEventBoxOfficeExpense);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const activeLocations = locations.filter((location) => location.status === 'active');
  const inventory = report?.inventory_by_location || [];
  const totals = report?.all_totals || report?.totals || {};
  const selectedInventory = inventory.find((row) => row.location === saleForm.location);
  const selectedPrice = saleForm.unit_price === '' ? (selectedInventory?.unit_price || 0) : Number(saleForm.unit_price || 0);
  const saleTotal = Number(saleForm.quantity || 0) * Number(selectedPrice || 0);

  useEffect(() => {
    if (eventId && establishmentId) {
      loadReport(reportDate);
    }
  }, [eventId, establishmentId]);

  async function loadReport(date = reportDate) {
    setError('');
    try {
      const query = new URLSearchParams({ date_from: date, date_to: date });
      const nextReport = await api(withScope(`/event-box-office/report?${query.toString()}`, eventId, establishmentId));
      setReport(nextReport);
      setReportDate(date);
    } catch (err) {
      setError(err.message);
    }
  }

  async function generateReportImage() {
    setError('');
    try {
      const query = new URLSearchParams({ date_from: reportDate, date_to: reportDate });
      const nextReport = await api(withScope(`/event-box-office/report?${query.toString()}`, eventId, establishmentId));
      setReport(nextReport);
      const blob = await createEventBoxOfficeReportImage(nextReport, reportDate);
      downloadBlob(blob, `Reporte boleteria evento ${nextReport?.date_from || reportDate}.png`);
      setStatusMessage('Imagen del reporte descargada');
      setTimeout(() => setStatusMessage(''), 3200);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitSale(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/event-box-office/sales', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(saleForm)
      });
      setSaleForm({ ...emptyEventBoxOfficeSale, sale_date: saleForm.sale_date });
      await loadReport(saleForm.sale_date);
      setStatusMessage('Venta registrada en boleteria evento');
      setTimeout(() => setStatusMessage(''), 2400);
      onRefresh('Venta de boleteria evento registrada');
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteSale(sale) {
    if (!window.confirm(`Seguro quieres eliminar la venta ${sale.sale_number}?`)) return;
    setError('');
    try {
      await api(withScope(`/event-box-office/sales/${sale.id}`, eventId, establishmentId), { method: 'DELETE' });
      await loadReport(reportDate);
      setStatusMessage('Venta eliminada');
      setTimeout(() => setStatusMessage(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitExpense(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/event-box-office/expenses', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(expenseForm)
      });
      setExpenseForm({ expense_date: expenseForm.expense_date, description: '', amount: '' });
      await loadReport(expenseForm.expense_date);
      setStatusMessage('Gasto registrado y descontado de caja');
      setTimeout(() => setStatusMessage(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteExpense(expense) {
    if (!window.confirm(`Seguro quieres eliminar el gasto "${expense.description}"?`)) return;
    setError('');
    try {
      await api(withScope(`/event-box-office/expenses/${expense.id}`, eventId, establishmentId), { method: 'DELETE' });
      await loadReport(reportDate);
      setStatusMessage('Gasto eliminado');
      setTimeout(() => setStatusMessage(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="stacked-layout physical-ticket-admin event-box-office-admin">
      {error && <div className="alert error">{error}</div>}
      {statusMessage && <div className="alert success">{statusMessage}</div>}

      <section className="panel event-box-office-hero">
        <div className="panel-title physical-report-header">
          <div>
            <span className="section-eyebrow">GEMASHOW</span>
            <h3>Boleteria evento</h3>
            <p>Stock separado del punto fisico. Venta rapida por localidad, cantidad y fecha.</p>
          </div>
          <div className="row-actions physical-report-toolbar open">
            <Input type="date" label="Fecha reporte" value={reportDate} onChange={setReportDate} />
            <button className="ghost-button" type="button" onClick={() => loadReport(reportDate)}>Actualizar</button>
            <button className="primary-button" type="button" onClick={generateReportImage}>Generar reporte</button>
          </div>
        </div>
        <div className="stats-grid event-box-office-stats">
          <article><span>Stock total</span><strong>{totals.stockQuantity || 0}</strong></article>
          <article><span>Vendidas</span><strong>{totals.soldQuantity || 0}</strong></article>
          <article><span>Canjeadas online</span><strong>{totals.exchangedQuantity || 0}</strong></article>
          <article><span>Faltantes</span><strong>{totals.remainingQuantity || 0}</strong></article>
          <article><span>Total vendido</span><strong>{money(totals.total)}</strong></article>
          <article><span>Gastos</span><strong>{money(totals.expenses)}</strong></article>
          <article><span>Caja inicial</span><strong>{money(totals.cashStart)}</strong></article>
          <article><span>Caja actual</span><strong>{money(totals.cashBox)}</strong></article>
        </div>
      </section>

      <section className="panel physical-inventory-panel event-box-office-inventory">
        <div className="panel-title"><h3>Stock boleteria evento</h3></div>
        <div className="physical-inventory-grid">
          {inventory.map((row) => (
            <article key={row.location} className={Number(row.remaining_quantity || 0) <= 0 ? 'empty' : ''}>
              <strong>{row.location}</strong>
              <span>Precio: {money(row.unit_price)}</span>
              <span>Ingresadas: {row.stock_quantity}</span>
              <span>Vendidas: {row.sold_quantity}</span>
              <span>Canjeadas: {row.exchanged_quantity}</span>
              <b>Faltantes: {row.remaining_quantity}</b>
            </article>
          ))}
        </div>
      </section>

      <section className="panel event-box-office-sale">
        <div className="panel-title"><h3>Registrar venta boleteria</h3></div>
        <form className="form-grid event-box-office-form" onSubmit={submitSale}>
          <Input type="date" label="Fecha" value={saleForm.sale_date} onChange={(sale_date) => setSaleForm({ ...saleForm, sale_date })} />
          <label>Localidad
            <select value={saleForm.location} onChange={(event) => {
              const nextLocation = event.target.value;
              const row = inventory.find((item) => item.location === nextLocation);
              setSaleForm({ ...saleForm, location: nextLocation, unit_price: row?.unit_price || '' });
            }} required>
              <option value="">Seleccionar</option>
              {activeLocations.map((location) => {
                const row = inventory.find((item) => item.location === location.name);
                return <option value={location.name} key={location.id}>{location.name} - {money(row?.unit_price || 0)}</option>;
              })}
            </select>
          </label>
          <Input type="number" label="Cantidad" value={saleForm.quantity} onChange={(quantity) => setSaleForm({ ...saleForm, quantity })} />
          <Input type="number" label="Precio" value={saleForm.unit_price} onChange={(unit_price) => setSaleForm({ ...saleForm, unit_price })} />
          <div className="computed span-2"><span>Total venta</span><strong>{money(saleTotal)}</strong></div>
          <button className="primary-button span-2" type="submit"><Ticket size={18} />Registrar venta</button>
        </form>
      </section>

      <section className="panel event-box-office-expenses">
        <div className="panel-title"><h3>Gastos de boleteria evento</h3></div>
        <form className="form-grid event-box-office-form" onSubmit={submitExpense}>
          <Input type="date" label="Fecha gasto" value={expenseForm.expense_date} onChange={(expense_date) => setExpenseForm({ ...expenseForm, expense_date })} />
          <Input label="Detalle gasto" value={expenseForm.description} onChange={(description) => setExpenseForm({ ...expenseForm, description })} />
          <Input type="number" label="Valor gasto" value={expenseForm.amount} onChange={(amount) => setExpenseForm({ ...expenseForm, amount })} />
          <button className="secondary-button" type="submit"><CircleDollarSign size={18} />Registrar gasto</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-title"><h3>Ventas registradas</h3></div>
        <DataTable
          columns={['Venta', 'Fecha', 'Localidad', 'Cantidad', 'Precio', 'Total', 'Acciones']}
          rows={(report?.all_sales || report?.sales || []).map((sale) => [
            sale.sale_number,
            sale.sale_date,
            sale.location,
            sale.quantity,
            money(sale.unit_price),
            money(sale.total),
            <button className="danger-button" onClick={() => deleteSale(sale)}>Eliminar</button>
          ])}
        />
      </section>

      <section className="panel">
        <div className="panel-title"><h3>Gastos registrados</h3></div>
        <DataTable
          columns={['Fecha', 'Detalle', 'Valor', 'Acciones']}
          rows={(report?.all_expenses || report?.expenses || []).map((expense) => [
            expense.expense_date,
            expense.description,
            money(expense.amount),
            <button className="danger-button" onClick={() => deleteExpense(expense)}>Eliminar</button>
          ])}
        />
      </section>
    </div>
  );
}

function BoxOfficeTicketExchange({ locations, initialReport, eventId, establishmentId, onRefresh }) {
  const [report, setReport] = useState(initialReport);
  const [form, setForm] = useState(emptyBoxOfficeExchange);
  const [editingId, setEditingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const activeLocations = locations.filter((location) => location.status === 'active');
  const totals = report?.totals || {};

  useEffect(() => {
    if (initialReport) {
      setReport(initialReport);
    }
  }, [initialReport]);

  useEffect(() => {
    if (eventId && establishmentId) {
      loadExchangeList('');
    }
  }, [eventId, establishmentId]);

  async function loadExchangeList(search = searchTerm, message = '') {
    setError('');
    setLoadingList(true);
    try {
      const query = new URLSearchParams();
      if (search.trim()) {
        query.set('search', search.trim());
      }
      const nextReport = await api(withScope(`/box-office-ticket-exchanges${query.toString() ? `?${query.toString()}` : ''}`, eventId, establishmentId));
      setReport(nextReport);
      if (message) {
        setStatusMessage(message);
        setTimeout(() => setStatusMessage(''), 2400);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingList(false);
    }
  }

  async function submitExchange(event) {
    event.preventDefault();
    setError('');
    try {
      const endpoint = editingId ? `/box-office-ticket-exchanges/${editingId}` : '/box-office-ticket-exchanges';
      const wasEditing = Boolean(editingId);
      await api(withScope(endpoint, eventId, establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm({ ...emptyBoxOfficeExchange, registered_date: form.registered_date });
      setEditingId(null);
      setFormOpen(false);
      setSearchTerm('');
      await loadExchangeList('', wasEditing ? 'Registro actualizado' : 'Registro agregado a canje de boleteria');
      onRefresh(wasEditing ? 'Registro de boleteria actualizado' : 'Registro de boleteria creado');
    } catch (err) {
      setError(err.message);
    }
  }

  function editExchange(row) {
    setEditingId(row.id);
    setFormOpen(true);
    setForm({
      registered_date: row.registered_date || new Date().toISOString().slice(0, 10),
      recipient_name: row.recipient_name || '',
      recipient_cedula: row.recipient_cedula || '',
      location: row.location || '',
      quantity: row.quantity || 1,
      notes: row.notes || ''
    });
    document.getElementById('box-office-exchange-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function toggleExchangeStatus(row) {
    setError('');
    try {
      const nextStatus = row.status === 'exchanged' ? 'pending' : 'exchanged';
      await api(withScope(`/box-office-ticket-exchanges/${row.id}/status`, eventId, establishmentId), {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      await loadExchangeList(searchTerm, nextStatus === 'exchanged' ? 'Entrada marcada como canjeada' : 'Entrada regresada a pendiente');
      onRefresh(nextStatus === 'exchanged' ? 'Canje boleteria marcado' : 'Canje boleteria pendiente');
    } catch (err) {
      setError(err.message);
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      reader.readAsDataURL(file);
    });
  }

  async function importTicketFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setImportingFile(true);
    try {
      const fileData = await readFileAsDataUrl(file);
      const result = await api(withScope('/box-office-ticket-exchanges/import', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify({ file_name: file.name, file_data: fileData })
      });
      setReport(result.report);
      setSearchTerm('');
      setStatusMessage(`PDF importado: ${result.inserted} nuevos, ${result.skipped || 0} repetidos omitidos`);
      setTimeout(() => setStatusMessage(''), 4200);
      onRefresh('Lista de boleteria importada');
    } catch (err) {
      setError(err.message);
    } finally {
      setImportingFile(false);
    }
  }

  async function generateExchangeReportImage() {
    setError('');
    try {
      const nextReport = await api(withScope('/box-office-ticket-exchanges', eventId, establishmentId));
      setReport(nextReport);
      setSearchTerm('');
      const blob = await createBoxOfficeTicketExchangeReportImage(nextReport);
      downloadBlob(blob, `Reporte canje boleteria ${new Date().toISOString().slice(0, 10)}.png`);
      setStatusMessage('Imagen del reporte de canje descargada');
      setTimeout(() => setStatusMessage(''), 3200);
    } catch (err) {
      setError(err.message);
    }
  }

  function clearForm() {
    setEditingId(null);
    setForm(emptyBoxOfficeExchange);
    setFormOpen(false);
  }

  return (
    <div className="stacked-layout physical-ticket-admin box-office-ticket-admin">
      {error && <div className="alert error">{error}</div>}
      {statusMessage && <div className="alert success">{statusMessage}</div>}

      <section className="panel box-office-hero">
        <div className="panel-title physical-report-header">
          <div>
            <span className="section-eyebrow">GEMASHOW</span>
            <h3>Canje de entradas boleteria</h3>
            <p>Controla las personas que compraron online y vienen a retirar sus entradas.</p>
          </div>
          <div className="row-actions physical-report-toolbar open">
            <Input label="Buscar nombre, cedula o localidad" value={searchTerm} onChange={setSearchTerm} />
            <button className="ghost-button" type="button" onClick={() => loadExchangeList(searchTerm)}>Buscar</button>
            <button className="ghost-button" type="button" onClick={() => { setSearchTerm(''); loadExchangeList(''); }}>Ver todos</button>
            <button className="ghost-button" type="button" onClick={generateExchangeReportImage}>Reporte canjes</button>
            <button className="primary-button" type="button" onClick={() => { clearForm(); setFormOpen(true); document.getElementById('box-office-exchange-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <Plus size={16} />Agregar registro
            </button>
            <label className="ghost-button box-office-upload-button">
              {importingFile ? 'Importando...' : 'Subir PDF'}
              <input type="file" accept="application/pdf,.pdf" onChange={importTicketFile} disabled={importingFile} />
            </label>
          </div>
        </div>
        <div className="stats-grid box-office-stats">
          <article><span>Entradas en lista</span><strong>{totals.quantity || 0}</strong></article>
          <article><span>Pendientes</span><strong>{totals.pending || 0}</strong></article>
          <article><span>Canjeadas</span><strong>{totals.exchanged || 0}</strong></article>
          <article><span>Cortesia</span><strong>{totals.courtesy || 0}</strong></article>
          <article><span>Ticketmas</span><strong>{totals.ticketmas || 0}</strong></article>
          <article><span>Personas registradas</span><strong>{totals.records || 0}</strong></article>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title"><h3>Resumen por localidad</h3></div>
        <div className="physical-inventory-grid box-office-location-grid">
          {(report?.by_location || []).length ? report.by_location.map((row) => (
            <article key={row.location} className={Number(row.pending || 0) <= 0 ? 'empty' : ''}>
              <strong>{row.location}</strong>
              <span>Total lista: {row.quantity}</span>
              <span>Canjeadas: {row.exchanged}</span>
              <b>Pendientes: {row.pending}</b>
            </article>
          )) : <article className="empty"><strong>Sin registros</strong><span>Aun no hay entradas para canje de boleteria.</span></article>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-title"><h3>Cortesias y Ticketmas</h3></div>
        <div className="box-office-source-grid">
          {['courtesy', 'ticketmas'].map((sourceType) => {
            const label = sourceType === 'ticketmas' ? 'TICKETMAS' : 'CORTESIA';
            const rows = (report?.exchanges || []).filter((row) => (row.source_type || 'courtesy') === sourceType);
            const exchanged = rows.filter((row) => row.status === 'exchanged').reduce((sum, row) => sum + Number(row.quantity || 0), 0);
            const pending = rows.filter((row) => row.status !== 'exchanged').reduce((sum, row) => sum + Number(row.quantity || 0), 0);
            return (
              <article key={sourceType} className={sourceType === 'ticketmas' ? 'ticketmas' : 'courtesy'}>
                <strong>{label}</strong>
                <span>Canjeadas: {exchanged}</span>
                <span>No canjeadas: {pending}</span>
                <b>Total: {exchanged + pending}</b>
              </article>
            );
          })}
        </div>
      </section>

      <section className="panel box-office-list-panel">
        <div className="panel-title">
          <h3>Lista de canje</h3>
          {loadingList && <span className="section-eyebrow">Cargando...</span>}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Codigo</th>
                <th>Nombre</th>
                <th>Cedula / Token</th>
                <th>Localidad</th>
                <th>Cantidad</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(report?.exchanges || []).length ? report.exchanges.map((row) => (
                <tr key={row.id} className={row.status === 'exchanged' ? 'box-office-row-done' : ''}>
                  <td>{row.exchange_number || `BOL-${row.id}`}</td>
                  <td><strong>{row.recipient_name}</strong><small>{row.notes || 'Sin observacion'}</small></td>
                  <td>
                    <strong>{row.recipient_cedula}</strong>
                    {row.buyer_email && <small>{row.buyer_email}</small>}
                    {row.ticket_token && row.ticket_token !== row.recipient_cedula && <small>Token: {row.ticket_token}</small>}
                  </td>
                  <td>{row.location}</td>
                  <td>{row.quantity}</td>
                  <td><span className={`status-pill ${row.source_type === 'ticketmas' ? 'ticketmas' : 'courtesy'}`}>{row.source_type === 'ticketmas' ? 'TICKETMAS' : 'CORTESIA'}</span></td>
                  <td>
                    <span className={`status-pill ${row.status === 'exchanged' ? 'paid' : 'pending'}`}>
                      {row.status === 'exchanged' ? 'Canjeado' : 'Pendiente'}
                    </span>
                    {row.exchanged_at && <small>{row.exchanged_at}</small>}
                  </td>
                  <td>
                    <div className="row-actions">
                      <button className={row.status === 'exchanged' ? 'ghost-button' : 'primary-button'} type="button" onClick={() => toggleExchangeStatus(row)}>
                        <CheckCircle2 size={15} />{row.status === 'exchanged' ? 'Marcar pendiente' : 'Ya llego'}
                      </button>
                      <button className="ghost-button" type="button" onClick={() => editExchange(row)}>
                        <Edit3 size={15} />Editar
                      </button>
                    </div>
                  </td>
                </tr>
              )) : <tr><td colSpan="8">No hay registros con esa busqueda.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className={`panel box-office-form-panel ${formOpen ? 'open' : ''}`} id="box-office-exchange-form">
        <button className="box-office-form-toggle" type="button" onClick={() => setFormOpen((open) => !open)}>
          <span>{editingId ? 'Editar registro de boleteria' : 'Agregar persona a la lista'}</span>
          <ChevronDown className={formOpen ? 'rotated' : ''} size={18} />
        </button>
        {formOpen && (
          <form className="form-grid box-office-fast-form" onSubmit={submitExchange}>
            <Input type="date" label="Fecha registro" value={form.registered_date} onChange={(registered_date) => setForm({ ...form, registered_date })} />
            <Input label="Nombre" value={form.recipient_name} onChange={(recipient_name) => setForm({ ...form, recipient_name })} />
            <Input label="Cedula" value={form.recipient_cedula} onChange={(recipient_cedula) => setForm({ ...form, recipient_cedula })} />
            <label>Localidad
              <select value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} required>
                <option value="">Seleccionar</option>
                {activeLocations.map((location) => <option value={location.name} key={location.id}>{location.name}</option>)}
              </select>
            </label>
            <Input type="number" label="Cantidad" value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />
            <Input label="Observacion" value={form.notes} onChange={(notes) => setForm({ ...form, notes })} />
            <button className="primary-button span-2" type="submit">{editingId ? 'Guardar cambios' : 'Guardar en lista de canje'}</button>
            {editingId && <button className="ghost-button span-2" type="button" onClick={clearForm}>Cancelar edicion</button>}
          </form>
        )}
      </section>
    </div>
  );
}

function ComplimentaryTickets({ locations, promoters, initialReport, eventId, establishmentId, onRefresh }) {
  const today = new Date().toISOString().slice(0, 10);
  const [reportDate, setReportDate] = useState(today);
  const [report, setReport] = useState(initialReport);
  const [stockForm, setStockForm] = useState({ entry_date: today, items: [{ ...emptyComplimentaryStockItem }] });
  const [redemptionForm, setRedemptionForm] = useState({ ...emptyComplimentaryRedemption, redemption_date: today });
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [printReport, setPrintReport] = useState(null);
  const activeLocations = locations.filter((location) => location.status === 'active');
  const activePromoters = promoters.filter((promoter) => promoter.status === 'active');
  const summaryTotals = report?.all_totals || report?.totals || {};
  const remainingTotal = (report?.inventory_by_location || []).reduce((sum, row) => sum + Number(row.remaining_quantity || 0), 0);

  useEffect(() => {
    setReport(initialReport);
  }, [initialReport]);

  async function fetchReportForDate(date = reportDate) {
    const query = new URLSearchParams({ date_from: date, date_to: date });
    return api(withScope(`/complimentary-tickets/report?${query.toString()}`, eventId, establishmentId));
  }

  async function loadReport(date = reportDate) {
    setError('');
    try {
      const nextReport = await fetchReportForDate(date);
      setReport(nextReport);
      setStatusMessage(`Reporte de canje generado para ${date}`);
      setTimeout(() => setStatusMessage(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  function updateStockItem(index, patch) {
    setStockForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)
    }));
  }

  async function submitStock(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/complimentary-tickets/stock', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(stockForm)
      });
      setStockForm({ entry_date: stockForm.entry_date, items: [{ ...emptyComplimentaryStockItem }] });
      setReportDate(stockForm.entry_date);
      await loadReport(stockForm.entry_date);
      onRefresh('Entradas de cortesia ingresadas');
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitRedemption(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/complimentary-tickets/redemptions', eventId, establishmentId), {
        method: 'POST',
        body: JSON.stringify(redemptionForm)
      });
      setRedemptionForm({ ...emptyComplimentaryRedemption, redemption_date: redemptionForm.redemption_date });
      setReportDate(redemptionForm.redemption_date);
      await loadReport(redemptionForm.redemption_date);
      onRefresh('Canje de entradas registrado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function printCanjeReport() {
    const nextReport = await fetchReportForDate(reportDate);
    setReport(nextReport);
    setPrintReport(nextReport);
    window.setTimeout(() => window.print(), 80);
    window.setTimeout(() => setPrintReport(null), 700);
  }

  return (
    <div className="stacked-layout physical-ticket-admin complimentary-ticket-admin">
      {error && <div className="alert error">{error}</div>}
      {statusMessage && <div className="alert success">{statusMessage}</div>}

      <section className="panel complimentary-report-panel">
        <div className="panel-title physical-report-header">
          <h3>Reporte de canje de entradas</h3>
          <div className="row-actions physical-report-toolbar open">
            <Input type="date" label="Fecha reporte" value={reportDate} onChange={(value) => setReportDate(value)} />
            <button className="ghost-button" onClick={() => loadReport(reportDate)}>Generar</button>
            <button className="primary-button" onClick={printCanjeReport}>Imprimir reporte</button>
          </div>
        </div>
        <div className="stats-grid complimentary-stats">
          <article><span>Cortesias ingresadas</span><strong>{summaryTotals.stockQuantity || 0}</strong></article>
          <article><span>Cortesias canjeadas</span><strong>{summaryTotals.redeemedQuantity || 0}</strong></article>
          <article><span>Cortesias disponibles</span><strong>{remainingTotal}</strong></article>
        </div>
      </section>

      <section className="panel physical-inventory-panel complimentary-inventory-panel">
        <div className="panel-title"><h3>Entradas de cortesia disponibles por localidad</h3></div>
        <div className="physical-inventory-grid">
          {(report?.inventory_by_location || []).map((row) => (
            <article key={row.location} className={Number(row.remaining_quantity || 0) <= 0 ? 'empty' : ''}>
              <strong>{row.location}</strong>
              <span>Ingresadas: {row.stock_quantity}</span>
              <span>Canjeadas: {row.redeemed_quantity}</span>
              <b>Disponibles: {row.remaining_quantity}</b>
            </article>
          ))}
        </div>
      </section>

      <div className="two-column">
        <section className="panel">
          <div className="panel-title"><h3>Ingresar entradas de cortesia</h3></div>
          <form className="form-grid" onSubmit={submitStock}>
            <Input type="date" label="Fecha ingreso" value={stockForm.entry_date} onChange={(entry_date) => setStockForm({ ...stockForm, entry_date })} />
            <div className="span-2 physical-items">
              {stockForm.items.map((item, index) => (
                <article key={index}>
                  <label>Localidad
                    <select value={item.location} onChange={(event) => updateStockItem(index, { location: event.target.value })}>
                      <option value="">Seleccionar</option>
                      {locations.map((location) => <option value={location.name} key={location.id}>{location.name}</option>)}
                    </select>
                  </label>
                  <Input type="number" label="Cantidad" value={item.quantity} onChange={(quantity) => updateStockItem(index, { quantity })} />
                  <Input label="Nota" value={item.notes} onChange={(notes) => updateStockItem(index, { notes })} />
                  {stockForm.items.length > 1 && <button type="button" className="danger-button" onClick={() => setStockForm({ ...stockForm, items: stockForm.items.filter((_, itemIndex) => itemIndex !== index) })}>Quitar</button>}
                </article>
              ))}
              <button type="button" className="ghost-button" onClick={() => setStockForm({ ...stockForm, items: [...stockForm.items, { ...emptyComplimentaryStockItem }] })}>
                <Plus size={16} />Agregar otra localidad
              </button>
            </div>
            <button className="primary-button span-2" type="submit">Registrar cortesias</button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-title"><h3>Despacho / canje de entradas</h3></div>
          <form className="form-grid" onSubmit={submitRedemption}>
            <Input type="date" label="Fecha" value={redemptionForm.redemption_date} onChange={(redemption_date) => setRedemptionForm({ ...redemptionForm, redemption_date })} />
            <label>Promotor
              <select value={redemptionForm.promoter_id} onChange={(event) => setRedemptionForm({ ...redemptionForm, promoter_id: event.target.value })} required>
                <option value="">Seleccionar</option>
                {activePromoters.map((promoter) => <option value={promoter.id} key={promoter.id}>{promoter.name} - {promoter.code}</option>)}
              </select>
            </label>
            <Input label="Nombre" value={redemptionForm.recipient_name} onChange={(recipient_name) => setRedemptionForm({ ...redemptionForm, recipient_name })} />
            <Input label="Cedula" value={redemptionForm.recipient_cedula} onChange={(recipient_cedula) => setRedemptionForm({ ...redemptionForm, recipient_cedula })} />
            <label>Localidad
              <select value={redemptionForm.location} onChange={(event) => setRedemptionForm({ ...redemptionForm, location: event.target.value })} required>
                <option value="">Seleccionar</option>
                {activeLocations.map((location) => <option value={location.name} key={location.id}>{location.name}</option>)}
              </select>
            </label>
            <Input type="number" label="Cantidad" value={redemptionForm.quantity} onChange={(quantity) => setRedemptionForm({ ...redemptionForm, quantity })} />
            <button className="primary-button span-2" type="submit">Registrar canje</button>
          </form>
        </section>
      </div>

      <section className="panel complimentary-report-print">
        <div className="panel-title"><h3>Canjes registrados</h3></div>
        <DataTable
          columns={['Canje', 'Fecha', 'Promotor', 'Nombre', 'Cedula', 'Localidad', 'Cantidad']}
          rows={(report?.all_redemptions || report?.redemptions || []).map((row) => [
            row.redemption_number || `CAN-${row.id}`,
            row.redemption_date,
            row.promoter_name || '-',
            row.recipient_name,
            row.recipient_cedula,
            row.location,
            row.quantity
          ])}
        />
      </section>

      <section className="panel">
        <div className="panel-title"><h3>Ingresos de cortesias</h3></div>
        <DataTable
          columns={['Fecha', 'Localidad', 'Cantidad', 'Nota']}
          rows={(report?.all_entries || report?.entries || []).map((row) => [
            row.entry_date,
            row.location,
            row.quantity,
            row.notes || '-'
          ])}
        />
      </section>

      {printReport && (
        <section className="physical-print-root complimentary-print-root">
          <ComplimentaryTicketPrint report={printReport} reportDate={reportDate} />
        </section>
      )}
    </div>
  );
}

function ComplimentaryTicketPrint({ report, reportDate }) {
  const current = report || {};
  const totals = current.totals || {};
  const redemptions = current.redemptions || [];
  const byLocation = current.by_location || [];
  return (
    <article className="physical-print-page complimentary-print-page">
      <header>
        <div>
          <span>PROMOTERS / GEMASHOW</span>
          <h1>Reporte de canje de entradas</h1>
        </div>
        <strong>{current.date_from || reportDate}</strong>
      </header>
      <section className="physical-print-summary complimentary-print-summary">
        <div><span>Cortesias ingresadas</span><strong>{totals.stockQuantity || 0}</strong></div>
        <div><span>Cortesias canjeadas</span><strong>{totals.redeemedQuantity || 0}</strong></div>
        <div><span>Cortesias disponibles</span><strong>{totals.remainingQuantity || 0}</strong></div>
      </section>
      <div className="physical-print-grid">
        <section>
          <h2>Canjes del dia</h2>
          <table>
            <thead><tr><th>Canje</th><th>Promotor</th><th>Nombre</th><th>Cedula</th><th>Localidad</th><th>Cant.</th></tr></thead>
            <tbody>
              {redemptions.length ? redemptions.map((row) => (
                <tr key={row.id}>
                  <td>{row.redemption_number || `CAN-${row.id}`}</td>
                  <td>{row.promoter_name || '-'}</td>
                  <td>{row.recipient_name}</td>
                  <td>{row.recipient_cedula}</td>
                  <td>{row.location}</td>
                  <td>{row.quantity}</td>
                </tr>
              )) : <tr><td colSpan="6">Sin canjes registrados.</td></tr>}
            </tbody>
          </table>
        </section>
        <section>
          <h2>Resumen por localidad</h2>
          <table>
            <thead><tr><th>Localidad</th><th>Canjeadas</th></tr></thead>
            <tbody>
              {byLocation.length ? byLocation.map((row) => <tr key={row.location}><td>{row.location}</td><td>{row.quantity}</td></tr>) : <tr><td colSpan="2">Sin canjes.</td></tr>}
            </tbody>
          </table>
          <h2>Disponibles actuales</h2>
          <table>
            <thead><tr><th>Localidad</th><th>Ingresadas</th><th>Canjeadas</th><th>Disponibles</th></tr></thead>
            <tbody>
              {(current.inventory_by_location || []).map((row) => (
                <tr key={row.location}><td>{row.location}</td><td>{row.stock_quantity}</td><td>{row.redeemed_quantity}</td><td>{row.remaining_quantity}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </article>
  );
}

function PhysicalDailyPrint({ report, reportDate, reportNote = '' }) {
  const current = report || {};
  const totals = current.totals || {};
  const sales = current.sales || [];
  const byLocation = current.by_location || [];
  const byPayment = (current.by_payment || []).filter((row) => Number(row.quantity || 0) > 0 || Number(row.total || 0) > 0);
  const expenses = current.expenses || [];
  const withdrawals = current.withdrawals || [];
  const currentCashBox = current.all_totals?.cashBox ?? totals.cashBox;
  const cardBalanceTotal = (current.all_sales || current.sales || [])
    .filter((sale) => sale.payment_method === 'card')
    .reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cashAndCardTotal = Number(currentCashBox || 0) + cardBalanceTotal;
  const cleanReportNote = String(reportNote || '').trim();
  return (
    <article className="physical-print-page">
      <header>
        <div>
          <span>PROMOTERS / GEMASHOW</span>
          <h1>Reporte diario de entradas fisicas</h1>
        </div>
        <strong>{current.date_from || reportDate}</strong>
      </header>
      <section className="physical-print-summary">
        <div><span>Entradas vendidas</span><strong>{totals.soldQuantity || 0}</strong></div>
        <div><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>
        <div><span>Descuentos</span><strong>{money(totals.discounts)}</strong></div>
        <div><span>Venta total</span><strong>{money(totals.total)}</strong></div>
        <div><span>Gastos</span><strong>{money(totals.expenses)}</strong></div>
        <div><span>Retiros</span><strong>{money(totals.withdrawals)}</strong></div>
        <div><span>Caja actual</span><strong>{money(currentCashBox)}</strong></div>
        <div><span>Efectivo total (tarjeta + caja)</span><strong>{money(cashAndCardTotal)}</strong></div>
      </section>
      {cleanReportNote && (
        <section className="physical-print-note">
          <strong>Observacion del reporte:</strong> {cleanReportNote}
        </section>
      )}
      <div className="physical-print-grid">
        <section>
          <h2>Ventas</h2>
          <table>
            <thead><tr><th>Venta</th><th>Pago</th><th>Entradas</th><th>Total</th></tr></thead>
            <tbody>
              {sales.length ? sales.map((sale) => (
                <tr key={sale.id}>
                  <td>{sale.sale_number}</td>
                  <td>{physicalPaymentLabels[sale.payment_method]}</td>
                  <td>{sale.items.map((item) => `${item.location} x${item.quantity}`).join(', ')}</td>
                  <td>{money(sale.total)}</td>
                </tr>
              )) : <tr><td colSpan="4">Sin ventas registradas.</td></tr>}
            </tbody>
          </table>
        </section>
        <section>
          <h2>Resumen por localidad</h2>
          <table>
            <thead><tr><th>Localidad</th><th>Cantidad</th><th>Total</th></tr></thead>
            <tbody>
              {byLocation.length ? byLocation.map((row) => <tr key={row.location}><td>{row.location}</td><td>{row.quantity}</td><td>{money(row.total)}</td></tr>) : <tr><td colSpan="3">Sin ventas.</td></tr>}
            </tbody>
          </table>
          <h2>Formas de pago</h2>
          <table>
            <tbody>
              {byPayment.length ? byPayment.map((row) => <tr key={row.method}><td>{physicalPaymentLabels[row.method]}</td><td>{row.quantity}</td><td>{money(row.total)}</td></tr>) : <tr><td colSpan="3">Sin cobros.</td></tr>}
            </tbody>
          </table>
          <h2>Gastos del dia</h2>
          <table>
            <tbody>
              {expenses.length ? expenses.map((expense) => <tr key={expense.id}><td>{expense.description}</td><td>{money(expense.amount)}</td></tr>) : <tr><td colSpan="2">Sin gastos.</td></tr>}
            </tbody>
          </table>
          <h2>Retiros de caja</h2>
          <table>
            <thead><tr><th>Cantidad</th><th>Total</th><th>Observacion</th></tr></thead>
            <tbody>
              {withdrawals.length ? withdrawals.map((withdrawal) => <tr key={withdrawal.id}><td>{withdrawal.quantity} x {money(withdrawal.amount)}</td><td>{money(withdrawal.total)}</td><td>{withdrawal.notes || '-'}</td></tr>) : <tr><td colSpan="3">Sin retiros.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </article>
  );
}

function PhysicalStockPrint({ report, reportDate }) {
  const current = report || {};
  const stockEntries = current.stock_entries || [];
  const totals = current.totals || {};
  return (
    <article className="physical-print-page physical-stock-print-page">
      <header>
        <div>
          <span>PROMOTERS / GEMASHOW</span>
          <h1>Reporte ingreso de entradas</h1>
        </div>
        <strong>{current.date_from || reportDate}</strong>
      </header>
      <section className="physical-print-summary compact">
        <div><span>Total ingresado</span><strong>{totals.stockQuantity || 0}</strong></div>
      </section>
      <table>
        <thead><tr><th>Fecha</th><th>Localidad</th><th>Cantidad</th><th>Nota</th></tr></thead>
        <tbody>
          {stockEntries.length ? stockEntries.map((entry) => (
            <tr key={entry.id}>
              <td>{entry.entry_date}</td>
              <td>{entry.location}</td>
              <td>{entry.quantity}</td>
              <td>{entry.notes || '-'}</td>
            </tr>
          )) : <tr><td colSpan="4">Sin ingresos registrados.</td></tr>}
        </tbody>
      </table>
    </article>
  );
}

function Ranking({ ranking }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <h3>Ranking por total vendido</h3>
      </div>
      <div className="ranking-list">
        {ranking.map((row, index) => (
          <article className="ranking-row" key={row.id}>
            <strong>#{index + 1}</strong>
            <div>
              <h4>{row.name}</h4>
              <span>{row.code} · {row.sales_count} ventas</span>
            </div>
            <div>
              <b>{money(row.total_sold)}</b>
              <span>{money(row.total_commission)} comision</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Withdrawals({ withdrawals, promoters, eventId, establishmentId, onRefresh }) {
  const [promoterFilter, setPromoterFilter] = useState('');
  const filteredWithdrawals = promoterFilter
    ? withdrawals.filter((row) => String(row.promoter_id) === String(promoterFilter))
    : withdrawals;

  async function markPaid(withdrawalId) {
    const confirmed = window.confirm('Seguro quieres marcar este retiro como realizado? Se marcaran las comisiones del promotor como pagadas.');
    if (!confirmed) {
      return;
    }
    await api(withScope(`/withdrawals/${withdrawalId}/pay`, eventId, establishmentId), { method: 'PATCH' });
    onRefresh('Retiro marcado como realizado');
  }

  return (
    <section className="panel">
      <div className="panel-title">
        <h3>Solicitudes de retiro</h3>
      </div>
      <label className="filter-control">
        Filtrar por promotor
        <select value={promoterFilter} onChange={(event) => setPromoterFilter(event.target.value)}>
          <option value="">Todos los promotores</option>
          {promoters.map((promoter) => (
            <option value={promoter.id} key={promoter.id}>{promoter.name} - {promoter.code}</option>
          ))}
        </select>
      </label>
      <DataTable
        columns={['Promotor', 'Monto', 'Banco', 'Titular', 'Cuenta', 'Cedula', 'Estado', 'Accion']}
        rows={filteredWithdrawals.map((row) => [
          `${row.promoter_name} (${row.promoter_code})`,
          money(row.amount),
          row.bank,
          row.account_holder,
          row.account_number,
          row.cedula,
          row.status === 'paid' ? 'Realizado' : 'Pendiente',
          <button className="ghost-button" disabled={row.status === 'paid'} onClick={() => markPaid(row.id)}>
            <CheckCircle2 size={16} />
            Realizado
          </button>
        ])}
      />
    </section>
  );
}

function Locations({ locations, eventId, establishmentId, onRefresh }) {
  const [form, setForm] = useState(emptyLocation);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  function edit(location) {
    setEditingId(location.id);
    setForm({
      name: location.name,
      price: location.price,
      commission_type: location.commission_type || 'percent',
      commission_value: location.commission_value ?? 3,
      commission_min_quantity: location.commission_min_quantity || 1,
      level_points: location.level_points ?? 1,
      status: location.status
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope(editingId ? `/locations/${editingId}` : '/locations', eventId, establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyLocation);
      setEditingId(null);
      onRefresh(editingId ? 'Localidad actualizada' : 'Localidad creada');
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(location) {
    const confirmed = window.confirm(`Eliminar la localidad "${location.name}"?`);
    if (!confirmed) {
      return;
    }

    setError('');
    try {
      await api(withScope(`/locations/${location.id}`, eventId, establishmentId), { method: 'DELETE' });
      if (editingId === location.id) {
        setEditingId(null);
        setForm(emptyLocation);
      }
      onRefresh('Localidad eliminada');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar localidad' : 'Nueva localidad'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Localidad" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Input type="number" label="Precio" value={form.price} onChange={(price) => setForm({ ...form, price })} />
          <Input
            type="number"
            label="Puntos para nivel por entrada confirmada"
            value={form.level_points}
            onChange={(level_points) => setForm({ ...form, level_points })}
          />
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activa</option>
              <option value="inactive">Inactiva</option>
            </select>
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Plus size={18} />
            Guardar
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Localidades y precios</h3>
        </div>
        <div className="list">
          {locations.map((location) => (
            <article className="person-row" key={location.id}>
              <div>
                <strong>{location.name}</strong>
                <span>{money(location.price)} · {location.status === 'active' ? 'Activa' : 'Inactiva'}</span>
                <small>{location.level_points ?? 1} puntos de nivel por entrada confirmada</small>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => edit(location)}>Editar</button>
                <button className="danger-button" onClick={() => remove(location)}>Eliminar</button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function Levels({ levels, eventId, establishmentId, onRefresh }) {
  const [form, setForm] = useState(normalizeLevelForm(levels));
  const [error, setError] = useState('');

  useEffect(() => {
    setForm(normalizeLevelForm(levels));
  }, [levels]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope('/level-settings', eventId, establishmentId), {
        method: 'PUT',
        body: JSON.stringify(form)
      });
      onRefresh('Niveles actualizados');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="panel">
      <div className="panel-title">
        <h3>Niveles de promotores</h3>
      </div>
      <form className="form-grid level-grid" onSubmit={submit}>
        <Input type="number" label="Bronze desde puntos" value={form.bronze} onChange={(bronze) => setForm({ ...form, bronze })} />
        <Input type="number" label="Silver desde puntos" value={form.silver} onChange={(silver) => setForm({ ...form, silver })} />
        <Input type="number" label="Gold desde puntos" value={form.gold} onChange={(gold) => setForm({ ...form, gold })} />
        <Input type="number" label="Comision Bronze %" value={form.bronze_commission} onChange={(bronze_commission) => setForm({ ...form, bronze_commission })} />
        <Input type="number" label="Comision Silver %" value={form.silver_commission} onChange={(silver_commission) => setForm({ ...form, silver_commission })} />
        <Input type="number" label="Comision Gold %" value={form.gold_commission} onChange={(gold_commission) => setForm({ ...form, gold_commission })} />
        <Input
          type="number"
          label="Puntos por referido"
          value={form.referral_points}
          onChange={(referral_points) => setForm({ ...form, referral_points })}
        />
        <label>
          Beneficios Bronze
          <textarea
            value={form.bronze_benefits}
            onChange={(e) => setForm({ ...form, bronze_benefits: e.target.value })}
            rows={5}
            placeholder="Un beneficio por linea"
          />
        </label>
        <label>
          Beneficios Silver
          <textarea
            value={form.silver_benefits}
            onChange={(e) => setForm({ ...form, silver_benefits: e.target.value })}
            rows={5}
            placeholder="Un beneficio por linea"
          />
        </label>
        <label>
          Beneficios Gold
          <textarea
            value={form.gold_benefits}
            onChange={(e) => setForm({ ...form, gold_benefits: e.target.value })}
            rows={5}
            placeholder="Un beneficio por linea"
          />
        </label>
        {error && <div className="alert error">{error}</div>}
        <button className="primary-button" type="submit">
          <BadgeCheck size={18} />
          Guardar niveles
        </button>
      </form>
      <div className="level-preview">
        <article className="level-card bronze">
          <strong>Bronze</strong>
          <span>Desde {form.bronze} puntos</span>
          <span>{form.bronze_commission}% de comision</span>
          <ul>
            {benefitsText(form.bronze_benefits).split('\n').filter(Boolean).map((benefit) => <li key={benefit}>{benefit}</li>)}
          </ul>
        </article>
        <article className="level-card silver">
          <strong>Silver</strong>
          <span>Desde {form.silver} puntos</span>
          <span>{form.silver_commission}% de comision</span>
          <ul>
            {benefitsText(form.silver_benefits).split('\n').filter(Boolean).map((benefit) => <li key={benefit}>{benefit}</li>)}
          </ul>
        </article>
        <article className="level-card gold">
          <strong>Gold</strong>
          <span>Desde {form.gold} puntos</span>
          <span>{form.gold_commission}% de comision</span>
          <ul>
            {benefitsText(form.gold_benefits).split('\n').filter(Boolean).map((benefit) => <li key={benefit}>{benefit}</li>)}
          </ul>
        </article>
      </div>
    </section>
  );
}

function Banners({ banners, eventId, establishmentId, onRefresh }) {
  const [form, setForm] = useState(emptyBanner);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  async function pickBanner(file) {
    setError('');
    try {
      const image_url = await imageFileToDataUrl(file);
      setForm({ ...form, image_url });
    } catch (err) {
      setError(err.message);
    }
  }

  function edit(banner) {
    setEditingId(banner.id);
    setForm({
      image_url: banner.image_url,
      title: banner.title || '',
      sort_order: banner.sort_order || 0,
      status: banner.status
    });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await api(withScope(editingId ? `/event-banners/${editingId}` : '/event-banners', eventId, establishmentId), {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptyBanner);
      setEditingId(null);
      onRefresh(editingId ? 'Banner actualizado' : 'Banner creado');
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(banner) {
    const confirmed = window.confirm('Eliminar este banner?');
    if (!confirmed) {
      return;
    }

    await api(withScope(`/event-banners/${banner.id}`, eventId, establishmentId), { method: 'DELETE' });
    onRefresh('Banner eliminado');
  }

  return (
    <div className="two-column">
      <section className="panel">
        <div className="panel-title">
          <h3>{editingId ? 'Editar banner' : 'Nuevo banner'}</h3>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Foto del banner
            <input type="file" accept="image/*" onChange={(event) => pickBanner(event.target.files?.[0])} />
          </label>
          <Input label="Titulo opcional" value={form.title} onChange={(title) => setForm({ ...form, title })} />
          <Input type="number" label="Orden" value={form.sort_order} onChange={(sort_order) => setForm({ ...form, sort_order })} />
          <label>
            Estado
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Activo</option>
              <option value="inactive">Inactivo</option>
            </select>
          </label>
          {form.image_url && (
            <div className="banner-preview">
              <img src={form.image_url} alt="Vista previa del banner" />
              {form.title && <strong>{form.title}</strong>}
            </div>
          )}
          {error && <div className="alert error">{error}</div>}
          <button className="primary-button" type="submit">
            <Sparkles size={18} />
            Guardar banner
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-title">
          <h3>Banners del evento</h3>
        </div>
        <div className="banner-list">
          {banners.map((banner) => (
            <article className={`banner-admin-card ${banner.status}`} key={banner.id}>
              <img src={banner.image_url} alt={banner.title || 'Banner'} />
              <div>
                <strong>{banner.title || 'Banner sin titulo'}</strong>
                <span>{banner.status === 'active' ? 'Activo' : 'Inactivo'} · Orden {banner.sort_order || 0}</span>
              </div>
              <div className="row-actions">
                <button className="ghost-button" onClick={() => edit(banner)}>Editar</button>
                <button className="danger-button" onClick={() => remove(banner)}>Eliminar</button>
              </div>
            </article>
          ))}
          {!banners.length && <div className="empty-state">Sin banners para este evento</div>}
        </div>
      </section>
    </div>
  );
}

function PromoterBenefits({ level, brandName = 'PROMOTERS' }) {
  const catalog = levelCatalogFromProfile(level);
  const currentRank = levelOrder[level?.key || 'starter'] || 0;

  return (
    <section className="benefits-showcase">
      <div className="benefits-heading">
        <div>
          <span>Club de beneficios</span>
          <h3>Tu progreso {brandName}</h3>
        </div>
        <div className={`benefits-rank ${level?.key || 'starter'}`}>
          <Sparkles size={18} />
          {level?.name || 'Inicial'}
        </div>
      </div>
      <div className="benefits-grid">
        {catalog.map((item) => {
          const unlocked = currentRank >= (levelOrder[item.key] || 0);
          return (
            <article className={`benefit-tier ${item.key} ${unlocked ? 'unlocked' : 'locked'}`} key={item.key}>
              <div className="benefit-tier-top">
                <div>
                  <strong>{item.name}</strong>
                  <span>Desde {item.min} puntos</span>
                </div>
                <div className="benefit-icon">
                  {unlocked ? <BadgeCheck size={20} /> : <Lock size={20} />}
                </div>
              </div>
              <ul>
                {(item.benefits || []).map((benefit) => (
                  <li key={benefit}>
                    {unlocked ? <CheckCircle2 size={16} /> : <Lock size={15} />}
                    <span>{unlocked ? benefit : 'Beneficio bloqueado'}</span>
                  </li>
                ))}
              </ul>
              {!unlocked && <small>Sube de nivel para desbloquear estos beneficios.</small>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PromoterApp({ user, onLogout }) {
  const [sales, setSales] = useState([]);
  const [locations, setLocations] = useState([]);
  const [banners, setBanners] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [profile, setProfile] = useState(user);
  const [form, setForm] = useState(emptySale);
  const [profileForm, setProfileForm] = useState({ photo_url: '', code: user.code || '', whatsapp: user.whatsapp || '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [withdrawalForm, setWithdrawalForm] = useState(emptyWithdrawal);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [withdrawalError, setWithdrawalError] = useState('');
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [withdrawalPanelOpen, setWithdrawalPanelOpen] = useState(false);
  const [showCommission, setShowCommission] = useState(false);
  const canRegisterSales = Boolean(profile?.status === 'active' && profile?.establishment?.promoter_sales_enabled && profile?.can_sell);
  const activeLocations = locations.filter((location) => location.status === 'active');
  const estimatedTotal = useMemo(() => Number(form.quantity || 0) * Number(form.unit_price || 0), [form]);
  const confirmedCommission = useMemo(
    () => sales
      .filter((sale) => sale.payment_status === 'paid' && Number(sale.commission_paid || 0) === 0)
      .reduce((sum, sale) => sum + Number(sale.commission || 0), 0),
    [sales]
  );
  const brandName = profile?.establishment?.display_name || profile?.establishment?.name || 'PROMOTERS';

  async function loadData() {
    const [nextSales, nextLocations, nextProfile, nextBanners, nextWithdrawals] = await Promise.all([
      api('/promoter/sales'),
      api('/locations'),
      api('/promoter/me'),
      api('/promoter/banners'),
      api('/promoter/withdrawals')
    ]);
    setSales(nextSales);
    setLocations(nextLocations);
    setProfile(nextProfile);
    setBanners(nextBanners);
    setWithdrawals(nextWithdrawals);
    setProfileForm({ photo_url: nextProfile.photo_url || '', code: nextProfile.code || '', whatsapp: nextProfile.whatsapp || '' });
  }

  useEffect(() => {
    loadData().catch(() => onLogout());
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const createdSale = await api('/promoter/sales', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptySale);
      await loadData();
      setNotice(`Venta registrada. Pedido ${saleOrderNumber(createdSale)}`);
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setPasswordError('');
    try {
      await api('/promoter/password', {
        method: 'PATCH',
        body: JSON.stringify(passwordForm)
      });
      setPasswordForm({ currentPassword: '', newPassword: '' });
      setProfileEditorOpen(false);
      setNotice('Contrasena actualizada');
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setPasswordError(err.message);
    }
  }

  async function updateProfile(event) {
    event.preventDefault();
    setProfileError('');
    try {
      const nextProfile = await api('/promoter/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm)
      });
      setProfile(nextProfile);
      setProfileEditorOpen(false);
      setNotice('Perfil actualizado');
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setProfileError(err.message);
    }
  }

  async function submitWithdrawal(event) {
    event.preventDefault();
    setWithdrawalError('');
    try {
      const response = await api('/promoter/withdrawals', {
        method: 'POST',
        body: JSON.stringify(withdrawalForm)
      });
      setWithdrawalForm(emptyWithdrawal);
      setWithdrawalPanelOpen(false);
      await loadData();
      setNotice(response.message || 'Solicitud enviada. Sera acreditado en 24 a 48 horas.');
      setTimeout(() => setNotice(''), 4200);
    } catch (err) {
      setWithdrawalError(err.message);
    }
  }

  async function pickProfilePhoto(file) {
    setProfileError('');
    try {
      const photo_url = await imageFileToDataUrl(file);
      setProfileForm({ ...profileForm, photo_url });
    } catch (err) {
      setProfileError(err.message);
    }
  }

  async function copyText(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(message);
      setTimeout(() => setNotice(''), 2200);
    } catch {
      setNotice('No se pudo copiar automaticamente');
      setTimeout(() => setNotice(''), 2200);
    }
  }

  async function shareReferral() {
    const shareData = {
      title: `Promotor oficial ${brandName}`,
      text: `Codigo de promotor: ${profile?.code || user.code}`,
      url: referralLink
    };

    if (navigator.share) {
      await navigator.share(shareData);
      return;
    }

    await copyText(referralLink, 'Link copiado para compartir');
  }

  const levelPoints = Number(profile?.level?.levelPoints || 0);
  const settings = profile?.level?.settings || {};
  const bronzeMin = Number(settings.bronze || 1);
  const silverMin = Number(settings.silver || 10);
  const goldMin = Number(settings.gold || settings.diamond || 25);
  const premiumRanks = [
    { key: 'bronze', name: 'Bronze', min: bronzeMin, benefits: profile?.level?.settings?.benefits?.bronze || ['Acceso a beneficios iniciales', `Material oficial ${brandName}`] },
    { key: 'silver', name: 'Silver', min: silverMin, benefits: profile?.level?.settings?.benefits?.silver || ['Prioridad en campanas', 'Bonos especiales por metas'] },
    { key: 'gold', name: 'Gold', min: goldMin, benefits: profile?.level?.settings?.benefits?.gold || profile?.level?.settings?.benefits?.diamond || ['Beneficios VIP', 'Prioridad maxima en cupos'] }
  ];
  const currentRank = premiumRanks.reduce(
    (rank, item) => (levelPoints >= item.min ? item : rank),
    { key: 'starter', name: 'Starter', min: 0, benefits: ['Completa tus primeras ventas confirmadas'] }
  );
  const nextRank = premiumRanks.find((item) => levelPoints < item.min);
  const previousMin = currentRank.min || 0;
  const nextMin = nextRank?.min || currentRank.min || 1;
  const progress = nextRank ? Math.min(100, Math.round(((levelPoints - previousMin) / Math.max(1, nextMin - previousMin)) * 100)) : 100;
  const progressText = nextRank
    ? `Te faltan ${Math.max(0, nextRank.min - levelPoints)} puntos para llegar a ${nextRank.name}.`
    : 'Ya estas en el rango mas alto disponible.';
  const referralLink = `${window.location.origin}/verificar?codigo=${encodeURIComponent(profile?.code || user.code || '')}`;
  const nextCut = new Date();
  nextCut.setMonth(nextCut.getMonth() + 1, 0);
  const nextCutText = nextCut.toLocaleDateString('es-EC', { day: '2-digit', month: 'long' });
  const paymentStatus = confirmedCommission > 0 ? 'Pendiente' : 'Al dia';
  const featuredBanner = banners[0];

  return (
    <main className="content promoter-content">
      <header className="topbar">
        <div>
          <p>{profile?.establishment?.display_name || profile?.establishment?.name || 'PROMOTERS'}</p>
          <h2>{profile?.activeEvent?.name || 'Evento activo'}</h2>
        </div>
        <button className="ghost-button" onClick={onLogout}>
          <LogOut size={18} />
          Salir
        </button>
      </header>
      {notice && <div className="alert success">{notice}</div>}
      {!!banners.length && (
        <section className="promoter-banners">
          {banners.map((banner) => (
            <article className="promoter-banner" key={banner.id}>
              <img src={banner.image_url} alt={banner.title || 'Banner del evento'} />
              {banner.title && <strong>{banner.title}</strong>}
            </article>
          ))}
        </section>
      )}
      <section className={`promoter-profile ${profile?.level?.key || 'starter'}`}>
        <div className="profile-photo">
          {profile?.photo_url ? <img src={profile.photo_url} alt={profile.name} /> : <UserRound size={42} />}
        </div>
        <div>
          <strong>{profile?.name || user.name}</strong>
          <span>{profile?.code || user.code}</span>
          <small>
            {profile?.level?.name || 'Inicial'} · {profile?.level?.levelPoints || 0} puntos · {profile?.level?.paidSales || 0} ventas confirmadas
          </small>
        </div>
        <button className="ghost-button profile-edit-button" type="button" onClick={() => setProfileEditorOpen(!profileEditorOpen)}>
          <UserRound size={18} />
          {profileEditorOpen ? 'Cerrar perfil' : 'Editar perfil'}
        </button>
      </section>
      {canRegisterSales && (
      <section className="commission-summary-card">
        <div>
          <span>Comision confirmada</span>
          <strong>{showCommission ? money(confirmedCommission) : '••••••'}</strong>
          <small>Solo cuenta ventas aprobadas por el administrador.</small>
        </div>
        <button className="ghost-button" type="button" onClick={() => setShowCommission(!showCommission)}>
          {showCommission ? <EyeOff size={18} /> : <Eye size={18} />}
          {showCommission ? 'Ocultar' : 'Mostrar'}
        </button>
      </section>
      )}
      {profileEditorOpen && (
        <section className="panel profile-editor-panel">
          <div className="panel-title">
            <h3>Editar perfil</h3>
          </div>
          <div className="profile-editor-grid">
            <form className="form-grid" onSubmit={updateProfile}>
              <Input
                label="Codigo de promotor"
                value={profileForm.code}
                onChange={(code) => setProfileForm({ ...profileForm, code })}
              />
              <Input
                label="WhatsApp de contacto"
                value={profileForm.whatsapp}
                onChange={(whatsapp) => setProfileForm({ ...profileForm, whatsapp })}
              />
              <label>
                Elegir foto desde el dispositivo
                <input type="file" accept="image/*" onChange={(event) => pickProfilePhoto(event.target.files?.[0])} />
              </label>
              {profileForm.photo_url && (
                <div className="photo-preview">
                  <img src={profileForm.photo_url} alt="Vista previa" />
                  <button type="button" className="ghost-button" onClick={() => setProfileForm({ ...profileForm, photo_url: '' })}>
                    Quitar foto
                  </button>
                </div>
              )}
              {profileError && <div className="alert error">{profileError}</div>}
              <button className="primary-button" type="submit">
                <UserRound size={18} />
                Guardar perfil
              </button>
            </form>
            <form className="form-grid" onSubmit={changePassword}>
              <Input
                type="password"
                label="Contrasena actual"
                value={passwordForm.currentPassword}
                onChange={(currentPassword) => setPasswordForm({ ...passwordForm, currentPassword })}
              />
              <Input
                type="password"
                label="Nueva contrasena"
                value={passwordForm.newPassword}
                onChange={(newPassword) => setPasswordForm({ ...passwordForm, newPassword })}
              />
              {passwordError && <div className="alert error">{passwordError}</div>}
              <button className="primary-button" type="submit">
                <KeyRound size={18} />
                Guardar contrasena
              </button>
            </form>
          </div>
        </section>
      )}
      <PromoterBenefits level={profile?.level} brandName={brandName} />
      {canRegisterSales && (
      <div className="two-column">
        <section className="panel">
          <div className="panel-title">
            <h3>Registrar venta</h3>
          </div>
          {!profile?.can_sell && (
            <div className="alert error">Tu cuenta no esta habilitada para registrar ventas.</div>
          )}
          <form className="form-grid" onSubmit={submit}>
            <Input label="Cliente" value={form.customer} onChange={(customer) => setForm({ ...form, customer })} />
            <Input label="WhatsApp cliente" value={form.customer_whatsapp} onChange={(customer_whatsapp) => setForm({ ...form, customer_whatsapp })} />
            <label>
              Localidad
              <select
                value={form.location}
                onChange={(e) => {
                  const selected = activeLocations.find((location) => location.name === e.target.value);
                  setForm({ ...form, location: e.target.value, unit_price: selected ? selected.price : form.unit_price });
                }}
              >
                <option value="">Seleccionar</option>
                {activeLocations.map((location) => (
                  <option value={location.name} key={location.id}>{location.name} · {money(location.price)}</option>
                ))}
              </select>
            </label>
            <Input type="number" label="Cantidad" value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />
            <Input type="date" label="Fecha" value={form.sale_date} onChange={(sale_date) => setForm({ ...form, sale_date })} />
            <div className="computed">
              <span>Total {money(estimatedTotal)}</span>
              <strong>La comision se genera cuando el admin confirme la venta.</strong>
            </div>
            {error && <div className="alert error">{error}</div>}
            <button className="primary-button" type="submit" disabled={!profile?.can_sell}>
              <Ticket size={18} />
              Registrar
            </button>
          </form>
        </section>
        <section className="panel">
          <div className="panel-title">
            <h3>Mis ventas</h3>
          </div>
          <DataTable
            columns={['Pedido', 'Cliente', 'Localidad', 'Cantidad', 'Total', 'Comision', 'Estado', 'Comprobante']}
            rows={sales.map((sale) => [
              saleOrderNumber(sale),
              sale.customer,
              sale.location,
              sale.quantity,
              money(sale.total),
              money(sale.commission),
              paymentLabel(sale.payment_status),
              sale.payment_status !== 'paid' ? (
                <a className="ghost-button" href={receiptWhatsappUrl(profile?.name || user.name, sale)} target="_blank" rel="noreferrer">
                  <Share2 size={16} />
                  Enviar comprobante
                </a>
              ) : 'Confirmado'
            ])}
          />
        </section>
      </div>
      )}
    </main>
  );
}

function PromoterAppPremium({ user, onLogout }) {
  const [sales, setSales] = useState([]);
  const [locations, setLocations] = useState([]);
  const [banners, setBanners] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [profile, setProfile] = useState(user);
  const [form, setForm] = useState(emptySale);
  const [profileForm, setProfileForm] = useState({ photo_url: '', code: user.code || '', whatsapp: user.whatsapp || '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [withdrawalForm, setWithdrawalForm] = useState(emptyWithdrawal);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [withdrawalError, setWithdrawalError] = useState('');
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [withdrawalPanelOpen, setWithdrawalPanelOpen] = useState(false);
  const [showCommission, setShowCommission] = useState(false);
  const canRegisterSales = Boolean(profile?.status === 'active' && profile?.establishment?.promoter_sales_enabled && profile?.can_sell);
  const activeLocations = locations.filter((location) => location.status === 'active');
  const estimatedTotal = useMemo(() => Number(form.quantity || 0) * Number(form.unit_price || 0), [form]);
  const confirmedCommission = useMemo(
    () => sales
      .filter((sale) => sale.payment_status === 'paid' && Number(sale.commission_paid || 0) === 0)
      .reduce((sum, sale) => sum + Number(sale.commission || 0), 0),
    [sales]
  );

  async function loadData() {
    const [nextSales, nextLocations, nextProfile, nextBanners, nextWithdrawals] = await Promise.all([
      api('/promoter/sales'),
      api('/locations'),
      api('/promoter/me'),
      api('/promoter/banners'),
      api('/promoter/withdrawals')
    ]);
    setSales(nextSales);
    setLocations(nextLocations);
    setProfile(nextProfile);
    setBanners(nextBanners);
    setWithdrawals(nextWithdrawals);
    setProfileForm({ photo_url: nextProfile.photo_url || '', code: nextProfile.code || '', whatsapp: nextProfile.whatsapp || '' });
  }

  useEffect(() => {
    loadData().catch(() => onLogout());
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const createdSale = await api('/promoter/sales', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setForm(emptySale);
      await loadData();
      setNotice(`Venta registrada. Pedido ${saleOrderNumber(createdSale)}`);
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setError(err.message);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setPasswordError('');
    try {
      await api('/promoter/password', {
        method: 'PATCH',
        body: JSON.stringify(passwordForm)
      });
      setPasswordForm({ currentPassword: '', newPassword: '' });
      setProfileEditorOpen(false);
      setNotice('Contrasena actualizada');
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setPasswordError(err.message);
    }
  }

  async function updateProfile(event) {
    event.preventDefault();
    setProfileError('');
    try {
      const nextProfile = await api('/promoter/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm)
      });
      setProfile(nextProfile);
      setProfileEditorOpen(false);
      setNotice('Perfil actualizado');
      setTimeout(() => setNotice(''), 2400);
    } catch (err) {
      setProfileError(err.message);
    }
  }

  async function submitWithdrawal(event) {
    event.preventDefault();
    setWithdrawalError('');
    try {
      const response = await api('/promoter/withdrawals', {
        method: 'POST',
        body: JSON.stringify(withdrawalForm)
      });
      setWithdrawalForm(emptyWithdrawal);
      setWithdrawalPanelOpen(false);
      await loadData();
      setNotice(response.message || 'Solicitud enviada. Sera acreditado en 24 a 48 horas.');
      setTimeout(() => setNotice(''), 4200);
    } catch (err) {
      setWithdrawalError(err.message);
    }
  }

  async function pickProfilePhoto(file) {
    setProfileError('');
    try {
      const photo_url = await imageFileToDataUrl(file);
      setProfileForm({ ...profileForm, photo_url });
    } catch (err) {
      setProfileError(err.message);
    }
  }

  async function copyText(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(message);
    } catch {
      setNotice('No se pudo copiar automaticamente');
    }
    setTimeout(() => setNotice(''), 2200);
  }

  function openWithdrawalPanel() {
    setWithdrawalError('');
    setWithdrawalPanelOpen(true);
    setTimeout(() => document.getElementById('solicitar-retiro')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }

  async function shareReferral() {
    if (navigator.share) {
      await navigator.share({
        title: `Promotor oficial ${brandName}`,
        text: `Codigo de promotor: ${profile?.code || user.code}`,
        url: referralLink
      });
      return;
    }
    await copyText(referralLink, 'Link copiado para compartir');
  }

  const levelPoints = Number(profile?.level?.levelPoints || 0);
  const settings = profile?.level?.settings || {};
  const brandName = profile?.establishment?.display_name || profile?.establishment?.name || 'PROMOTERS';
  const brandTheme = profile?.establishment?.theme || 'gemashow';
  const brandLogo = profile?.establishment?.logo_url || '';
  const bronzeMin = Number(settings.bronze || 1);
  const silverMin = Number(settings.silver || 10);
  const goldMin = Number(settings.gold || settings.diamond || 25);
  const premiumRanks = [
    { key: 'bronze', name: 'Bronze', min: bronzeMin, benefits: settings.benefits?.bronze || ['Acceso a beneficios iniciales', `Material oficial ${brandName}`] },
    { key: 'silver', name: 'Silver', min: silverMin, benefits: settings.benefits?.silver || ['Prioridad en campanas', 'Bonos especiales por metas'] },
    { key: 'gold', name: 'Gold', min: goldMin, benefits: settings.benefits?.gold || settings.benefits?.diamond || ['Beneficios VIP', 'Prioridad maxima en cupos'] }
  ];
  const currentRank = premiumRanks.reduce(
    (rank, item) => (levelPoints >= item.min ? item : rank),
    { key: 'starter', name: 'Starter', min: 0, benefits: ['Completa tus primeras ventas confirmadas'] }
  );
  const nextRank = premiumRanks.find((item) => levelPoints < item.min);
  const previousMin = currentRank.min || 0;
  const nextMin = nextRank?.min || currentRank.min || 1;
  const progress = nextRank ? Math.min(100, Math.round(((levelPoints - previousMin) / Math.max(1, nextMin - previousMin)) * 100)) : 100;
  const progressText = nextRank
    ? `Te faltan ${Math.max(0, nextRank.min - levelPoints)} puntos para llegar a ${nextRank.name}.`
    : 'Ya estas en el rango mas alto disponible.';
  const referralLink = `${window.location.origin}/verificar?codigo=${encodeURIComponent(profile?.code || user.code || '')}`;
  const nextCut = new Date();
  nextCut.setMonth(nextCut.getMonth() + 1, 0);
  const nextCutText = nextCut.toLocaleDateString('es-EC', { day: '2-digit', month: 'long' });
  const pendingWithdrawal = withdrawals.find((item) => item.status === 'pending');
  const latestPaidWithdrawal = withdrawals.find((item) => item.status === 'paid');
  const paymentStatus = pendingWithdrawal ? 'Pendiente' : confirmedCommission > 0 ? 'Disponible' : 'Al dia';
  const lastWithdrawalText = latestPaidWithdrawal
    ? `${money(latestPaidWithdrawal.amount)} el ${latestPaidWithdrawal.paid_at || latestPaidWithdrawal.requested_at}`
    : 'sin retiros registrados';
  const featuredBanner = banners[0];

  return (
    <main className={`promoter-premium theme-${brandTheme}`}>
      <header className="promoter-premium-topbar">
        <div className="promoter-brand-lockup">
          {brandLogo && <img src={brandLogo} alt={brandName} />}
          <div>
            <span>PROMOTERS / {brandName}</span>
            <h1>Perfil de promotor</h1>
          </div>
        </div>
        <button className="premium-ghost-button" onClick={onLogout}>
          <LogOut size={18} />
          Salir
        </button>
      </header>
      {notice && <div className="premium-alert">{notice}</div>}
      {profile?.status !== 'active' && (
        <div className="premium-alert warning">
          Tu cuenta esta pendiente de aprobacion. Puedes revisar tu perfil, beneficios y codigo, pero aun no puedes registrar ventas.
        </div>
      )}

      <section className="promoter-premium-hero">
        <article className="premium-profile-card">
          <div className="premium-profile-main">
            <div className="premium-profile-photo">
              {profile?.photo_url ? <img src={profile.photo_url} alt={profile.name} /> : <UserRound size={48} />}
            </div>
            <div>
              <span className="premium-kicker">Promotor oficial</span>
              <h2>{profile?.name || user.name}</h2>
              <div className="premium-profile-meta">
                <span className={profile?.status === 'active' ? 'status-pill active' : 'status-pill inactive'}>
                  {profile?.status === 'active' ? 'Activo' : 'Pendiente'}
                </span>
              </div>
            </div>
          </div>
          <button
            className="premium-secondary-button"
            type="button"
            onClick={() => {
              const nextOpen = !profileEditorOpen;
              setProfileEditorOpen(nextOpen);
              if (nextOpen) {
                setTimeout(() => document.getElementById('editar-perfil')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
              }
            }}
          >
            <UserRound size={18} />
            {profileEditorOpen ? 'Cerrar perfil' : 'Editar perfil'}
          </button>
        </article>

        <article className="premium-ad-card">
          {featuredBanner ? (
            <>
              <img src={featuredBanner.image_url} alt={featuredBanner.title || `Anuncio ${brandName}`} />
              <div>
                <span>Anuncio destacado</span>
                <strong>{featuredBanner.title || profile?.activeEvent?.name || `Evento activo ${brandName}`}</strong>
              </div>
            </>
          ) : (
            <div>
              <span>Anuncio destacado</span>
              <strong>{profile?.activeEvent?.name || `Campana activa ${brandName}`}</strong>
              <small>Promociones, avisos y eventos importantes para tu equipo.</small>
            </div>
          )}
        </article>
      </section>

      <section className="premium-action-grid">
        {canRegisterSales && (
          <article className="premium-commission-card">
            <span>Comision disponible</span>
            <strong>{showCommission ? money(confirmedCommission) : '••••••'}</strong>
            <small>Solo cuenta ventas confirmadas por el administrador.</small>
            <div className="premium-inline-actions">
              <button className="premium-secondary-button" type="button" onClick={() => setShowCommission(!showCommission)}>
                {showCommission ? <EyeOff size={17} /> : <Eye size={17} />}
                {showCommission ? 'Ocultar' : 'Mostrar'}
              </button>
              <button className="premium-primary-button" type="button" disabled={confirmedCommission <= 0 || Boolean(pendingWithdrawal)} onClick={openWithdrawalPanel}>
                <CreditCard size={17} />
                {pendingWithdrawal ? 'Retiro pendiente' : 'Retiro'}
              </button>
            </div>
          </article>
        )}

        {canRegisterSales && (
          <article className="premium-main-actions">
            <button className="premium-primary-button large" type="button" onClick={() => document.getElementById('registrar-venta')?.scrollIntoView({ behavior: 'smooth' })}>
              <Ticket size={20} />
              Registrar venta
            </button>
            <button className="premium-secondary-button large" type="button" onClick={() => document.getElementById('mis-ventas')?.scrollIntoView({ behavior: 'smooth' })}>
              <WalletCards size={20} />
              Ver mis ventas
            </button>
          </article>
        )}

        <article className="premium-payment-card">
          <span>Estado de pagos</span>
          <strong>{paymentStatus}</strong>
          <small>Ultimo retiro: {lastWithdrawalText}</small>
          <small>Proximo corte: {nextCutText}</small>
        </article>
      </section>

      {withdrawalPanelOpen && (
        <section className="premium-card withdrawal-panel" id="solicitar-retiro">
          <div className="panel-title">
            <h3>Solicitar retiro</h3>
          </div>
          <p>Completa los datos de tu cuenta. El administrador revisara la solicitud y la acreditacion se realizara en 24 a 48 horas.</p>
          <form className="form-grid" onSubmit={submitWithdrawal}>
            <Input label="Banco" value={withdrawalForm.bank} onChange={(bank) => setWithdrawalForm({ ...withdrawalForm, bank })} />
            <Input label="Nombre del titular" value={withdrawalForm.account_holder} onChange={(account_holder) => setWithdrawalForm({ ...withdrawalForm, account_holder })} />
            <Input label="Numero de cuenta" value={withdrawalForm.account_number} onChange={(account_number) => setWithdrawalForm({ ...withdrawalForm, account_number })} />
            <Input label="Cedula" value={withdrawalForm.cedula} onChange={(cedula) => setWithdrawalForm({ ...withdrawalForm, cedula })} />
            <div className="withdrawal-summary">
              <span>Monto solicitado</span>
              <strong>{money(confirmedCommission)}</strong>
            </div>
            {withdrawalError && <div className="alert error">{withdrawalError}</div>}
            <div className="premium-inline-actions">
              <button className="premium-primary-button" type="submit">
                <CreditCard size={17} />
                Enviar solicitud
              </button>
              <button className="premium-secondary-button" type="button" onClick={() => setWithdrawalPanelOpen(false)}>
                Cancelar
              </button>
            </div>
          </form>
        </section>
      )}

      {profileEditorOpen && (
        <section className="premium-card profile-editor-panel" id="editar-perfil">
          <div className="panel-title">
            <h3>Editar perfil</h3>
          </div>
          <div className="profile-editor-grid">
            <form className="form-grid" onSubmit={updateProfile}>
              <Input
                label="Codigo de promotor"
                value={profileForm.code}
                onChange={(code) => setProfileForm({ ...profileForm, code })}
              />
              <Input
                label="WhatsApp de contacto"
                value={profileForm.whatsapp}
                onChange={(whatsapp) => setProfileForm({ ...profileForm, whatsapp })}
              />
              <label>
                Elegir foto desde el dispositivo
                <input type="file" accept="image/*" onChange={(event) => pickProfilePhoto(event.target.files?.[0])} />
              </label>
              {profileForm.photo_url && (
                <div className="photo-preview">
                  <img src={profileForm.photo_url} alt="Vista previa" />
                  <button type="button" className="ghost-button" onClick={() => setProfileForm({ ...profileForm, photo_url: '' })}>
                    Quitar foto
                  </button>
                </div>
              )}
              {profileError && <div className="alert error">{profileError}</div>}
              <button className="primary-button" type="submit">
                <UserRound size={18} />
                Guardar perfil
              </button>
            </form>
            <form className="form-grid" onSubmit={changePassword}>
              <Input type="password" label="Contrasena actual" value={passwordForm.currentPassword} onChange={(currentPassword) => setPasswordForm({ ...passwordForm, currentPassword })} />
              <Input type="password" label="Nueva contrasena" value={passwordForm.newPassword} onChange={(newPassword) => setPasswordForm({ ...passwordForm, newPassword })} />
              {passwordError && <div className="alert error">{passwordError}</div>}
              <button className="primary-button" type="submit">
                <KeyRound size={18} />
                Guardar contrasena
              </button>
            </form>
          </div>
        </section>
      )}

      <section className="premium-rank-layout">
        <article className={`premium-rank-card ${currentRank.key}`}>
          <div className="premium-rank-header">
            <div>
              <span>Nivel actual</span>
              <h3>{currentRank.name}</h3>
            </div>
            <Medal size={34} />
          </div>
          <ul>
            {currentRank.benefits.map((benefit) => (
              <li key={benefit}><CheckCircle2 size={16} /> {benefit}</li>
            ))}
          </ul>
        </article>

        <article className="premium-progress-card">
          <div className="premium-progress-top">
            <span>Progreso al siguiente rango</span>
            <strong>{levelPoints} puntos</strong>
          </div>
          <div className="premium-progress-bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          <small>{progressText}</small>
          <div className="premium-rank-strip">
            {premiumRanks.map((rank) => (
              <span className={currentRank.key === rank.key ? 'current' : ''} key={rank.key}>{rank.name}</span>
            ))}
          </div>
        </article>
      </section>

      <section className="premium-code-card">
        <div>
          <span>Codigo personal</span>
          <strong>{profile?.code || user.code}</strong>
        </div>
        <div className="premium-inline-actions">
          <button className="premium-secondary-button" type="button" onClick={() => copyText(profile?.code || user.code, 'Codigo copiado')}>
            <Copy size={17} />
            Copiar codigo
          </button>
          <button className="premium-primary-button" type="button" onClick={() => copyText(referralLink, 'Enlace de verificacion copiado')}>
            <LinkIcon size={17} />
            Copiar enlace de verificacion
          </button>
          <button className="premium-secondary-button" type="button" onClick={shareReferral}>
            <Share2 size={17} />
            Compartir
          </button>
        </div>
      </section>

      {canRegisterSales && (
        <div className="premium-sales-layout">
          <section className="premium-card" id="registrar-venta">
            <div className="panel-title">
              <h3>Registrar venta</h3>
            </div>
            <form className="form-grid" onSubmit={submit}>
              <Input label="Cliente" value={form.customer} onChange={(customer) => setForm({ ...form, customer })} />
              <Input label="WhatsApp cliente" value={form.customer_whatsapp} onChange={(customer_whatsapp) => setForm({ ...form, customer_whatsapp })} />
              <label>
                Localidad
                <select
                  value={form.location}
                  onChange={(e) => {
                    const selected = activeLocations.find((location) => location.name === e.target.value);
                    setForm({ ...form, location: e.target.value, unit_price: selected ? selected.price : form.unit_price });
                  }}
                >
                  <option value="">Seleccionar</option>
                  {activeLocations.map((location) => (
                    <option value={location.name} key={location.id}>{location.name} - {money(location.price)}</option>
                  ))}
                </select>
              </label>
              <Input type="number" label="Cantidad" value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />
              <Input type="date" label="Fecha" value={form.sale_date} onChange={(sale_date) => setForm({ ...form, sale_date })} />
              <div className="computed">
                <span>Total {money(estimatedTotal)}</span>
                <strong>La comision se genera cuando el admin confirme la venta.</strong>
              </div>
              {error && <div className="alert error">{error}</div>}
              <button className="primary-button" type="submit" disabled={!profile?.can_sell}>
                <Ticket size={18} />
                Registrar
              </button>
            </form>
          </section>
          <section className="premium-card" id="mis-ventas">
            <div className="panel-title">
              <h3>Mis ventas</h3>
            </div>
            <DataTable
              columns={['Pedido', 'Cliente', 'Localidad', 'Cantidad', 'Total', 'Comision', 'Estado', 'Comprobante']}
              rows={sales.map((sale) => [
                saleOrderNumber(sale),
                sale.customer,
                sale.location,
                sale.quantity,
                money(sale.total),
                money(sale.commission),
                paymentLabel(sale.payment_status),
                sale.payment_status !== 'paid' ? (
                  <a className="ghost-button" href={receiptWhatsappUrl(profile?.name || user.name, sale)} target="_blank" rel="noreferrer">
                    <Share2 size={16} />
                    Enviar comprobante
                  </a>
                ) : 'Confirmado'
              ])}
            />
          </section>
        </div>
      )}
    </main>
  );
}

function VerifyPage() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  async function verify(event) {
    event.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const data = await api('/verify', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      setResult(data);
    } catch {
      setResult({ registered: false, message: 'Codigo no registrado' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="verify-shell">
      <section className="verify-panel">
        <div className="brand-mark">P</div>
        <h1>Verificacion PROMOTERS</h1>
        <form onSubmit={verify} className="verify-form">
          <input
            placeholder="Codigo de promotor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
          />
          <button className="primary-button" disabled={!code.trim() || loading}>
            <Search size={18} />
            Verificar
          </button>
        </form>
        {result && (
          result.registered ? (
            <div className={`verify-member-card theme-${result.promoter.establishment_theme || 'gemashow'} ${result.active === false ? 'inactive' : result.promoter.level?.key || 'starter'}`}>
              <div className="verify-card-top">
                <div>
                  <span>PROMOTERS / {result.promoter.establishment_display_name || result.promoter.establishment_name}</span>
                  <h2>{result.message}</h2>
                </div>
                {result.promoter.establishment_logo_url ? (
                  <img className="verify-brand-logo" src={result.promoter.establishment_logo_url} alt={result.promoter.establishment_display_name || result.promoter.establishment_name} />
                ) : result.active === false ? <Lock size={30} /> : <BadgeCheck size={30} />}
              </div>
              <div className="verify-card-main">
                <div className="verify-photo">
                  {result.promoter.photo_url ? <img src={result.promoter.photo_url} alt="Foto de promotor" /> : <UserRound size={48} />}
                </div>
                <div>
                  <small>{result.active === false ? 'Afiliado pendiente de activacion' : 'Afiliado verificado'}</small>
                  <strong>{result.promoter.code}</strong>
                  <span>{result.active === false ? 'Promotor inactivo' : result.promoter.level?.name || 'Starter'}</span>
                </div>
              </div>
              <div className="verify-card-details">
                <p>{result.promoter.instagram || 'Sin Instagram'}</p>
                <p>WhatsApp: {result.promoter.whatsapp}</p>
                {result.active === false && <p>Este codigo existe, pero aun no esta autorizado para vender.</p>}
              </div>
            </div>
          ) : (
            <div className="verify-result bad">
              <h2>{result.message}</h2>
            </div>
          )
        )}
      </section>
    </main>
  );
}

function Input({ label, value, onChange, type = 'text' }) {
  return (
    <label>
      {label}
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function DataTable({ columns, rows }) {
  if (!rows.length) {
    return <div className="empty-state">Sin registros todavia</div>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((column) => <th key={column}>{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => <td data-label={columns[cellIndex]} key={cellIndex}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
