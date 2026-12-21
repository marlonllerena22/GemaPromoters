import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import {registerTicketDownloadRoutes} from './ticketing-downloads.js';
import { registerTicketDistributionRoutes } from './ticketing-distribution.js';
import { createToken, requireAuth } from './auth.js';
import { transferSettings, transferInstructions, buildTicketSalesReport } from './ticketing-finance.js';
import { registerTicketingPromotionRoutes } from './ticketing-promotions.js';
import { browserPurchase, enqueueTikTokPurchase, publicTrackingSettings, saveOrderAttribution,
  saveTrackingSettings, trackingDiagnostics } from './ticketing-tracking.js';

function money(value) {
  return Math.round((Number(value || 0) || 0) * 100) / 100;
}

function ticketingServiceFeeRate() {
  const percentage = Number(process.env.TICKETING_SERVICE_FEE_PERCENT || 10);
  if (!Number.isFinite(percentage) || percentage < 0) return 0.1;
  return Math.min(percentage, 100) / 100;
}

function serviceFeeFor(subtotal) {
  return money(money(subtotal) * ticketingServiceFeeRate());
}

function cleanText(value, max = 300) {
  return String(value || '').trim().slice(0, max);
}

function cleanEmail(value) {
  return cleanText(value, 180).toLowerCase();
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function whatsappNumber(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = `593${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('9')) digits = `593${digits}`;
  return /^\d{10,15}$/.test(digits) ? digits : '';
}

const SCANNER_TEST_CODES = [
  'PROTICKETS-PRUEBA-01',
  'PROTICKETS-PRUEBA-02',
  'PROTICKETS-PRUEBA-03'
];
const SCANNER_TEST_TYPES = new Map([
  ['PROTICKETS-PRUEBA-01', { name: 'GENERAL', color: '#7c3aed', text: '#ffffff' }],
  ['PROTICKETS-PRUEBA-02', { name: 'PREFERENCIA', color: '#facc15', text: '#18140a' }],
  ['PROTICKETS-PRUEBA-03', { name: 'GOLDEN', color: '#16a34a', text: '#ffffff' }]
]);

function slugify(value) {
  return cleanText(value, 180)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `evento-${Date.now()}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [algorithm, salt, expected] = String(stored || '').split(':');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expectedBuffer = Buffer.from(expected, 'hex');
  return expectedBuffer.length === actual.length && crypto.timingSafeEqual(actual, expectedBuffer);
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function ticketingRoleForScope(scope) {
  if (scope === 'distribution') return 'ticket_distribution';
  if (scope === 'transfers') return 'ticket_transfer_reviewer';
  if (scope === 'sales') return 'ticket_sales_viewer';
  return 'ticket_validator';
}

function parseEventScope(value) {
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return [...new Set((Array.isArray(parsed) ? parsed : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  } catch {
    return [];
  }
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function sqlDateTime(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function ticketingTransporter() {
  if (!smtpConfigured()) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}

function publicAppUrl() {
  return String(process.env.PUBLIC_APP_URL || 'https://promotersec.com').replace(/\/$/, '');
}

function payPhoneCredentials() {
  const token = String(process.env.PAYPHONE_TOKEN || '').trim();
  const storeId = String(process.env.PAYPHONE_STORE_ID || '').trim();
  if (!token || !storeId) throw new Error('PayPhone no esta configurado');
  return { token, storeId };
}

function cents(value) {
  return Math.round(money(value) * 100);
}

async function payPhoneRequest(url, body) {
  const { token } = payPhoneCredentials();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = cleanText(payload?.message || payload?.error || payload?.detail, 180);
    throw new Error(`PayPhone respondio HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return payload;
}

async function createPayPhonePayment({ orderNumber, eventTitle, ticketName, quantity, subtotal, fee, total }) {
  const { storeId } = payPhoneCredentials();
  const responseUrl = `${publicAppUrl()}/api/ticketing/payments/payphone/response`;
  const cancellationUrl = `${publicAppUrl()}/tickets/mi-cuenta?payment=cancelled`;
  const payload = await payPhoneRequest(
    process.env.PAYPHONE_PREPARE_URL || 'https://pay.payphonetodoesposible.com/api/button/Prepare',
    {
      amount: cents(total),
      amountWithoutTax: cents(subtotal),
      amountWithTax: 0,
      tax: 0,
      service: cents(fee),
      tip: 0,
      clientTransactionId: orderNumber,
      reference: cleanText(`${eventTitle} - ${ticketName} x${quantity}`, 100),
      storeId,
      currency: 'USD',
      responseUrl,
      cancellationUrl,
      timeZone: -5
    }
  );
  const paymentUrl = cleanText(payload.payWithCard || payload.payWithPayPhone, 2000);
  if (!paymentUrl || !payload.paymentId) throw new Error('PayPhone no devolvio el enlace de pago');
  return { paymentUrl, providerReference: cleanText(payload.paymentId, 180) };
}

async function confirmPayPhonePayment(id, clientTransactionId) {
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0 || !clientTransactionId) {
    throw new Error('La respuesta de PayPhone esta incompleta');
  }
  return payPhoneRequest(
    process.env.PAYPHONE_CONFIRM_URL || 'https://pay.payphonetodoesposible.com/api/button/V2/Confirm',
    { id: numericId, clientTxId: cleanText(clientTransactionId, 180) }
  );
}

function ticketingEstablishment(db) {
  return db.prepare("SELECT * FROM establishments WHERE module_type = 'ticketing' ORDER BY id LIMIT 1").get();
}

function customerResponse(customer) {
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    cedula: customer.cedula || '',
    phone: customer.phone || ''
  };
}

function eventSelect() {
  return `SELECT events.*,
    (SELECT MIN(price) FROM ticketing_ticket_types WHERE event_id = events.id AND status = 'active') AS min_price,
    (SELECT COALESCE(SUM(stock - sold), 0) FROM ticketing_ticket_types WHERE event_id = events.id AND status = 'active') AS available_tickets`;
}

function ticketCodeFromInput(value) {
  const input = cleanText(value, 2000);
  const codeMatch = input.match(/PT-[A-Z0-9-]+/i);
  if (codeMatch) return codeMatch[0].toUpperCase();
  try {
    const url = new URL(input);
    const pathMatch = url.pathname.match(/\/tickets\/entrada\/([^/?#]+)/i);
    if (pathMatch) return cleanText(decodeURIComponent(pathMatch[1]), 80).toUpperCase();
  } catch {
    // Manual codes are expected to be plain text, not necessarily URLs.
  }
  return cleanText(input, 80).toUpperCase();
}

export function registerTicketingRoutes(app, db) {
  const emailDeliveries = new Map();
  function requireTicketCustomer(req, res, next) {
    requireAuth(req, res, () => {
      if (req.user?.role !== 'ticket_customer') {
        return res.status(403).json({ message: 'Inicia sesion como comprador' });
      }
      const customer = db.prepare(
        `SELECT * FROM ticketing_customers
         WHERE id = ? AND establishment_id = ? AND status = 'active'`
      ).get(req.user.customerId, req.user.establishmentId);
      if (!customer) return res.status(401).json({ message: 'Cuenta no disponible' });
      req.ticketCustomer = customer;
      return next();
    });
  }

  function requireTicketAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (req.user?.role === 'supreme') {
        req.ticketEstablishment = ticketingEstablishment(db);
        return req.ticketEstablishment ? next() : res.status(404).json({ message: 'ProTickets no encontrado' });
      }
      if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Solo administrador ProTickets' });
      const establishment = db.prepare(
        `SELECT * FROM establishments
         WHERE id = ? AND module_type = 'ticketing' AND status = 'active'`
      ).get(req.user.establishmentId);
      if (!establishment) return res.status(403).json({ message: 'Solo administrador ProTickets' });
      req.ticketEstablishment = establishment;
      return next();
    });
  }

  registerTicketingPromotionRoutes(app, db, {
    requireTicketAdmin,
    expireOldOrders: (establishmentId) => expireOldOrders(establishmentId),
    ticketingTransporter,
    publicAppUrl
  });
  registerTicketDownloadRoutes(app,db,{requireTicketAdmin,publicAppUrl});
  registerTicketDistributionRoutes(app, db, { requireTicketAdmin });

  function requireTicketValidationAccess(req, res, next) {
    requireAuth(req, res, () => {
      if (req.user?.role === 'supreme' || req.user?.role === 'admin') {
        return requireTicketAdmin(req, res, next);
      }
      if (req.user?.role !== 'ticket_validator') {
        return res.status(403).json({ message: 'Acceso exclusivo para validacion' });
      }
      const validator = db.prepare(
        `SELECT validators.*, establishments.name AS establishment_name,
                establishments.display_name AS establishment_display_name
         FROM ticketing_validators AS validators
         JOIN establishments ON establishments.id = validators.establishment_id
         WHERE validators.id = ? AND validators.establishment_id = ?
           AND validators.status = 'active' AND validators.access_scope = 'qr'
           AND establishments.module_type = 'ticketing' AND establishments.status = 'active'`
      ).get(req.user.validatorId, req.user.establishmentId);
      if (!validator) return res.status(401).json({ message: 'Usuario de validacion no disponible' });
      req.ticketValidator = validator;
      req.ticketEstablishment = db.prepare('SELECT * FROM establishments WHERE id = ?').get(validator.establishment_id);
      return next();
    });
  }

  function validationUser(req) {
    return cleanText(req.ticketValidator?.name || req.user?.username || 'Administrador', 120);
  }

  function requireTransferAccess(req, res, next) {
    requireAuth(req, res, () => {
      if (['supreme', 'admin'].includes(req.user?.role)) return requireTicketAdmin(req, res, next);
      if (req.user?.role !== 'ticket_transfer_reviewer') return res.status(403).json({ message: 'Solo validacion de transferencias' });
      const reviewer = db.prepare(`SELECT v.* FROM ticketing_validators v
        JOIN establishments e ON e.id = v.establishment_id
        WHERE v.id = ? AND v.establishment_id = ? AND v.status = 'active'
        AND v.access_scope = 'transfers' AND e.status = 'active' AND e.module_type = 'ticketing'`)
        .get(req.user.validatorId, req.user.establishmentId);
      if (!reviewer) return res.status(401).json({ message: 'Usuario no disponible' });
      req.ticketValidator = reviewer;
      req.ticketEstablishment = { id: reviewer.establishment_id };
      next();
    });
  }

  function requireSalesViewerAccess(req, res, next) {
    requireAuth(req, res, () => {
      if (['supreme', 'admin'].includes(req.user?.role)) return requireTicketAdmin(req, res, next);
      if (req.user?.role !== 'ticket_sales_viewer') {
        return res.status(403).json({ message: 'Acceso exclusivo al reporte de ventas' });
      }
      const viewer = db.prepare(`SELECT v.* FROM ticketing_validators v
        JOIN establishments e ON e.id = v.establishment_id
        WHERE v.id = ? AND v.establishment_id = ? AND v.status = 'active'
        AND v.access_scope = 'sales' AND e.status = 'active' AND e.module_type = 'ticketing'`)
        .get(req.user.validatorId, req.user.establishmentId);
      if (!viewer) return res.status(401).json({ message: 'Este acceso al reporte ya no esta disponible' });
      req.ticketValidator = viewer;
      req.ticketEstablishment = { id: viewer.establishment_id };
      req.ticketEventScope = parseEventScope(viewer.event_scope);
      return next();
    });
  }

  function recordValidation(req, { ticketId = null, code, result, message }) {
    db.prepare(
      `INSERT INTO ticketing_validation_logs
       (establishment_id, ticket_id, code, result, message, checked_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(req.ticketEstablishment.id, ticketId, code || '-', result, message, validationUser(req));
  }

  function validationTicket(code, establishmentId) {
    return db.prepare(
      `SELECT tickets.*, items.ticket_name, items.quantity AS purchase_quantity,
              orders.order_number, orders.cancellation_scan_message,
              (SELECT COUNT(*) FROM ticketing_tickets AS order_tickets
               WHERE order_tickets.order_id = tickets.order_id
                 AND order_tickets.status != 'void') AS order_quantity,
              events.title AS event_title, customers.name AS customer_name
       FROM ticketing_tickets AS tickets
       JOIN ticketing_order_items AS items ON items.id = tickets.order_item_id
       JOIN ticketing_orders AS orders ON orders.id = tickets.order_id
       JOIN ticketing_events AS events ON events.id = tickets.event_id
       JOIN ticketing_customers AS customers ON customers.id = tickets.customer_id
       WHERE tickets.code = ? AND tickets.establishment_id = ?`
    ).get(code, establishmentId);
  }

  function validateTicketAccess(req, code, expectedEventId = 0) {
    const scannerTestType = SCANNER_TEST_TYPES.get(code);
    if (scannerTestType) {
      return {
        httpStatus: 200,
        payload: {
          valid: true,
          test: true,
          server_result: 'valid',
          message: 'LECTURA DE PRUEBA CORRECTA',
          ticket: {
            code,
            status: 'test',
            customer_name: 'PRUEBA DEL ESCÁNER',
            ticket_name: scannerTestType.name
          }
        }
      };
    }
    const ticket = validationTicket(code, req.ticketEstablishment.id);
    if (!ticket) {
      const message = 'Entrada no registrada';
      recordValidation(req, { code, result: 'invalid', message });
      return { httpStatus: 404, payload: { valid: false, server_result: 'invalid', message } };
    }
    if (expectedEventId && Number(ticket.event_id) !== Number(expectedEventId)) {
      const message = `Este boleto pertenece a otro evento: ${ticket.event_title}`;
      recordValidation(req, { ticketId: ticket.id, code, result: 'wrong_event', message });
      return { httpStatus: 409, payload: { valid: false, server_result: 'wrong_event', message, ticket } };
    }
    if (ticket.status === 'used') {
      const message = 'Entrada ya utilizada';
      recordValidation(req, { ticketId: ticket.id, code, result: 'already_used', message });
      return { httpStatus: 409, payload: { valid: false, server_result: 'already_used', message, ticket } };
    }
    if (ticket.status !== 'valid') {
      const message = ticket.cancellation_scan_message || 'Entrada anulada';
      recordValidation(req, { ticketId: ticket.id, code, result: 'void', message });
      return { httpStatus: 409, payload: { valid: false, server_result: 'void', message, ticket } };
    }
    const checkedBy = validationUser(req);
    db.prepare(
      `UPDATE ticketing_tickets
       SET status = 'used', used_at = datetime('now', 'localtime'), checked_by = ? WHERE id = ?`
    ).run(checkedBy, ticket.id);
    const usage = db.prepare('SELECT used_at, checked_by FROM ticketing_tickets WHERE id = ?').get(ticket.id);
    const message = 'Entrada valida. Acceso registrado.';
    recordValidation(req, { ticketId: ticket.id, code, result: 'valid', message });
    return {
      httpStatus: 200,
      payload: { valid: true, server_result: 'valid', message, ticket: { ...ticket, ...usage, status: 'used' } }
    };
  }

  app.post('/api/ticketing/validator/login', (req, res) => {
    const establishment = ticketingEstablishment(db);
    const username = cleanText(req.body?.username, 80).toLowerCase();
    const password = String(req.body?.password || '');
    const validator = establishment && db.prepare(
      `SELECT * FROM ticketing_validators
       WHERE establishment_id = ? AND lower(username) = ? AND status = 'active'`
    ).get(establishment.id, username);
    if (!validator || !verifyPassword(password, validator.password_hash)) {
      return res.status(401).json({ message: 'Usuario o contrasena incorrectos' });
    }
    return res.json({
      token: createToken({
        role: ticketingRoleForScope(validator.access_scope),
        validatorId: validator.id,
        establishmentId: establishment.id,
        username: validator.username
      }),
      user: {
        id: validator.id,
        username: validator.username,
        role: ticketingRoleForScope(validator.access_scope),
        name: validator.name,
        establishment_id: establishment.id,
        establishment_name: establishment.name,
        establishment_display_name: establishment.display_name || establishment.name,
        establishment_module_type: 'ticketing'
      }
    });
  });

  app.post('/api/ticketing/viewer/magic-login', (req, res) => {
    const token = cleanText(req.body?.token, 200);
    const establishment = ticketingEstablishment(db);
    const viewer = token && establishment && db.prepare(
      `SELECT * FROM ticketing_validators
       WHERE establishment_id = ? AND magic_token_hash = ? AND status = 'active' AND access_scope = 'sales'`
    ).get(establishment.id, hashResetToken(token));
    if (!viewer) return res.status(401).json({ message: 'El enlace de acceso no es valido o fue desactivado' });
    const role = ticketingRoleForScope(viewer.access_scope);
    return res.json({
      token: createToken({ role, validatorId: viewer.id, establishmentId: establishment.id, username: viewer.username }),
      user: {
        id: viewer.id,
        username: viewer.username,
        role,
        name: viewer.name,
        establishment_id: establishment.id,
        establishment_name: establishment.name,
        establishment_display_name: establishment.display_name || establishment.name,
        establishment_module_type: 'ticketing'
      }
    });
  });

  function expireOldOrders(establishmentId) {
    db.prepare(
      `UPDATE ticketing_orders
       SET payment_status = 'expired', updated_at = datetime('now', 'localtime')
       WHERE establishment_id = ? AND payment_status = 'pending'
         AND expires_at IS NOT NULL AND expires_at < datetime('now', 'localtime')`
    ).run(establishmentId);
  }

  function availableForType(ticketType) {
    const reserved = db.prepare(
      `SELECT COALESCE(SUM(items.quantity), 0) AS total
       FROM ticketing_order_items AS items
       JOIN ticketing_orders AS orders ON orders.id = items.order_id
       WHERE items.ticket_type_id = ? AND orders.payment_status = 'pending'
         AND (orders.expires_at IS NULL OR orders.expires_at >= datetime('now', 'localtime'))`
    ).get(ticketType.id).total;
    return Math.max(0, Number(ticketType.stock || 0) - Number(ticketType.sold || 0) - Number(reserved || 0));
  }

  function orderDetails(orderId) {
    const order = db.prepare(
      `SELECT orders.*, strftime('%Y-%m-%dT%H:%M:%SZ', orders.expires_at, 'utc') AS expires_at_iso,
              events.title AS event_title, events.slug AS event_slug,
              events.event_date, events.venue, events.city,
              customers.id AS customer_id, customers.name AS customer_name,
              customers.email AS customer_email, customers.cedula AS customer_cedula,
              customers.phone AS customer_phone
       FROM ticketing_orders AS orders
       JOIN ticketing_events AS events ON events.id = orders.event_id
       JOIN ticketing_customers AS customers ON customers.id = orders.customer_id
       WHERE orders.id = ?`
    ).get(orderId);
    if (!order) return null;
    const items = db.prepare(
      `SELECT * FROM ticketing_order_items WHERE order_id = ? ORDER BY id`
    ).all(orderId);
    const tickets = db.prepare(
      `SELECT tickets.*, items.ticket_name
       FROM ticketing_tickets AS tickets
       JOIN ticketing_order_items AS items ON items.id = tickets.order_item_id
       WHERE tickets.order_id = ? ORDER BY tickets.id`
    ).all(orderId);
    return { ...order, items, tickets, tiktok_purchase: browserPurchase(db, orderId), ...(order.payment_method === 'transfer' ? {
      transfer: transferInstructions(transferSettings(db, order.establishment_id, order.event_id), order)
    } : {}) };
  }

  async function sendTicketEmail(orderId, options = {}) {
    const transporter = ticketingTransporter();
    const order = orderDetails(orderId);
    if (!transporter || !order?.customer_email || !order.tickets.length) {
      return { sent: false, reason: 'SMTP no configurado o entrada no disponible' };
    }
    const ticketCards = [];
    for (const [index, ticket] of order.tickets.entries()) {
      const ticketUrl = `${publicAppUrl()}/tickets/entrada/${encodeURIComponent(ticket.code)}`;
      ticketCards.push(`
        <div style="margin:18px 0;padding:22px;border:1px solid #e5e7eb;border-radius:12px;background:#fff">
          <p style="margin:0;color:#6b7280;font-size:12px;text-transform:uppercase">Entrada ${index + 1}</p>
          <h2 style="margin:6px 0 2px;color:#111">${order.event_title}</h2>
          <p style="margin:0 0 14px;color:#555">${ticket.ticket_name} · ${order.venue || 'Lugar por confirmar'} · ${order.city || ''}</p>
          <p style="text-align:center;margin:22px 0">
            <a href="${ticketUrl}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:700">Ver mi entrada y QR</a>
          </p>
          <p style="text-align:center;margin:12px 0 0;color:#6b7280;font-size:12px">Por seguridad, inicia sesión con la cuenta que realizó la compra.</p>
        </div>`);
    }
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: order.customer_email,
      subject: options.subject || `Tus entradas ProTickets · ${order.order_number}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;background:#f6f6f6;padding:24px;color:#111">
          <div style="background:#111;color:#fff;padding:18px 22px;border-radius:12px">
            <strong style="font-size:22px">ProTickets</strong>
            <p style="margin:5px 0 0;color:#ddd">${options.heading || 'Tu compra fue confirmada'}</p>
          </div>
          <p>${options.intro || `Hola ${order.customer_name}, tu pago del pedido <strong>${order.order_number}</strong> fue confirmado.`}</p>
          ${ticketCards.join('')}
          <p style="font-size:13px;color:#6b7280">Presenta cada QR desde tu cuenta. El enlace no mostrará la entrada a otra persona, aunque lo reciba o lo copie.</p>
        </div>`
    });
    db.prepare("UPDATE ticketing_orders SET email_sent_at = datetime('now', 'localtime') WHERE id = ?").run(orderId);
    return { sent: true };
  }

  async function sendTicketCancellationEmail(orderId) {
    const transporter = ticketingTransporter();
    const order = orderDetails(orderId);
    if (!transporter || !order?.customer_email) {
      return { sent: false, reason: 'SMTP no configurado o correo no disponible' };
    }
    const reason = order.cancellation_reason || 'Falta de pago';
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: order.customer_email,
      subject: `Boletos suspendidos · ${order.order_number}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;background:#f6f6f6;padding:24px;color:#111">
          <div style="background:#111;color:#fff;padding:18px 22px;border-radius:12px">
            <strong style="font-size:22px">ProTickets</strong>
            <p style="margin:5px 0 0;color:#ddd">Aviso importante sobre tus boletos</p>
          </div>
          <div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;margin-top:18px;padding:22px">
            <p>Hola <strong>${escapeHtml(order.customer_name)}</strong>,</p>
            <p style="line-height:1.6">Lamentamos informarte que los boletos QR correspondientes al pedido <strong>${escapeHtml(order.order_number)}</strong> han sido suspendidos debido a que no se registró el pago.</p>
            <p style="line-height:1.6">Estos códigos QR ya no son válidos y no permitirán el ingreso al evento.</p>
            <p style="line-height:1.6">Si deseas realizar una nueva compra, por favor genera un nuevo pedido desde ProTickets y completa el pago correspondiente.</p>
            <div style="margin-top:18px;padding:14px 16px;border-radius:9px;background:#fff1f2;color:#9f1239"><strong>Motivo:</strong> ${escapeHtml(reason)}</div>
          </div>
          <p style="font-size:12px;color:#6b7280;text-align:center">Gracias por tu comprensión.</p>
        </div>`
    });
    db.prepare("UPDATE ticketing_orders SET cancellation_email_sent_at = datetime('now', 'localtime') WHERE id = ?").run(orderId);
    return { sent: true };
  }

  async function confirmOrder(orderId, checkedBy = 'Administrador', provider = 'manual', reference = '') {
    const result = db.transaction(() => {
      const order = db.prepare('SELECT * FROM ticketing_orders WHERE id = ?').get(orderId);
      if (!order) throw new Error('Pedido no encontrado');
      if (order.payment_status === 'paid') return order;
      if (!(provider === 'transfer' ? ['pending', 'expired'] : ['pending', 'rejected']).includes(order.payment_status)) throw new Error('Este pedido no puede confirmarse');
      const items = db.prepare('SELECT * FROM ticketing_order_items WHERE order_id = ?').all(order.id);
      for (const item of items) {
        const type = db.prepare('SELECT * FROM ticketing_ticket_types WHERE id = ?').get(item.ticket_type_id);
        if (!type || Number(type.sold) + Number(item.quantity) > Number(type.stock)) {
          throw new Error(`No hay stock suficiente en ${item.ticket_name}`);
        }
        if (provider === 'transfer') {
          const reserved = db.prepare(`SELECT COALESCE(SUM(i.quantity), 0) AS quantity FROM ticketing_order_items i
            JOIN ticketing_orders o ON o.id = i.order_id WHERE i.ticket_type_id = ? AND o.id != ?
            AND o.payment_status = 'pending' AND (o.expires_at IS NULL OR o.expires_at >= datetime('now', 'localtime'))`)
            .get(type.id, order.id).quantity;
          if (Number(type.stock) - Number(type.sold) - reserved < Number(item.quantity)) {
            throw new Error('La reserva vencio y no hay disponibilidad libre. Revisa el pago para gestionar la devolucion.');
          }
        }
      }
      if (provider === 'transfer') {
        if (!reference) throw new Error('Registra la referencia bancaria del comprobante');
        const duplicate = db.prepare('SELECT id FROM ticketing_orders WHERE establishment_id = ? AND transfer_reference = ? AND id != ?').get(order.establishment_id, reference, order.id);
        if (duplicate) throw new Error('Esta referencia bancaria ya fue utilizada en otro pedido');
        db.prepare('UPDATE ticketing_orders SET transfer_reference = ?, transfer_checked_by = ? WHERE id = ?').run(reference, checkedBy, order.id);
      }
      db.prepare(
        `UPDATE ticketing_orders
         SET payment_status = 'paid', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(order.id);
      const insertTicket = db.prepare(
        `INSERT INTO ticketing_tickets
         (establishment_id, event_id, order_id, order_item_id, customer_id, code, status)
         VALUES (?, ?, ?, ?, ?, ?, 'valid')`
      );
      for (const item of items) {
        db.prepare(
          `UPDATE ticketing_ticket_types
           SET sold = sold + ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
        ).run(item.quantity, item.ticket_type_id);
        for (let index = 0; index < Number(item.quantity); index += 1) {
          const code = `PT-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
          insertTicket.run(order.establishment_id, order.event_id, order.id, item.id, order.customer_id, code);
        }
      }
      db.prepare(
        `INSERT INTO ticketing_payment_events
         (establishment_id, order_id, provider, event_status, payload)
         VALUES (?, ?, ?, 'paid', ?)`
      ).run(order.establishment_id, order.id, provider, JSON.stringify({ checked_by: checkedBy }));
      enqueueTikTokPurchase(db, order.id);
      return order;
    })();
    const confirmedOrder = orderDetails(result.id);
    if (confirmedOrder?.email_sent_at) {
      return { order: confirmedOrder, email: { sent: true, already_sent: true } };
    }
    if (!emailDeliveries.has(result.id)) {
      const delivery = sendTicketEmail(result.id).catch((error) => ({ sent: false, reason: error.message }));
      emailDeliveries.set(result.id, delivery);
      delivery.finally(() => emailDeliveries.delete(result.id));
    }
    const email = await emailDeliveries.get(result.id);
    return { order: orderDetails(result.id), email };
  }

  app.get('/api/ticketing/public/tracking', (_req, res) => {
    const establishment = ticketingEstablishment(db);
    res.set('Cache-Control', 'no-store').json(establishment ? publicTrackingSettings(db, establishment.id) : { tiktok_pixel_id: '' });
  });

  app.get('/api/ticketing/admin/tracking-settings', requireTicketAdmin, (req, res) => {
    res.json(trackingDiagnostics(db, req.ticketEstablishment.id));
  });

  app.put('/api/ticketing/admin/tracking-settings', requireTicketAdmin, (req, res) => {
    try {
      saveTrackingSettings(db, req.ticketEstablishment.id, req.body);
      res.json(trackingDiagnostics(db, req.ticketEstablishment.id));
    } catch (error) { res.status(400).json({ message: error.message }); }
  });

  app.get('/api/ticketing/public/home', (_req, res) => {
    const establishment = ticketingEstablishment(db);
    if (!establishment) return res.status(404).json({ message: 'ProTickets no disponible' });
    expireOldOrders(establishment.id);
    const events = db.prepare(
      `${eventSelect()}
       FROM ticketing_events AS events
       WHERE events.establishment_id = ? AND events.status IN ('published', 'sold_out')
       ORDER BY events.featured DESC, COALESCE(events.event_date, '9999-12-31'), events.id DESC`
    ).all(establishment.id);
    const banners = db.prepare(
      `SELECT * FROM ticketing_banners
       WHERE establishment_id = ? AND status = 'active'
       ORDER BY sort_order, id DESC`
    ).all(establishment.id);
    res.json({
      brand: { name: establishment.display_name || 'ProTickets', logo_url: establishment.logo_url || '/protickets/protickets-logo.png' },
      google_client_id: process.env.GOOGLE_CLIENT_ID || '',
      events,
      banners
    });
  });

  app.get('/api/ticketing/public/events/:slug', (req, res) => {
    const establishment = ticketingEstablishment(db);
    if (!establishment) return res.status(404).json({ message: 'ProTickets no disponible' });
    expireOldOrders(establishment.id);
    const event = db.prepare(
      `${eventSelect()}
       FROM ticketing_events AS events
       WHERE events.establishment_id = ? AND events.slug = ? AND events.status IN ('published', 'sold_out')`
    ).get(establishment.id, req.params.slug);
    if (!event) return res.status(404).json({ message: 'Evento no encontrado' });
    const ticketTypes = db.prepare(
      `SELECT * FROM ticketing_ticket_types
       WHERE event_id = ? AND status != 'inactive'
       ORDER BY sort_order, price, id`
    ).all(event.id).map((type) => ({ ...type, available: availableForType(type) }));
    const transfer = transferSettings(db, establishment.id, event.id);
    res.json({ ...event, service_fee_rate: ticketingServiceFeeRate(), ticket_types: ticketTypes,
      transfer_enabled: transfer.ready, transfer_minutes: transfer.transfer_minutes });
  });

  app.get('/api/ticketing/public/tickets/:code', requireTicketCustomer, (req, res) => {
    const ticket = db.prepare(
      `SELECT tickets.code, tickets.status, tickets.used_at, items.ticket_name,
              events.title AS event_title, events.event_date, events.venue, events.city,
              customers.name AS customer_name, orders.order_number
       FROM ticketing_tickets AS tickets
       JOIN ticketing_order_items AS items ON items.id = tickets.order_item_id
       JOIN ticketing_events AS events ON events.id = tickets.event_id
       JOIN ticketing_customers AS customers ON customers.id = tickets.customer_id
       JOIN ticketing_orders AS orders ON orders.id = tickets.order_id
       WHERE tickets.code = ? AND tickets.customer_id = ? AND tickets.establishment_id = ?`
    ).get(cleanText(req.params.code, 80).toUpperCase(), req.ticketCustomer.id, req.ticketCustomer.establishment_id);
    if (!ticket) return res.status(404).json({ message: 'Esta entrada no está disponible en tu cuenta' });
    res.json(ticket);
  });

  app.get('/api/ticketing/public/tickets/:code/qr', requireTicketCustomer, async (req, res) => {
    const code = cleanText(req.params.code, 80).toUpperCase();
    const ticket = db.prepare(
      `SELECT code FROM ticketing_tickets
       WHERE code = ? AND customer_id = ? AND establishment_id = ?`
    ).get(code, req.ticketCustomer.id, req.ticketCustomer.establishment_id);
    if (!ticket) return res.status(404).json({ message: 'Esta entrada no está disponible en tu cuenta' });
    try {
      const ticketUrl = `${publicAppUrl()}/tickets/entrada/${encodeURIComponent(ticket.code)}`;
      const png = await QRCode.toBuffer(ticketUrl, {
        width: 720,
        margin: 3,
        errorCorrectionLevel: 'H',
        color: { dark: '#090b0d', light: '#ffffff' }
      });
      res.set({
        'Cache-Control': 'private, max-age=300',
        'Content-Disposition': `inline; filename="entrada-${ticket.code}.png"`,
        'Content-Type': 'image/png'
      });
      return res.send(png);
    } catch (error) {
      return res.status(500).json({ message: 'No se pudo generar el código QR' });
    }
  });

  app.post('/api/ticketing/auth/register', (req, res) => {
    const establishment = ticketingEstablishment(db);
    if (!establishment) return res.status(404).json({ message: 'ProTickets no disponible' });
    const name = cleanText(req.body.name, 120);
    const email = cleanEmail(req.body.email);
    const password = String(req.body.password || '');
    if (name.length < 3) return res.status(400).json({ message: 'Ingresa tus nombres completos' });
    if (!validEmail(email)) return res.status(400).json({ message: 'Ingresa un correo valido' });
    if (password.length < 8) return res.status(400).json({ message: 'La contrasena debe tener al menos 8 caracteres' });
    const existing = db.prepare(
      'SELECT id FROM ticketing_customers WHERE establishment_id = ? AND email = ?'
    ).get(establishment.id, email);
    if (existing) return res.status(409).json({ message: 'Ya existe una cuenta con este correo' });
    const result = db.prepare(
      `INSERT INTO ticketing_customers
       (establishment_id, name, email, cedula, phone, password_hash)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      establishment.id,
      name,
      email,
      cleanText(req.body.cedula, 30),
      cleanText(req.body.phone, 30),
      hashPassword(password)
    );
    const customer = db.prepare('SELECT * FROM ticketing_customers WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({
      token: createToken({ role: 'ticket_customer', customerId: customer.id, establishmentId: establishment.id, email }),
      customer: customerResponse(customer)
    });
  });

  app.post('/api/ticketing/auth/login', (req, res) => {
    const establishment = ticketingEstablishment(db);
    const email = cleanEmail(req.body.email);
    const customer = establishment && db.prepare(
      `SELECT * FROM ticketing_customers
       WHERE establishment_id = ? AND email = ? AND status = 'active'`
    ).get(establishment.id, email);
    if (!customer || !verifyPassword(req.body.password, customer.password_hash)) {
      return res.status(401).json({ message: 'Correo o contrasena incorrectos' });
    }
    res.json({
      token: createToken({ role: 'ticket_customer', customerId: customer.id, establishmentId: establishment.id, email }),
      customer: customerResponse(customer)
    });
  });

  app.post('/api/ticketing/auth/forgot-password', async (req, res) => {
    const establishment = ticketingEstablishment(db);
    const email = cleanEmail(req.body.email);
    const genericMessage = 'Si el correo esta registrado, recibiras un enlace para cambiar tu contrasena.';
    if (!validEmail(email)) return res.status(400).json({ message: 'Ingresa un correo valido' });

    const customer = establishment && db.prepare(
      `SELECT * FROM ticketing_customers
       WHERE establishment_id = ? AND email = ? AND status = 'active'`
    ).get(establishment.id, email);
    if (!customer) return res.json({ message: genericMessage });

    db.prepare(
      `DELETE FROM ticketing_password_resets
       WHERE expires_at < datetime('now', 'localtime') OR used_at IS NOT NULL`
    ).run();
    const recentRequest = db.prepare(
      `SELECT id FROM ticketing_password_resets
       WHERE customer_id = ? AND used_at IS NULL
         AND created_at >= datetime('now', 'localtime', '-2 minutes')
       ORDER BY id DESC LIMIT 1`
    ).get(customer.id);
    if (recentRequest) return res.json({ message: genericMessage });

    const token = crypto.randomBytes(32).toString('hex');
    const reset = db.prepare(
      `INSERT INTO ticketing_password_resets
       (establishment_id, customer_id, token_hash, expires_at)
       VALUES (?, ?, ?, datetime('now', 'localtime', '+1 hour'))`
    ).run(establishment.id, customer.id, hashResetToken(token));
    const resetUrl = `${publicAppUrl()}/tickets/restablecer-contrasena?token=${encodeURIComponent(token)}`;

    try {
      const transporter = ticketingTransporter();
      if (!transporter) throw new Error('SMTP no configurado');
      const safeName = escapeHtml(customer.name);
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: customer.email,
        subject: 'Recupera tu contrasena de ProTickets',
        text: `Hola ${customer.name},\n\nAbre este enlace para crear una nueva contrasena de ProTickets:\n${resetUrl}\n\nEl enlace vence en 60 minutos y solo puede utilizarse una vez. Si no solicitaste este cambio, ignora este correo.`,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171719">
          <h2 style="margin-bottom:8px">Recupera tu contrasena</h2>
          <p>Hola ${safeName}, recibimos una solicitud para cambiar tu contrasena de ProTickets.</p>
          <p style="margin:28px 0"><a href="${resetUrl}" style="background:#ed1c2f;color:#fff;padding:13px 22px;border-radius:6px;text-decoration:none;font-weight:700">Crear nueva contrasena</a></p>
          <p style="color:#6f7076;font-size:13px">Este enlace vence en 60 minutos y solo puede utilizarse una vez. Si no solicitaste este cambio, puedes ignorar este correo.</p>
        </div>`
      });
    } catch (error) {
      db.prepare('DELETE FROM ticketing_password_resets WHERE id = ?').run(reset.lastInsertRowid);
      console.error('No se pudo enviar la recuperacion de ProTickets:', error.message);
    }
    res.json({ message: genericMessage });
  });

  app.post('/api/ticketing/auth/reset-password', (req, res) => {
    const establishment = ticketingEstablishment(db);
    const token = cleanText(req.body.token, 180);
    const password = String(req.body.password || '');
    if (!token) return res.status(400).json({ message: 'El enlace de recuperacion no es valido' });
    if (password.length < 8) return res.status(400).json({ message: 'La contrasena debe tener al menos 8 caracteres' });

    const reset = establishment && db.prepare(
      `SELECT resets.id, resets.customer_id
       FROM ticketing_password_resets AS resets
       JOIN ticketing_customers AS customers ON customers.id = resets.customer_id
       WHERE resets.establishment_id = ? AND resets.token_hash = ?
         AND resets.used_at IS NULL
         AND resets.expires_at >= datetime('now', 'localtime')
         AND customers.status = 'active'`
    ).get(establishment.id, hashResetToken(token));
    if (!reset) return res.status(400).json({ message: 'Este enlace vencio o ya fue utilizado. Solicita uno nuevo.' });

    db.transaction(() => {
      db.prepare(
        `UPDATE ticketing_customers
         SET password_hash = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ? AND establishment_id = ?`
      ).run(hashPassword(password), reset.customer_id, establishment.id);
      db.prepare(
        `UPDATE ticketing_password_resets
         SET used_at = datetime('now', 'localtime')
         WHERE customer_id = ? AND used_at IS NULL`
      ).run(reset.customer_id);
    })();
    res.json({ message: 'Tu contrasena fue actualizada. Ya puedes ingresar a ProTickets.' });
  });

  app.post('/api/ticketing/auth/google', async (req, res) => {
    const establishment = ticketingEstablishment(db);
    const credential = cleanText(req.body.credential, 5000);
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    if (!establishment || !credential || !clientId) {
      return res.status(400).json({ message: 'Ingreso con Google aun no configurado' });
    }
    try {
      const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      const profile = await response.json();
      if (!response.ok || profile.aud !== clientId || !profile.email_verified) {
        return res.status(401).json({ message: 'No se pudo validar la cuenta de Google' });
      }
      const email = cleanEmail(profile.email);
      let customer = db.prepare(
        'SELECT * FROM ticketing_customers WHERE establishment_id = ? AND email = ?'
      ).get(establishment.id, email);
      if (!customer) {
        const result = db.prepare(
          `INSERT INTO ticketing_customers (establishment_id, name, email, google_sub)
           VALUES (?, ?, ?, ?)`
        ).run(establishment.id, cleanText(profile.name || email.split('@')[0], 120), email, cleanText(profile.sub, 180));
        customer = db.prepare('SELECT * FROM ticketing_customers WHERE id = ?').get(result.lastInsertRowid);
      } else if (!customer.google_sub) {
        db.prepare("UPDATE ticketing_customers SET google_sub = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
          .run(cleanText(profile.sub, 180), customer.id);
      }
      res.json({
        token: createToken({ role: 'ticket_customer', customerId: customer.id, establishmentId: establishment.id, email }),
        customer: customerResponse(customer)
      });
    } catch {
      res.status(502).json({ message: 'No se pudo conectar con Google' });
    }
  });

  app.get('/api/ticketing/me', requireTicketCustomer, (req, res) => {
    res.json({ customer: customerResponse(req.ticketCustomer) });
  });

  app.get('/api/ticketing/me/orders', requireTicketCustomer, (req, res) => {
    expireOldOrders(req.ticketCustomer.establishment_id);
    const orders = db.prepare(
      `SELECT orders.*, events.title AS event_title, events.slug AS event_slug,
              events.event_date, events.venue, events.city, events.card_image_url
       FROM ticketing_orders AS orders
       JOIN ticketing_events AS events ON events.id = orders.event_id
       WHERE orders.customer_id = ? AND orders.payment_status IN ('pending', 'paid')
       ORDER BY orders.id DESC`
    ).all(req.ticketCustomer.id).map((order) => orderDetails(order.id));
    res.json(orders);
  });

  app.delete('/api/ticketing/me/orders/:id', requireTicketCustomer, (req, res) => {
    expireOldOrders(req.ticketCustomer.establishment_id);
    const order = db.prepare(
      `SELECT id, payment_status FROM ticketing_orders
       WHERE id = ? AND customer_id = ? AND establishment_id = ?`
    ).get(req.params.id, req.ticketCustomer.id, req.ticketCustomer.establishment_id);
    if (!order) return res.status(404).json({ message: 'Pedido no encontrado' });
    if (order.payment_status !== 'pending') {
      return res.status(409).json({ message: 'Solo puedes quitar pedidos pendientes de pago' });
    }
    db.prepare(
      `UPDATE ticketing_orders
       SET payment_status = 'rejected', updated_at = datetime('now', 'localtime')
       WHERE id = ? AND customer_id = ? AND payment_status = 'pending'`
    ).run(order.id, req.ticketCustomer.id);
    res.json({ ok: true });
  });

  app.post('/api/ticketing/orders', requireTicketCustomer, async (req, res) => {
    const establishment = ticketingEstablishment(db);
    if (!establishment || establishment.id !== req.ticketCustomer.establishment_id) return res.status(403).json({ message: 'Negocio no disponible' });
    const paymentMethod = req.body.payment_method || 'payphone';
    if (!['payphone', 'transfer'].includes(paymentMethod)) return res.status(400).json({ message: 'Forma de pago no valida' });
    expireOldOrders(establishment.id);
    const ticketTypeId = Number(req.body.ticket_type_id || 0);
    const quantity = Number(req.body.quantity || 1);
    if (!Number.isSafeInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Cantidad no valida' });
    const ticketType = db.prepare(
      `SELECT types.*, events.establishment_id, events.title AS event_title,
              events.status AS event_status, events.sales_enabled, events.payment_enabled,
              events.is_past, events.bendo_payment_url
       FROM ticketing_ticket_types AS types
       JOIN ticketing_events AS events ON events.id = types.event_id
       WHERE types.id = ? AND events.establishment_id = ?`
    ).get(ticketTypeId, establishment.id);
    if (!ticketType || ticketType.event_status !== 'published' || ticketType.status !== 'active') {
      return res.status(404).json({ message: 'Localidad no disponible' });
    }
    if (!Number(ticketType.sales_enabled)) {
      return res.status(409).json({ message: 'La venta de este evento aun no esta habilitada' });
    }
    if (Number(ticketType.is_past)) {
      return res.status(409).json({ message: 'Este evento ya finalizo' });
    }
    if (!Number(ticketType.payment_enabled)) {
      return res.status(409).json({ message: 'El pago de este evento se habilitara proximamente' });
    }
    const settings = transferSettings(db, establishment.id, ticketType.event_id);
    if (paymentMethod === 'transfer' && !settings.ready) return res.status(409).json({ message: 'La transferencia no esta habilitada para este evento' });
    if (paymentMethod === 'transfer') {
      const existing = db.prepare(`SELECT id FROM ticketing_orders WHERE customer_id = ? AND event_id = ?
        AND payment_method = 'transfer' AND payment_status = 'pending'`).get(req.ticketCustomer.id, ticketType.event_id);
      if (existing) return res.status(409).json({ message: 'Ya tienes una reserva por transferencia para este evento. Revisala o quitala en Mis pedidos antes de crear otra.' });
    }
    if (quantity > Number(ticketType.max_per_order || 6)) {
      return res.status(400).json({ message: `Puedes comprar maximo ${ticketType.max_per_order} entradas por pedido` });
    }
    if (quantity > availableForType(ticketType)) {
      return res.status(409).json({ message: 'No hay suficientes entradas disponibles' });
    }
    const buyer = req.body.customer || {};
    const buyerName = cleanText(buyer.name, 120);
    const buyerCedula = cleanText(buyer.cedula, 30);
    const buyerPhone = cleanText(buyer.phone, 30);
    if (buyerName || buyerCedula || buyerPhone) {
      db.prepare(
        `UPDATE ticketing_customers
         SET name = COALESCE(NULLIF(?, ''), name), cedula = COALESCE(NULLIF(?, ''), cedula),
             phone = COALESCE(NULLIF(?, ''), phone), updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(buyerName, buyerCedula, buyerPhone, req.ticketCustomer.id);
    }
    const subtotal = money(ticketType.price * quantity);
    const fee = paymentMethod === 'transfer' ? money(subtotal * 0.05) : serviceFeeFor(subtotal);
    const total = money(subtotal + fee);
    const orderNumber = `PT-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiresAt = db.prepare("SELECT datetime('now', 'localtime', ?) AS value")
      .get(`+${paymentMethod === 'transfer' ? settings.transfer_minutes : 10} minutes`).value;
    const orderId = db.transaction(() => {
      const result = db.prepare(
        `INSERT INTO ticketing_orders
         (establishment_id, event_id, customer_id, order_number, subtotal, service_fee,
          total, payment_status, payment_url, external_reference, expires_at, payment_method, provider_fee_rate)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`
      ).run(
        establishment.id,
        ticketType.event_id,
        req.ticketCustomer.id,
        orderNumber,
        subtotal,
        fee,
        total,
        null,
        orderNumber,
        expiresAt,
        paymentMethod,
        paymentMethod === 'transfer' ? 0 : settings.payphone_fee_percent
      );
      db.prepare(
        `INSERT INTO ticketing_order_items
         (order_id, ticket_type_id, ticket_name, quantity, unit_price, unit_fee)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(result.lastInsertRowid, ticketType.id, ticketType.name, quantity, ticketType.price, money(fee / quantity));
      saveOrderAttribution(db, result.lastInsertRowid, req);
      return result.lastInsertRowid;
    })();
    if (paymentMethod === 'transfer') return res.status(201).json(orderDetails(orderId));
    try {
      const payment = await createPayPhonePayment({
        orderNumber,
        eventTitle: ticketType.event_title,
        ticketName: ticketType.name,
        quantity,
        subtotal,
        fee,
        total
      });
      db.prepare(
        `UPDATE ticketing_orders SET payment_url = ?, external_reference = ?,
         updated_at = datetime('now', 'localtime') WHERE id = ?`
      ).run(payment.paymentUrl, payment.providerReference, orderId);
      return res.status(201).json(orderDetails(orderId));
    } catch (error) {
      db.transaction(() => {
        db.prepare('DELETE FROM ticketing_order_items WHERE order_id = ?').run(orderId);
        db.prepare("DELETE FROM ticketing_orders WHERE id = ? AND payment_status = 'pending'").run(orderId);
      })();
      console.error('PayPhone checkout:', error.message);
      return res.status(502).json({ message: 'No fue posible iniciar el pago con PayPhone. Intenta nuevamente.' });
    }
  });

  app.get('/api/ticketing/transfers', requireTransferAccess, (req, res) => {
    expireOldOrders(req.ticketEstablishment.id);
    res.json(db.prepare(`SELECT o.*, e.title AS event_title, c.name AS customer_name, c.email AS customer_email,
      (SELECT GROUP_CONCAT(ticket_name || ' x' || quantity, ', ') FROM ticketing_order_items WHERE order_id = o.id) AS detail
      FROM ticketing_orders o JOIN ticketing_events e ON e.id = o.event_id JOIN ticketing_customers c ON c.id = o.customer_id
      WHERE o.establishment_id = ? AND o.payment_method = 'transfer' ORDER BY o.id DESC`).all(req.ticketEstablishment.id));
  });

  app.post('/api/ticketing/transfers/:id/confirm', requireTransferAccess, async (req, res) => {
    expireOldOrders(req.ticketEstablishment.id);
    const order = db.prepare("SELECT * FROM ticketing_orders WHERE id = ? AND establishment_id = ? AND payment_method = 'transfer'")
      .get(req.params.id, req.ticketEstablishment.id);
    if (!order) return res.status(404).json({ message: 'Transferencia no encontrada' });
    try {
      res.json(await confirmOrder(order.id, validationUser(req), 'transfer', cleanText(req.body.reference, 120).toUpperCase()));
    } catch (error) { res.status(409).json({ message: error.message }); }
  });

  app.post('/api/ticketing/transfers/:id/reject', requireTransferAccess, (req, res) => {
    const order = db.prepare("SELECT * FROM ticketing_orders WHERE id = ? AND establishment_id = ? AND payment_method = 'transfer'")
      .get(req.params.id, req.ticketEstablishment.id);
    if (!order || !['pending', 'expired'].includes(order.payment_status)) return res.status(409).json({ message: 'Pedido no disponible para rechazar' });
    db.transaction(() => {
      db.prepare("UPDATE ticketing_orders SET payment_status = 'rejected', updated_at = datetime('now','localtime') WHERE id = ?").run(order.id);
      db.prepare(`INSERT INTO ticketing_payment_events (establishment_id, order_id, provider, event_status, payload)
        VALUES (?, ?, 'transfer', 'rejected', ?)`).run(order.establishment_id, order.id, JSON.stringify({ checked_by: validationUser(req), note: cleanText(req.body.note, 500) }));
    })();
    res.json({ ok: true });
  });

  app.get('/api/ticketing/admin/payment-settings', requireTicketAdmin, (req, res) => {
    res.json({ settings: transferSettings(db, req.ticketEstablishment.id), events: db.prepare(
      'SELECT id, title, transfer_qr_url FROM ticketing_events WHERE establishment_id = ? ORDER BY id DESC'
    ).all(req.ticketEstablishment.id) });
  });

  app.put('/api/ticketing/admin/payment-settings', requireTicketAdmin, (req, res) => {
    const current = transferSettings(db, req.ticketEstablishment.id);
    const body = { ...current, ...req.body };
    const minutes = Number(body.transfer_minutes);
    const feePercent = Number(body.payphone_fee_percent);
    let whatsapp = cleanText(body.whatsapp, 40).replace(/\D/g, '');
    if (/^0\d{9}$/.test(whatsapp)) whatsapp = `593${whatsapp.slice(1)}`;
    if (!/^\d{10,15}$/.test(whatsapp)) return res.status(400).json({ message: 'WhatsApp no valido' });
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) return res.status(400).json({ message: 'El plazo debe estar entre 5 y 1440 minutos' });
    if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent > 100) return res.status(400).json({ message: 'Comision no valida' });
    let event;
    if (body.event_id) {
      event = db.prepare('SELECT id FROM ticketing_events WHERE id = ? AND establishment_id = ?').get(body.event_id, req.ticketEstablishment.id);
      if (!event) return res.status(404).json({ message: 'Evento no encontrado' });
      if (body.event_qr_url && !/^(\/protickets\/|data:image\/(png|jpeg|webp);base64,)/.test(body.event_qr_url)) return res.status(400).json({ message: 'Carga el QR como imagen PNG, JPG o WebP' });
      if (String(body.event_qr_url || '').length > 4000000) return res.status(400).json({ message: 'La imagen del QR es demasiado grande' });
    }
    db.transaction(() => {
      db.prepare(`UPDATE ticketing_payment_settings SET transfer_enabled = ?, beneficiary = ?, bank_name = ?, identification = ?,
        account_number = ?, account_type = ?, whatsapp = ?, transfer_minutes = ?, payphone_fee_percent = ? WHERE establishment_id = ?`)
        .run(body.transfer_enabled ? 1 : 0, cleanText(body.beneficiary, 120), cleanText(body.bank_name, 120), cleanText(body.identification, 30),
          cleanText(body.account_number, 50), cleanText(body.account_type, 50), whatsapp, minutes, feePercent, req.ticketEstablishment.id);
      if (event) db.prepare('UPDATE ticketing_events SET transfer_qr_url = ? WHERE id = ?').run(body.event_qr_url || '', event.id);
    })();
    res.json({ ok: true });
  });

  app.get('/api/ticketing/viewer/sales', requireSalesViewerAccess, (req, res) => {
    const eventIds = req.user?.role === 'ticket_sales_viewer'
      ? req.ticketEventScope
      : db.prepare("SELECT id FROM ticketing_events WHERE establishment_id = ? AND slug IN ('jose-andrea-loja-2026', 'jose-andrea-macas-2026') ORDER BY id").all(req.ticketEstablishment.id).map((row) => row.id);
    if (!eventIds.length) return res.status(403).json({ message: 'Este usuario no tiene eventos asignados' });
    const placeholders = eventIds.map(() => '?').join(',');
    const events = db.prepare(
      `SELECT id, title, city, venue, event_date, hero_image_url, card_image_url
       FROM ticketing_events WHERE establishment_id = ? AND id IN (${placeholders}) ORDER BY event_date, id`
    ).all(req.ticketEstablishment.id, ...eventIds);
    if (!events.length) return res.status(404).json({ message: 'No se encontraron los eventos asignados' });
    const allowedIds = events.map((event) => event.id);
    const allowedPlaceholders = allowedIds.map(() => '?').join(',');
    const orders = db.prepare(
      `SELECT o.*, e.title AS event_title FROM ticketing_orders o
       JOIN ticketing_events e ON e.id = o.event_id
       WHERE o.establishment_id = ? AND o.payment_status = 'paid' AND o.event_id IN (${allowedPlaceholders}) ORDER BY o.id`
    ).all(req.ticketEstablishment.id, ...allowedIds);
    const items = db.prepare(
      `SELECT i.* FROM ticketing_order_items i JOIN ticketing_orders o ON o.id = i.order_id
       WHERE o.establishment_id = ? AND o.payment_status = 'paid' AND o.event_id IN (${allowedPlaceholders})`
    ).all(req.ticketEstablishment.id, ...allowedIds);
    const settings = transferSettings(db, req.ticketEstablishment.id);
    const eventReports = events.map((event) => {
      const eventOrders = orders.filter((order) => Number(order.event_id) === Number(event.id));
      const orderIds = new Set(eventOrders.map((order) => order.id));
      const eventItems = items.filter((item) => orderIds.has(item.order_id));
      const report = buildTicketSalesReport(eventOrders, eventItems, settings.payphone_fee_percent);
      const ticketTypes = db.prepare(
        `SELECT id, name, price, stock, sold, status FROM ticketing_ticket_types
         WHERE event_id = ? ORDER BY sort_order, id`
      ).all(event.id);
      const localities = ticketTypes.map((type) => {
        const row = report.simple_rows.find((item) => item.locality === type.name);
        const sold = Number(row?.quantity || 0);
        const capacity = Number(type.stock || 0);
        return {
          id: type.id,
          name: type.name,
          price: Number(type.price || 0),
          capacity,
          sold,
          admissions: Number(row?.admissions || sold),
          available: Math.max(0, capacity - sold),
          progress: capacity ? Math.min(100, Math.round((sold / capacity) * 1000) / 10) : 0,
          gross: Number(row?.gross || 0),
          event_net: Number(row?.event_net || 0)
        };
      });
      const capacity = localities.reduce((sum, row) => sum + row.capacity, 0);
      const sold = localities.reduce((sum, row) => sum + row.sold, 0);
      const pending = db.prepare(
        `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS total FROM ticketing_orders
         WHERE establishment_id = ? AND event_id = ? AND payment_status = 'pending'
           AND (expires_at IS NULL OR expires_at >= datetime('now', 'localtime'))`
      ).get(req.ticketEstablishment.id, event.id);
      return {
        ...event,
        image_url: event.card_image_url || event.hero_image_url || '',
        capacity,
        sold,
        available: Math.max(0, capacity - sold),
        progress: capacity ? Math.min(100, Math.round((sold / capacity) * 1000) / 10) : 0,
        orders: report.orders,
        admissions: Number(report.simple_totals.admissions || sold),
        gross: Number(report.simple_totals.gross || 0),
        event_net: Number(report.simple_totals.event_net || 0),
        transfer_total: Number(report.simple_totals.transfer_total || 0),
        payphone_total: Number(report.simple_totals.payphone_total || 0),
        pending_orders: Number(pending.orders || 0),
        pending_total: money(pending.total),
        localities
      };
    });
    const totals = eventReports.reduce((summary, event) => {
      for (const key of ['capacity', 'sold', 'available', 'orders', 'admissions', 'gross', 'event_net', 'transfer_total', 'payphone_total', 'pending_orders', 'pending_total']) {
        summary[key] += Number(event[key] || 0);
      }
      return summary;
    }, { capacity: 0, sold: 0, available: 0, orders: 0, admissions: 0, gross: 0, event_net: 0, transfer_total: 0, payphone_total: 0, pending_orders: 0, pending_total: 0 });
    totals.progress = totals.capacity ? Math.min(100, Math.round((totals.sold / totals.capacity) * 1000) / 10) : 0;
    return res.json({ generated_at: new Date().toISOString(), timezone: 'America/Guayaquil', totals, events: eventReports });
  });

  app.get('/api/ticketing/admin/sales-report', requireTicketAdmin, (req, res) => {
    const from = cleanText(req.query.from, 10);
    const to = cleanText(req.query.to, 10);
    if ([from, to].some((value) => value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)))) || (from && to && from > to)) {
      return res.status(400).json({ message: 'Rango de fechas no valido' });
    }
    const eventId = Number(req.query.event_id || 0);
    const orders = db.prepare(`SELECT o.*, e.title AS event_title FROM ticketing_orders o JOIN ticketing_events e ON e.id = o.event_id
      WHERE o.establishment_id = ? AND o.payment_status = 'paid' AND (? = 0 OR o.event_id = ?)
      AND (? = '' OR date(COALESCE(o.paid_at, o.created_at), '-5 hours') >= ?)
      AND (? = '' OR date(COALESCE(o.paid_at, o.created_at), '-5 hours') <= ?) ORDER BY o.id`)
      .all(req.ticketEstablishment.id, eventId, eventId, from, from, to, to);
    const items = db.prepare(`SELECT i.* FROM ticketing_order_items i JOIN ticketing_orders o ON o.id = i.order_id
      WHERE o.establishment_id = ? AND o.payment_status = 'paid'`).all(req.ticketEstablishment.id);
    const settings = transferSettings(db, req.ticketEstablishment.id);
    res.json({ ...buildTicketSalesReport(orders, items, settings.payphone_fee_percent), from, to,
      timezone: 'America/Guayaquil', generated_at: new Date().toISOString(),
      payphone_fee_percent: settings.payphone_fee_percent,
      events: db.prepare('SELECT id, title FROM ticketing_events WHERE establishment_id = ? ORDER BY id DESC').all(req.ticketEstablishment.id) });
  });

  app.get('/api/ticketing/admin/overview', requireTicketAdmin, (req, res) => {
    const establishment = req.ticketEstablishment;
    expireOldOrders(establishment.id);
    const events = db.prepare(
      `${eventSelect()} FROM ticketing_events AS events
       WHERE events.establishment_id = ? ORDER BY events.id DESC`
    ).all(establishment.id);
    const banners = db.prepare(
      'SELECT * FROM ticketing_banners WHERE establishment_id = ? ORDER BY sort_order, id DESC'
    ).all(establishment.id);
    const orders = db.prepare(
      `SELECT orders.*, events.title AS event_title, customers.id AS customer_id,
              customers.name AS customer_name, customers.email AS customer_email,
              customers.cedula AS customer_cedula, customers.phone AS customer_phone,
              (SELECT GROUP_CONCAT(ticket_name || ' x' || quantity, ', ') FROM ticketing_order_items WHERE order_id = orders.id) AS detail
       FROM ticketing_orders AS orders
       JOIN ticketing_events AS events ON events.id = orders.event_id
       JOIN ticketing_customers AS customers ON customers.id = orders.customer_id
       WHERE orders.establishment_id = ? ORDER BY orders.id DESC LIMIT 250`
    ).all(establishment.id);
    const stats = db.prepare(
      `SELECT
        (SELECT COUNT(*) FROM ticketing_events WHERE establishment_id = ?) AS events,
        (SELECT COUNT(*) FROM ticketing_orders WHERE establishment_id = ? AND payment_status = 'pending') AS pending_orders,
        (SELECT COUNT(*) FROM ticketing_tickets WHERE establishment_id = ? AND status = 'valid') AS valid_tickets,
        (SELECT COALESCE(SUM(total), 0) FROM ticketing_orders WHERE establishment_id = ? AND payment_status = 'paid') AS revenue`
    ).get(establishment.id, establishment.id, establishment.id, establishment.id);
    res.json({ establishment, events, banners, orders, stats });
  });

  app.get('/api/ticketing/admin/orders/:id/details', requireTicketAdmin, (req, res) => {
    const order = orderDetails(Number(req.params.id));
    if (!order || order.establishment_id !== req.ticketEstablishment.id) {
      return res.status(404).json({ message: 'Pedido no encontrado' });
    }
    const baseUrl = publicAppUrl();
    res.json({
      ...order,
      whatsapp_number: whatsappNumber(order.customer_phone),
      tickets: order.tickets.map((ticket) => ({
        ...ticket,
        ticket_url: `${baseUrl}/tickets/entrada/${encodeURIComponent(ticket.code)}`
      }))
    });
  });

  app.get('/api/ticketing/admin/events/:id', requireTicketAdmin, (req, res) => {
    const event = db.prepare(
      'SELECT * FROM ticketing_events WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!event) return res.status(404).json({ message: 'Evento no encontrado' });
    const ticketTypes = db.prepare(
      'SELECT * FROM ticketing_ticket_types WHERE event_id = ? ORDER BY sort_order, price, id'
    ).all(event.id);
    res.json({ ...event, ticket_types: ticketTypes });
  });

  app.post('/api/ticketing/admin/events', requireTicketAdmin, (req, res) => {
    const title = cleanText(req.body.title, 180);
    if (!title) return res.status(400).json({ message: 'El nombre del evento es obligatorio' });
    let slug = slugify(req.body.slug || title);
    const existing = db.prepare(
      'SELECT id FROM ticketing_events WHERE establishment_id = ? AND slug = ?'
    ).get(req.ticketEstablishment.id, slug);
    if (existing) slug = `${slug}-${Date.now().toString().slice(-5)}`;
    const result = db.prepare(
      `INSERT INTO ticketing_events
       (establishment_id, slug, title, subtitle, description, venue, city, address,
        event_date, doors_time, hero_image_url, card_image_url, hero_display_mode,
        organizer, terms, bendo_payment_url, status, featured, sales_enabled,
        payment_enabled, presale_active, is_past)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      req.ticketEstablishment.id,
      slug,
      title,
      cleanText(req.body.subtitle, 250),
      cleanText(req.body.description, 8000),
      cleanText(req.body.venue, 250),
      cleanText(req.body.city, 120),
      cleanText(req.body.address, 300),
      cleanText(req.body.event_date, 30) || null,
      cleanText(req.body.doors_time, 20),
      cleanText(req.body.hero_image_url, 10000000),
      cleanText(req.body.card_image_url || req.body.hero_image_url, 10000000),
      req.body.hero_display_mode === 'contain' ? 'contain' : 'cover',
      cleanText(req.body.organizer, 180),
      cleanText(req.body.terms, 8000),
      cleanText(req.body.bendo_payment_url, 2000),
      ['draft', 'published', 'sold_out', 'archived'].includes(req.body.status) ? req.body.status : 'draft',
      req.body.featured ? 1 : 0,
      req.body.sales_enabled ? 1 : 0,
      req.body.payment_enabled ? 1 : 0,
      req.body.presale_active ? 1 : 0,
      req.body.is_past ? 1 : 0
    );
    res.status(201).json(db.prepare('SELECT * FROM ticketing_events WHERE id = ?').get(result.lastInsertRowid));
  });

  app.put('/api/ticketing/admin/events/:id', requireTicketAdmin, (req, res) => {
    const current = db.prepare(
      'SELECT * FROM ticketing_events WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!current) return res.status(404).json({ message: 'Evento no encontrado' });
    const title = cleanText(req.body.title, 180);
    if (!title) return res.status(400).json({ message: 'El nombre del evento es obligatorio' });
    const slug = slugify(req.body.slug || current.slug || title);
    db.prepare(
      `UPDATE ticketing_events SET
        slug = ?, title = ?, subtitle = ?, description = ?, venue = ?, city = ?, address = ?,
        event_date = ?, doors_time = ?, hero_image_url = ?, card_image_url = ?, hero_display_mode = ?, organizer = ?,
        terms = ?, bendo_payment_url = ?, status = ?, featured = ?, sales_enabled = ?,
        payment_enabled = ?, presale_active = ?, is_past = ?,
        updated_at = datetime('now', 'localtime')
       WHERE id = ? AND establishment_id = ?`
    ).run(
      slug,
      title,
      cleanText(req.body.subtitle, 250),
      cleanText(req.body.description, 8000),
      cleanText(req.body.venue, 250),
      cleanText(req.body.city, 120),
      cleanText(req.body.address, 300),
      cleanText(req.body.event_date, 30) || null,
      cleanText(req.body.doors_time, 20),
      cleanText(req.body.hero_image_url, 10000000),
      cleanText(req.body.card_image_url || req.body.hero_image_url, 10000000),
      req.body.hero_display_mode === 'contain' ? 'contain' : 'cover',
      cleanText(req.body.organizer, 180),
      cleanText(req.body.terms, 8000),
      cleanText(req.body.bendo_payment_url, 2000),
      ['draft', 'published', 'sold_out', 'archived'].includes(req.body.status) ? req.body.status : 'draft',
      req.body.featured ? 1 : 0,
      req.body.sales_enabled ? 1 : 0,
      req.body.payment_enabled ? 1 : 0,
      req.body.presale_active ? 1 : 0,
      req.body.is_past ? 1 : 0,
      current.id,
      req.ticketEstablishment.id
    );
    res.json(db.prepare('SELECT * FROM ticketing_events WHERE id = ?').get(current.id));
  });

  app.post('/api/ticketing/admin/events/:id/ticket-types', requireTicketAdmin, (req, res) => {
    const event = db.prepare(
      'SELECT id FROM ticketing_events WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!event) return res.status(404).json({ message: 'Evento no encontrado' });
    const name = cleanText(req.body.name, 120);
    if (!name) return res.status(400).json({ message: 'El nombre de la localidad es obligatorio' });
    const result = db.prepare(
      `INSERT INTO ticketing_ticket_types
       (event_id, name, description, price, service_fee, stock, max_per_order, status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      event.id,
      name,
      cleanText(req.body.description, 400),
      Math.max(0, money(req.body.price)),
      Math.max(0, money(req.body.service_fee)),
      Math.max(0, Math.round(Number(req.body.stock || 0))),
      Math.max(1, Math.round(Number(req.body.max_per_order || 6))),
      ['active', 'inactive', 'sold_out'].includes(req.body.status) ? req.body.status : 'active',
      Math.round(Number(req.body.sort_order || 0))
    );
    res.status(201).json(db.prepare('SELECT * FROM ticketing_ticket_types WHERE id = ?').get(result.lastInsertRowid));
  });

  app.put('/api/ticketing/admin/ticket-types/:id', requireTicketAdmin, (req, res) => {
    const current = db.prepare(
      `SELECT types.* FROM ticketing_ticket_types AS types
       JOIN ticketing_events AS events ON events.id = types.event_id
       WHERE types.id = ? AND events.establishment_id = ?`
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!current) return res.status(404).json({ message: 'Localidad no encontrada' });
    const stock = Math.max(Number(current.sold || 0), Math.round(Number(req.body.stock ?? current.stock)));
    db.prepare(
      `UPDATE ticketing_ticket_types SET
        name = ?, description = ?, price = ?, service_fee = ?, stock = ?, max_per_order = ?,
        status = ?, sort_order = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(
      cleanText(req.body.name, 120) || current.name,
      cleanText(req.body.description, 400),
      Math.max(0, money(req.body.price)),
      Math.max(0, money(req.body.service_fee)),
      stock,
      Math.max(1, Math.round(Number(req.body.max_per_order || 6))),
      ['active', 'inactive', 'sold_out'].includes(req.body.status) ? req.body.status : 'active',
      Math.round(Number(req.body.sort_order || 0)),
      current.id
    );
    res.json(db.prepare('SELECT * FROM ticketing_ticket_types WHERE id = ?').get(current.id));
  });

  app.delete('/api/ticketing/admin/ticket-types/:id', requireTicketAdmin, (req, res) => {
    const current = db.prepare(
      `SELECT types.* FROM ticketing_ticket_types AS types
       JOIN ticketing_events AS events ON events.id = types.event_id
       WHERE types.id = ? AND events.establishment_id = ?`
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!current) return res.status(404).json({ message: 'Localidad no encontrada' });
    if (Number(current.sold || 0) > 0 || db.prepare('SELECT 1 FROM ticketing_deliveries WHERE ticket_type_id=? LIMIT 1').get(current.id)
      || db.prepare('SELECT 1 FROM ticketing_physical_plans WHERE ticket_type_id=?').get(current.id)
      || db.prepare('SELECT 1 FROM ticketing_physical_colors WHERE ticket_type_id=?').get(current.id)
      || db.prepare('SELECT 1 FROM ticketing_supply_batches WHERE ticket_type_id=? LIMIT 1').get(current.id)) {
      db.prepare("UPDATE ticketing_ticket_types SET status = 'inactive' WHERE id = ?").run(current.id);
      return res.json({ ok: true, deactivated: true });
    }
    db.prepare('DELETE FROM ticketing_ticket_types WHERE id = ?').run(current.id);
    res.json({ ok: true });
  });

  app.post('/api/ticketing/admin/banners', requireTicketAdmin, (req, res) => {
    const imageUrl = cleanText(req.body.image_url, 10000000);
    if (!imageUrl) return res.status(400).json({ message: 'Selecciona una imagen' });
    const result = db.prepare(
      `INSERT INTO ticketing_banners
       (establishment_id, event_id, image_url, mobile_image_url, title, subtitle,
        cta_label, cta_url, status, show_overlay, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      req.ticketEstablishment.id,
      Number(req.body.event_id || 0) || null,
      imageUrl,
      cleanText(req.body.mobile_image_url, 10000000),
      cleanText(req.body.title, 180),
      cleanText(req.body.subtitle, 250),
      cleanText(req.body.cta_label, 80),
      cleanText(req.body.cta_url, 2000),
      req.body.status === 'inactive' ? 'inactive' : 'active',
      req.body.show_overlay === false || Number(req.body.show_overlay) === 0 ? 0 : 1,
      Math.round(Number(req.body.sort_order || 0))
    );
    res.status(201).json(db.prepare('SELECT * FROM ticketing_banners WHERE id = ?').get(result.lastInsertRowid));
  });

  app.put('/api/ticketing/admin/banners/:id', requireTicketAdmin, (req, res) => {
    const current = db.prepare(
      'SELECT * FROM ticketing_banners WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!current) return res.status(404).json({ message: 'Banner no encontrado' });
    db.prepare(
      `UPDATE ticketing_banners SET event_id = ?, image_url = ?, mobile_image_url = ?, title = ?, subtitle = ?, cta_label = ?,
        cta_url = ?, status = ?, show_overlay = ?, sort_order = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(
      Number(req.body.event_id || 0) || current.event_id || null,
      cleanText(req.body.image_url, 10000000) || current.image_url,
      cleanText(req.body.mobile_image_url, 10000000),
      cleanText(req.body.title, 180),
      cleanText(req.body.subtitle, 250),
      cleanText(req.body.cta_label, 80),
      cleanText(req.body.cta_url, 2000),
      req.body.status === 'inactive' ? 'inactive' : 'active',
      req.body.show_overlay === false || Number(req.body.show_overlay) === 0 ? 0 : 1,
      Math.round(Number(req.body.sort_order || 0)),
      current.id
    );
    res.json(db.prepare('SELECT * FROM ticketing_banners WHERE id = ?').get(current.id));
  });

  app.delete('/api/ticketing/admin/banners/:id', requireTicketAdmin, (req, res) => {
    const result = db.prepare(
      'DELETE FROM ticketing_banners WHERE id = ? AND establishment_id = ?'
    ).run(req.params.id, req.ticketEstablishment.id);
    if (!result.changes) return res.status(404).json({ message: 'Banner no encontrado' });
    res.json({ ok: true });
  });

  app.put('/api/ticketing/admin/orders/:id/payment-link', requireTicketAdmin, (req, res) => {
    const order = db.prepare(
      'SELECT * FROM ticketing_orders WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!order) return res.status(404).json({ message: 'Pedido no encontrado' });
    db.prepare("UPDATE ticketing_orders SET payment_url = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
      .run(cleanText(req.body.payment_url, 2000), order.id);
    res.json(orderDetails(order.id));
  });

  app.post('/api/ticketing/admin/orders/:id/confirm', requireTicketAdmin, async (req, res) => {
    try {
      const order = db.prepare(
        'SELECT id, payment_method FROM ticketing_orders WHERE id = ? AND establishment_id = ?'
      ).get(req.params.id, req.ticketEstablishment.id);
      if (!order) return res.status(404).json({ message: 'Pedido no encontrado' });
      if (order.payment_method === 'transfer') return res.status(400).json({ message: 'Valida este pago en Transferencias con la referencia bancaria' });
      res.json(await confirmOrder(order.id, req.user.username || 'Administrador'));
    } catch (error) {
      res.status(400).json({ message: error.message });
    }
  });

  app.post('/api/ticketing/admin/orders/:id/reject', requireTicketAdmin, (req, res) => {
    const result = db.prepare(
      `UPDATE ticketing_orders SET payment_status = 'rejected', updated_at = datetime('now', 'localtime')
       WHERE id = ? AND establishment_id = ? AND payment_status = 'pending'`
    ).run(req.params.id, req.ticketEstablishment.id);
    if (!result.changes) return res.status(400).json({ message: 'Pedido no encontrado o ya procesado' });
    res.json({ ok: true });
  });

  app.post('/api/ticketing/admin/orders/:id/change-event', requireTicketAdmin, async (req, res) => {
    const orderId = Number(req.params.id);
    const targetEventId = Number(req.body?.target_event_id);
    const targetTicketTypeId = Number(req.body?.target_ticket_type_id);
    const reason = cleanText(req.body?.reason, 300) || 'Cambio solicitado por el cliente';
    try {
      const change = db.transaction(() => {
        const order = db.prepare(
          'SELECT * FROM ticketing_orders WHERE id = ? AND establishment_id = ?'
        ).get(orderId, req.ticketEstablishment.id);
        if (!order) throw new Error('Pedido no encontrado');
        if (order.payment_status !== 'paid') throw new Error('Solo se puede cambiar un pedido pagado');

        const items = db.prepare('SELECT * FROM ticketing_order_items WHERE order_id = ? ORDER BY id').all(order.id);
        if (items.length !== 1) throw new Error('Este pedido requiere revision manual porque contiene varias localidades');
        const item = items[0];
        const tickets = db.prepare('SELECT * FROM ticketing_tickets WHERE order_id = ? ORDER BY id').all(order.id);
        if (tickets.length !== Number(item.quantity) || tickets.some((ticket) => ticket.status !== 'valid')) {
          throw new Error('No se puede cambiar un pedido con entradas usadas, anuladas o incompletas');
        }

        const target = db.prepare(
          `SELECT types.*, events.title AS event_title, events.status AS event_status,
                  events.sales_enabled, events.is_past, events.establishment_id
           FROM ticketing_ticket_types AS types
           JOIN ticketing_events AS events ON events.id = types.event_id
           WHERE types.id = ? AND events.id = ? AND events.establishment_id = ?`
        ).get(targetTicketTypeId, targetEventId, req.ticketEstablishment.id);
        if (!target || target.status !== 'active' || target.event_status !== 'published' || Number(target.is_past)) {
          throw new Error('La localidad de destino no se encuentra disponible');
        }
        if (order.event_id === target.event_id && item.ticket_type_id === target.id) {
          throw new Error('El pedido ya pertenece a este evento y localidad');
        }
        if (Number(item.quantity) > availableForType(target)) {
          throw new Error('No hay suficientes entradas disponibles en la localidad de destino');
        }
        const targetSubtotal = money(Number(target.price) * Number(item.quantity));
        if (targetSubtotal !== money(order.subtotal) || money(target.price) !== money(item.unit_price)) {
          throw new Error('El cambio requiere ajuste de valor y debe revisarse antes de continuar');
        }

        db.prepare(
          `UPDATE ticketing_ticket_types
           SET sold = MAX(0, sold - ?), updated_at = datetime('now', 'localtime')
           WHERE id = ? AND event_id = ?`
        ).run(item.quantity, item.ticket_type_id, order.event_id);
        db.prepare(
          `UPDATE ticketing_ticket_types
           SET sold = sold + ?, updated_at = datetime('now', 'localtime')
           WHERE id = ? AND event_id = ?`
        ).run(item.quantity, target.id, target.event_id);
        db.prepare(
          `UPDATE ticketing_order_items
           SET ticket_type_id = ?, ticket_name = ?, unit_price = ?
           WHERE id = ? AND order_id = ?`
        ).run(target.id, target.name, target.price, item.id, order.id);
        db.prepare(
          `UPDATE ticketing_tickets SET event_id = ?
           WHERE order_id = ? AND establishment_id = ?`
        ).run(target.event_id, order.id, order.establishment_id);
        db.prepare(
          `UPDATE ticketing_orders
           SET event_id = ?, updated_at = datetime('now', 'localtime')
           WHERE id = ?`
        ).run(target.event_id, order.id);
        db.prepare(
          `INSERT INTO ticketing_payment_events
           (establishment_id, order_id, provider, event_status, payload)
           VALUES (?, ?, 'admin', 'event_changed', ?)`
        ).run(order.establishment_id, order.id, JSON.stringify({
          from_event_id: order.event_id,
          to_event_id: target.event_id,
          from_ticket_type_id: item.ticket_type_id,
          to_ticket_type_id: target.id,
          quantity: item.quantity,
          reason,
          changed_by: req.user.username || 'Administrador'
        }));
        return { fromEventId: order.event_id, toEventId: target.event_id, eventTitle: target.event_title };
      })();

      const email = await sendTicketEmail(orderId, {
        subject: `Cambio confirmado a ${change.eventTitle} · ${orderDetails(orderId).order_number}`,
        heading: 'Tu cambio de evento fue confirmado',
        intro: `Hola ${orderDetails(orderId).customer_name}, cambiamos tus entradas al evento <strong>${change.eventTitle}</strong>. Conserva estos mismos enlaces y QR; ahora corresponden exclusivamente a este evento.`
      }).catch((error) => ({ sent: false, reason: error.message }));
      res.json({ order: orderDetails(orderId), email, change });
    } catch (error) {
      res.status(409).json({ message: error.message });
    }
  });

  app.post('/api/ticketing/admin/orders/:id/cancel-tickets', requireTicketAdmin, async (req, res) => {
    const reason = cleanText(req.body?.reason, 300) || 'Falta de pago';
    const scanMessage = cleanText(req.body?.scan_message, 300).toUpperCase()
      || 'BOLETO CANCELADO, FALTA DE PAGO';
    try {
      const orderId = Number(req.params.id);
      db.transaction(() => {
        const order = db.prepare(
          'SELECT * FROM ticketing_orders WHERE id = ? AND establishment_id = ?'
        ).get(orderId, req.ticketEstablishment.id);
        if (!order) throw new Error('Pedido no encontrado');
        if (order.payment_status !== 'paid') throw new Error('Solo se pueden cancelar entradas de un pedido pagado');
        const items = db.prepare('SELECT * FROM ticketing_order_items WHERE order_id = ?').all(order.id);
        for (const item of items) {
          db.prepare(
            `UPDATE ticketing_ticket_types
             SET sold = MAX(0, sold - ?), updated_at = datetime('now', 'localtime')
             WHERE id = ? AND event_id = ?`
          ).run(item.quantity, item.ticket_type_id, order.event_id);
        }
        db.prepare(
          `UPDATE ticketing_tickets
           SET status = 'void', checked_by = COALESCE(checked_by, ?)
           WHERE order_id = ? AND establishment_id = ?`
        ).run(req.user.username || 'Administrador', order.id, order.establishment_id);
        db.prepare(
          `UPDATE ticketing_orders
           SET payment_status = 'rejected', cancellation_reason = ?, cancellation_scan_message = ?,
               cancelled_at = datetime('now', 'localtime'), cancelled_by = ?,
               updated_at = datetime('now', 'localtime')
           WHERE id = ?`
        ).run(reason, scanMessage, req.user.username || 'Administrador', order.id);
        db.prepare(
          `INSERT INTO ticketing_payment_events
           (establishment_id, order_id, provider, event_status, payload)
           VALUES (?, ?, 'admin', 'tickets_cancelled', ?)`
        ).run(order.establishment_id, order.id, JSON.stringify({
          reason,
          scan_message: scanMessage,
          cancelled_by: req.user.username || 'Administrador'
        }));
      })();
      const email = await sendTicketCancellationEmail(orderId).catch((error) => ({ sent: false, reason: error.message }));
      res.json({ order: orderDetails(orderId), email });
    } catch (error) {
      res.status(400).json({ message: error.message });
    }
  });

  app.get('/api/ticketing/admin/validators', requireTicketAdmin, (req, res) => {
    const validators = db.prepare(
      `SELECT id, name, username, status, access_scope, created_at, updated_at
       FROM ticketing_validators WHERE establishment_id = ? ORDER BY name, id`
    ).all(req.ticketEstablishment.id);
    res.json(validators);
  });

  app.post('/api/ticketing/admin/scanner-test-email', requireTicketAdmin, async (req, res) => {
    const email = cleanEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ message: 'Ingresa un correo válido' });
    const transporter = ticketingTransporter();
    if (!transporter) return res.status(503).json({ message: 'El correo de ProTickets no está configurado' });
    try {
      const attachments = [];
      const cards = [];
      for (const [index, code] of SCANNER_TEST_CODES.entries()) {
        const locality = SCANNER_TEST_TYPES.get(code);
        const cid = `scanner-test-${index + 1}@protickets`;
        attachments.push({
          filename: `qr-prueba-${locality.name.toLowerCase()}.png`,
          content: await QRCode.toBuffer(code, {
            width: 720,
            margin: 2,
            errorCorrectionLevel: 'H',
            color: { dark: '#090b0d', light: '#ffffff' }
          }),
          contentType: 'image/png',
          cid
        });
        cards.push(`<div style="display:inline-block;width:180px;margin:8px;padding:14px;border:3px solid ${locality.color};border-radius:12px;text-align:center;background:#fff">
          <strong style="display:block;margin-bottom:8px;padding:8px;border-radius:7px;color:${locality.text};background:${locality.color}">${locality.name}</strong>
          <img src="cid:${cid}" width="165" height="165" alt="QR de prueba ${locality.name}" style="display:block;margin:auto" />
          <code style="display:block;margin-top:8px;font-size:10px;color:#6b7280">${code}</code>
        </div>`);
      }
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: email,
        subject: 'QR de prueba por localidad · ProTickets Scanner',
        attachments,
        html: `<div style="font-family:Arial,sans-serif;max-width:700px;margin:auto;background:#f4f5f7;padding:24px;color:#111">
          <div style="background:#090b0d;color:#fff;padding:20px 22px;border-radius:14px">
            <strong style="font-size:23px">ProTickets Scanner</strong>
            <p style="margin:6px 0 0;color:#f4a261">Códigos de diagnóstico</p>
          </div>
          <p style="line-height:1.6">Incluimos un código de prueba para cada localidad: General, Preferencia y Golden. Sirven para comprobar la lectura y la identificación por color.</p>
          <div style="text-align:center">${cards.join('')}</div>
          <div style="margin-top:18px;padding:14px 16px;border-radius:10px;background:#fff7ed;color:#9a3412"><strong>Importante:</strong> son códigos de prueba. No corresponden a boletos y nunca habilitan el ingreso.</div>
          <p style="font-size:12px;color:#6b7280">Al escanearlos debe aparecer “LECTURA DE PRUEBA CORRECTA”. No se registran en el historial ni consumen entradas.</p>
        </div>`
      });
      return res.json({ sent: true, email, count: SCANNER_TEST_CODES.length });
    } catch (error) {
      return res.status(502).json({ message: `No se pudo enviar el correo: ${error.message}` });
    }
  });

  app.post('/api/ticketing/admin/sales-viewers', requireTicketAdmin, (req, res) => {
    const name = cleanText(req.body?.name, 120) || 'Reporte Jose Andrea';
    const username = cleanText(req.body?.username, 80).toLowerCase() || `reporte-${Date.now()}`;
    const eventIds = [...new Set((Array.isArray(req.body?.event_ids) ? req.body.event_ids : []).map(Number)
      .filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (!/^[a-z0-9._-]{3,80}$/.test(username)) {
      return res.status(400).json({ message: 'El usuario debe tener al menos 3 caracteres y no usar espacios' });
    }
    if (!eventIds.length) return res.status(400).json({ message: 'Selecciona al menos un evento' });
    const placeholders = eventIds.map(() => '?').join(',');
    const allowed = db.prepare(
      `SELECT id FROM ticketing_events WHERE establishment_id = ? AND id IN (${placeholders})`
    ).all(req.ticketEstablishment.id, ...eventIds).map((row) => row.id);
    if (allowed.length !== eventIds.length) return res.status(400).json({ message: 'Uno de los eventos no pertenece a ProTickets' });
    const magicToken = crypto.randomBytes(32).toString('base64url');
    const password = crypto.randomBytes(24).toString('base64url');
    try {
      const result = db.prepare(
        `INSERT INTO ticketing_validators
         (establishment_id, name, username, password_hash, status, access_scope, event_scope, magic_token_hash, magic_token_created_at)
         VALUES (?, ?, ?, ?, 'active', 'sales', ?, ?, datetime('now', 'localtime'))`
      ).run(req.ticketEstablishment.id, name, username, hashPassword(password), JSON.stringify(eventIds), hashResetToken(magicToken));
      return res.status(201).json({
        viewer: { id: result.lastInsertRowid, name, username, event_ids: eventIds, status: 'active' },
        access_url: `${publicAppUrl()}/reporte-jose-andrea/${encodeURIComponent(magicToken)}`
      });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return res.status(409).json({ message: 'Ese usuario ya esta registrado' });
      throw error;
    }
  });

  app.post('/api/ticketing/admin/sales-viewers/:id/regenerate-link', requireTicketAdmin, (req, res) => {
    const viewer = db.prepare(
      `SELECT * FROM ticketing_validators WHERE id = ? AND establishment_id = ? AND access_scope = 'sales'`
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!viewer) return res.status(404).json({ message: 'Usuario de reporte no encontrado' });
    const magicToken = crypto.randomBytes(32).toString('base64url');
    db.prepare(
      `UPDATE ticketing_validators SET magic_token_hash = ?, magic_token_created_at = datetime('now', 'localtime'),
       updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(hashResetToken(magicToken), viewer.id);
    return res.json({ access_url: `${publicAppUrl()}/reporte-jose-andrea/${encodeURIComponent(magicToken)}` });
  });

  app.post('/api/ticketing/admin/validators', requireTicketAdmin, (req, res) => {
    const name = cleanText(req.body?.name, 120);
    const username = cleanText(req.body?.username, 80).toLowerCase();
    const password = String(req.body?.password || '');
    if (!name || !username || !password) {
      return res.status(400).json({ message: 'Completa nombre, usuario y contrasena' });
    }
    if (!/^[a-z0-9._-]{3,80}$/.test(username)) {
      return res.status(400).json({ message: 'El usuario debe tener al menos 3 caracteres y no usar espacios' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'La contrasena debe tener al menos 8 caracteres' });
    }
    try {
      const result = db.prepare(
        `INSERT INTO ticketing_validators
         (establishment_id, name, username, password_hash, status, access_scope)
         VALUES (?, ?, ?, ?, 'active', ?)`
      ).run(req.ticketEstablishment.id, name, username, hashPassword(password), ['transfers', 'distribution'].includes(req.body.access_scope) ? req.body.access_scope : 'qr');
      return res.status(201).json(db.prepare(
        `SELECT id, name, username, status, access_scope, created_at, updated_at
         FROM ticketing_validators WHERE id = ?`
      ).get(result.lastInsertRowid));
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        return res.status(409).json({ message: 'Ese usuario ya esta registrado' });
      }
      throw error;
    }
  });

  app.put('/api/ticketing/admin/validators/:id', requireTicketAdmin, (req, res) => {
    const current = db.prepare(
      'SELECT * FROM ticketing_validators WHERE id = ? AND establishment_id = ?'
    ).get(req.params.id, req.ticketEstablishment.id);
    if (!current) return res.status(404).json({ message: 'Usuario no encontrado' });
    const name = cleanText(req.body?.name, 120) || current.name;
    const username = cleanText(req.body?.username, 80).toLowerCase() || current.username;
    const password = String(req.body?.password || '');
    const status = req.body?.status === 'inactive' ? 'inactive' : 'active';
    if (!/^[a-z0-9._-]{3,80}$/.test(username)) {
      return res.status(400).json({ message: 'El usuario debe tener al menos 3 caracteres y no usar espacios' });
    }
    if (password && password.length < 8) {
      return res.status(400).json({ message: 'La contrasena debe tener al menos 8 caracteres' });
    }
    try {
      db.prepare(
        `UPDATE ticketing_validators
         SET name = ?, username = ?, password_hash = ?, status = ?, access_scope = ?,
             updated_at = datetime('now', 'localtime')
         WHERE id = ? AND establishment_id = ?`
      ).run(
        name,
        username,
        password ? hashPassword(password) : current.password_hash,
        status,
        ['qr', 'transfers', 'distribution'].includes(req.body.access_scope) ? req.body.access_scope : current.access_scope,
        current.id,
        req.ticketEstablishment.id
      );
      return res.json(db.prepare(
        `SELECT id, name, username, status, access_scope, created_at, updated_at
         FROM ticketing_validators WHERE id = ?`
      ).get(current.id));
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        return res.status(409).json({ message: 'Ese usuario ya esta registrado' });
      }
      throw error;
    }
  });

  app.delete('/api/ticketing/admin/validators/:id', requireTicketAdmin, (req, res) => {
    const result = db.prepare(
      'DELETE FROM ticketing_validators WHERE id = ? AND establishment_id = ?'
    ).run(req.params.id, req.ticketEstablishment.id);
    if (!result.changes) return res.status(404).json({ message: 'Usuario no encontrado' });
    res.json({ ok: true });
  });

  app.get('/api/ticketing/validation/history', requireTicketValidationAccess, (req, res) => {
    const history = db.prepare(
      `SELECT logs.*, tickets.status AS ticket_status, items.ticket_name,
              events.title AS event_title, customers.name AS customer_name
       FROM ticketing_validation_logs AS logs
       LEFT JOIN ticketing_tickets AS tickets ON tickets.id = logs.ticket_id
       LEFT JOIN ticketing_order_items AS items ON items.id = tickets.order_item_id
       LEFT JOIN ticketing_events AS events ON events.id = tickets.event_id
       LEFT JOIN ticketing_customers AS customers ON customers.id = tickets.customer_id
       WHERE logs.establishment_id = ?
       ORDER BY logs.id DESC LIMIT 200`
    ).all(req.ticketEstablishment.id);
    res.json(history);
  });

  app.get('/api/ticketing/validation/offline-package', requireTicketValidationAccess, (req, res) => {
    const events = db.prepare(
      `SELECT id, title, venue, city, event_date, doors_time, status
       FROM ticketing_events
       WHERE establishment_id = ? AND status IN ('published', 'sold_out')
       ORDER BY CASE WHEN event_date >= datetime('now', 'localtime') THEN 0 ELSE 1 END,
                CASE WHEN event_date >= datetime('now', 'localtime') THEN event_date END ASC,
                event_date DESC, id DESC`
    ).all(req.ticketEstablishment.id);
    const requestedEventId = Number.parseInt(String(req.query.event_id || ''), 10);
    const event = events.find((item) => item.id === requestedEventId) || events[0] || null;
    if (!event) return res.status(404).json({ message: 'No hay eventos disponibles para preparar el escaner' });
    const tickets = db.prepare(
      `SELECT tickets.code, tickets.status, tickets.used_at, tickets.checked_by,
              tickets.event_id, tickets.order_id, items.ticket_name,
              items.quantity AS purchase_quantity, orders.order_number,
              orders.cancellation_scan_message, customers.name AS customer_name
       FROM ticketing_tickets AS tickets
       JOIN ticketing_order_items AS items ON items.id = tickets.order_item_id
       JOIN ticketing_orders AS orders ON orders.id = tickets.order_id
       JOIN ticketing_customers AS customers ON customers.id = tickets.customer_id
       WHERE tickets.establishment_id = ? AND tickets.event_id = ?
       ORDER BY tickets.id`
    ).all(req.ticketEstablishment.id, event.id);
    const stats = tickets.reduce((summary, ticket) => {
      summary.total += 1;
      if (ticket.status === 'valid') summary.valid += 1;
      else if (ticket.status === 'used') summary.used += 1;
      else summary.void += 1;
      return summary;
    }, { total: 0, valid: 0, used: 0, void: 0 });
    res.set('Cache-Control', 'no-store');
    return res.json({
      generated_at: new Date().toISOString(),
      establishment: {
        id: req.ticketEstablishment.id,
        name: req.ticketEstablishment.display_name || req.ticketEstablishment.name || 'ProTickets'
      },
      event,
      events,
      tickets,
      stats
    });
  });

  app.post('/api/ticketing/validation/offline-sync', requireTicketValidationAccess, (req, res) => {
    const deviceId = cleanText(req.body?.device_id, 120);
    const gateName = cleanText(req.body?.gate_name, 120);
    const scans = Array.isArray(req.body?.scans) ? req.body.scans.slice(0, 500) : [];
    if (!deviceId) return res.status(400).json({ message: 'Identifica el dispositivo de ingreso' });
    if (!scans.length) return res.json({ synced_at: new Date().toISOString(), results: [] });
    const checkedBy = validationUser(req);
    const processScans = db.transaction(() => scans.map((scan) => {
      const clientEventId = cleanText(scan?.client_event_id, 120);
      const code = ticketCodeFromInput(scan?.code);
      const scannedAt = cleanText(scan?.scanned_at, 80);
      const clientResult = cleanText(scan?.client_result, 40);
      const expectedEventId = Number.parseInt(String(scan?.event_id || ''), 10) || 0;
      if (!clientEventId || !code) {
        return {
          client_event_id: clientEventId || '', code: code || '', valid: false,
          server_result: 'invalid', message: 'Lectura incompleta; no pudo sincronizarse'
        };
      }
      const existing = db.prepare(
        `SELECT response_json FROM ticketing_offline_scans
         WHERE establishment_id = ? AND client_event_id = ?`
      ).get(req.ticketEstablishment.id, clientEventId);
      if (existing) {
        try { return { ...JSON.parse(existing.response_json), duplicate_submission: true }; } catch { /* rebuild below */ }
      }
      const outcome = validateTicketAccess(req, code, expectedEventId);
      const ticket = outcome.payload.ticket || validationTicket(code, req.ticketEstablishment.id);
      const result = {
        client_event_id: clientEventId,
        code,
        valid: Boolean(outcome.payload.valid),
        server_result: outcome.payload.server_result,
        message: outcome.payload.message,
        ticket: outcome.payload.ticket || ticket || null
      };
      db.prepare(
        `INSERT INTO ticketing_offline_scans
         (establishment_id, event_id, ticket_id, client_event_id, device_id, gate_name, code,
          scanned_at, client_result, server_result, message, checked_by, response_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.ticketEstablishment.id,
        ticket?.event_id || expectedEventId || null,
        ticket?.id || null,
        clientEventId,
        deviceId,
        gateName || null,
        code,
        scannedAt || null,
        clientResult || null,
        result.server_result,
        result.message,
        checkedBy,
        JSON.stringify(result)
      );
      return result;
    }));
    try {
      return res.json({ synced_at: new Date().toISOString(), results: processScans() });
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  });

  app.post('/api/ticketing/admin/tickets/validate', requireTicketValidationAccess, (req, res) => {
    const code = ticketCodeFromInput(req.body?.code);
    if (!code) return res.status(400).json({ valid: false, message: 'Ingresa o escanea un codigo' });
    const outcome = validateTicketAccess(req, code);
    return res.status(outcome.httpStatus).json(outcome.payload);
  });

  app.all('/api/ticketing/payments/payphone/response', async (req, res) => {
    const responseData = { ...(req.query || {}), ...(req.body || {}) };
    const clientTransactionId = cleanText(
      responseData.clientTransactionId || responseData.clientTransactionID || responseData.clientTxId,
      180
    );
    const paymentId = responseData.id || responseData.transactionId;
    const accountUrl = new URL('/tickets/mi-cuenta', `${publicAppUrl()}/`);
    const finish = (status, orderNumber = '') => {
      accountUrl.searchParams.set('payment', status);
      if (orderNumber) accountUrl.searchParams.set('order', orderNumber);
      return res.redirect(303, accountUrl.toString());
    };

    const establishment = ticketingEstablishment(db);
    const order = establishment && clientTransactionId
      ? db.prepare(
        `SELECT * FROM ticketing_orders
         WHERE establishment_id = ? AND order_number = ?`
      ).get(establishment.id, clientTransactionId)
      : null;
    if (!order || !paymentId || order.payment_method === 'transfer') return finish('failed', clientTransactionId);
    if (order.payment_status === 'paid') return finish('success', order.order_number);

    try {
      const payment = await confirmPayPhonePayment(paymentId, clientTransactionId);
      const confirmedTransactionId = cleanText(
        payment.clientTransactionId || payment.ClientTransactionId,
        180
      );
      const statusCode = Number(payment.statusCode ?? payment.StatusCode);
      const transactionStatus = cleanText(
        payment.transactionStatus || payment.TransactionStatus,
        40
      ).toLowerCase();
      const reportedAmount = Number(payment.amount ?? payment.Amount);
      const providerReference = cleanText(
        payment.transactionId || payment.TransactionId || paymentId,
        180
      );
      const eventPayload = {
        amount: reportedAmount,
        statusCode,
        transactionStatus,
        transactionId: providerReference,
        authorizationCode: cleanText(payment.authorizationCode || payment.AuthorizationCode, 80)
      };
      db.prepare(
        `INSERT INTO ticketing_payment_events
         (establishment_id, order_id, provider, provider_reference, event_status, payload)
         VALUES (?, ?, 'payphone', ?, ?, ?)`
      ).run(establishment.id, order.id, providerReference, transactionStatus, JSON.stringify(eventPayload));

      if (confirmedTransactionId !== order.order_number || !Number.isSafeInteger(reportedAmount) || reportedAmount !== cents(order.total)) {
        console.error('PayPhone confirmacion rechazada: pedido o valor no coincide');
        return finish('failed', order.order_number);
      }
      if (statusCode !== 3 || transactionStatus !== 'approved') {
        db.prepare(
          `UPDATE ticketing_orders SET payment_status = 'rejected',
           updated_at = datetime('now', 'localtime') WHERE id = ? AND payment_status = 'pending'`
        ).run(order.id);
        return finish('failed', order.order_number);
      }

      const result = await confirmOrder(order.id, 'PayPhone', 'payphone');
      accountUrl.searchParams.set('email', result.email?.sent ? 'sent' : 'pending');
      return finish('success', order.order_number);
    } catch (error) {
      console.error('PayPhone confirmacion:', error.message);
      return finish('failed', order.order_number);
    }
  });
}
