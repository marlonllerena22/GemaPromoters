import { requireAdmin } from './auth.js';
import { toMoney } from './db.js';
import nodemailer from 'nodemailer';
import { createHash } from 'node:crypto';
import { renjiCatalog, renjiSizesForType, validateCatalogPayload, moveCatalogStock, releaseRegistrationStock, catalogError } from './renji-catalog.js';
import { reserveSizeLabels, releaseSizeLabels, confirmSizeLabels, privateSizeLabelNotices, assertSizeLabelStock } from './renji-size-labels.js';

const sizes = [...renjiSizesForType('hoodie'), ...renjiSizesForType('pants')];
const itemTypes = ['hoodie', 'pants'];
const legacyPantsSize = { 30: 'S', 32: 'M', 34: 'L', 36: 'XL' };
const SUKUNA_LAUNCH = { id: 'lanzamiento-1-sukuna', name: 'Lanzamiento 1 · Conjunto Sukuna' };

function cleanText(value) {
  return String(value || '').trim();
}

function emailTransportConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function renjiPublicUrl() {
  return String(process.env.PUBLIC_APP_URL || 'https://promotersec.com').replace(/\/$/, '');
}

function renjiPayPhoneCredentials() {
  const token = cleanText(process.env.RENJI_PAYPHONE_TOKEN);
  const storeId = cleanText(process.env.RENJI_PAYPHONE_STORE_ID);
  if (!token || !storeId) throw catalogError('PayPhone todavía no está conectado para RENJI.', 503);
  return { token, storeId };
}

async function renjiPayPhoneRequest(url, body) {
  const { token } = renjiPayPhoneCredentials();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw catalogError(`PayPhone no pudo iniciar el cobro (${response.status}).`, 502);
  return payload;
}

const moneyCents = (value) => Math.round(toMoney(value) * 100);

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renjiItemDetailText(payload) {
  const catalogItems = catalogItemsFromPayload(payload);
  if (catalogItems.length) {
    return catalogItems.map((item, index) =>
      `${index + 1}. ${item.product_name || 'Pantalón baggy'} · ${item.color || ''} · Talla ${item.size}`
    ).join('\n');
  }
  const hoodieSize = payload.hoodieSize || payload.hoodie_size || payload.size || 'M';
  const pantsSize = payload.pantsSize || payload.pants_size || payload.size || 'M';
  if (payload.productId || payload.product_id) return `${payload.productName || payload.product_name || 'Pantalón baggy'} · ${payload.color} · Talla ${pantsSize}`;
  if (payload.selectionType === 'set' || payload.selection_type === 'set') {
    return `Hoodie ${hoodieSize} + Pantalon ${pantsSize}`;
  }
  if (payload.selectionType === 'hoodie' || payload.selection_type === 'hoodie') {
    return `Hoodie ${hoodieSize}`;
  }
  return `Pantalon ${pantsSize}`;
}

async function sendRenjiOrderConfirmationEmail(payload) {
  if (!emailTransportConfigured() || !payload.email) {
    return { sent: false, reason: 'SMTP no configurado o cliente sin correo' };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const detail = renjiItemDetailText(payload);
  const catalogItems = catalogItemsFromPayload(payload);
  const quantity = catalogItems.length
    ? catalogItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0)
    : Number(payload.quantity || 1);
  const isSeparation = payload.registrationType === 'separation' || payload.registration_type === 'separation';
  const deposit = toMoney(payload.depositAmount ?? payload.deposit_amount);
  const detailHtml = detail.split('\n').map((line) => `<div style="margin:6px 0">${escapeHtml(line)}</div>`).join('');

  await transporter.sendMail({
    from,
    to: payload.email,
    subject: isSeparation ? 'Confirmación de tu separación RENJI' : 'Confirmación de tu pedido RENJI',
    text: `Hola ${payload.customerName},

Recibimos tus datos para RENJI.

Prendas:
${detail}
Total de prendas: ${quantity}
${isSeparation ? `Abono registrado: $${deposit.toFixed(2)} (pendiente de revisión)\n` : ''}Referencia: ${payload.registrationId ? `Registro #${payload.registrationId}` : 'RENJI'}

Datos de envio:
Nombre: ${payload.customerName}
Cedula: ${payload.cedula}
Ciudad: ${payload.city}
Direccion: ${payload.address}
Celular: ${payload.phone}
Instagram: ${payload.instagram ? '@' + payload.instagram : 'No registrado'}
Correo: ${payload.email}

Por favor revisa que todo este correcto. Si necesitas corregir algun dato, contactanos por el mismo medio donde realizaste tu compra.`,
    html: `
      <div style="font-family:Arial,sans-serif;background:#09090b;color:#f8fafc;padding:24px;border-radius:14px">
        <h2 style="margin-top:0;color:#ffffff">Confirmacion de datos RENJI</h2>
        <p>Hola <strong>${escapeHtml(payload.customerName)}</strong>, recibimos tus datos correctamente.</p>
        <div style="background:#151518;border:1px solid #2f2f35;padding:16px;border-radius:12px;margin:16px 0">
          <p><strong>Prendas:</strong></p>
          ${detailHtml}
          <p><strong>Total de prendas:</strong> ${quantity}</p>
          ${isSeparation ? `<p><strong>Abono registrado:</strong> $${deposit.toFixed(2)} · pendiente de revisión</p>` : ''}
          ${payload.registrationId ? `<p><strong>Referencia:</strong> Registro #${payload.registrationId}</p>` : ''}
        </div>
        <div style="background:#111827;border:1px solid #273449;padding:16px;border-radius:12px">
          <p><strong>Nombre:</strong> ${escapeHtml(payload.customerName)}</p>
          <p><strong>Cedula:</strong> ${escapeHtml(payload.cedula)}</p>
          <p><strong>Ciudad:</strong> ${escapeHtml(payload.city)}</p>
          <p><strong>Direccion:</strong> ${escapeHtml(payload.address)}</p>
          <p><strong>Celular:</strong> ${escapeHtml(payload.phone)}</p>
          <p><strong>Instagram:</strong> ${payload.instagram ? '@' + escapeHtml(payload.instagram) : 'No registrado'}</p>
          <p><strong>Correo:</strong> ${escapeHtml(payload.email)}</p>
        </div>
        <p style="color:#cbd5e1;font-size:13px">Revisa que tus datos esten correctos. Si necesitas corregir algo, contactanos por el mismo medio donde realizaste tu compra.</p>
      </div>
    `
  });

  return { sent: true };
}

function normalizeItemType(value) {
  return itemTypes.includes(value) ? value : '';
}

function normalizeSize(value) {
  const size = cleanText(value).toUpperCase();
  return sizes.includes(size) ? size : '';
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readPaymentReceipt(body, { required = false } = {}) {
  const data = cleanText(body.payment_receipt_data);
  if (!data) {
    if (required) throw catalogError('Sube el comprobante de tu abono para registrar la separación.', 400);
    return { data: '', name: '', mime: '', hash: '' };
  }
  const match = data.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw catalogError('El comprobante debe ser una imagen JPG, PNG, WEBP o un archivo PDF.', 400);
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length < 100 || bytes.length > 5 * 1024 * 1024) {
    throw catalogError('El comprobante debe pesar entre 100 bytes y 5 MB.', 400);
  }
  const originalName = cleanText(body.payment_receipt_name).replace(/[^a-zA-Z0-9._ -]/g, '').slice(0, 120);
  return {
    data,
    name: originalName || `comprobante.${match[1] === 'application/pdf' ? 'pdf' : match[1].split('/')[1].replace('jpeg', 'jpg')}`,
    mime: match[1],
    hash: createHash('sha256').update(bytes).digest('hex')
  };
}

function catalogItemsFromPayload(payload) {
  const items = payload.catalogItems || payload.catalog_items || parseJsonArray(payload.catalog_items_json);
  return Array.isArray(items) ? items : [];
}

function readPublicCatalogItems(db, establishmentId, body, legacyPayload) {
  const suppliedItems = Array.isArray(body.items) ? body.items : [];
  if (suppliedItems.length > 10) throw catalogError('Puedes agregar un máximo de diez combinaciones de prenda y talla por pedido.', 400);
  const rawItems = suppliedItems.length ? suppliedItems : [{
    product_id: legacyPayload.productId,
    size: legacyPayload.pantsSize,
    quantity: legacyPayload.quantity
  }];
  if (!rawItems.length) throw catalogError('Selecciona al menos una prenda.', 400);

  return rawItems.map((item) => {
    const quantity = Number(item.quantity ?? 1);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
      throw catalogError('La cantidad por talla debe estar entre 1 y 20.', 400);
    }
    const size = normalizeSize(item.size || item.pants_size);
    if (!size) throw catalogError('Selecciona la talla de cada prenda.', 400);
    const normalized = {
      productId: cleanText(item.product_id),
      selectionType: cleanText(item.item_type),
      pantsSize: size,
      size
    };
    const product = validateCatalogPayload(db, establishmentId, normalized);
    if (!renjiSizesForType(product.item_type).includes(size)) {
      throw catalogError(`La talla ${size} no corresponde a esta prenda. Selecciona una talla disponible.`, 400);
    }
    return {
      item_type: product.item_type,
      product_id: normalized.productId,
      product_name: normalized.productName,
      color: normalized.color,
      size,
      quantity,
      unit_price: toMoney(product.price),
      line_total: toMoney(Number(product.price || 0) * quantity)
    };
  });
}

function orderItemsForSelection(selectionType, quantity, sizesByType = {}) {
  const catalogItems = catalogItemsFromPayload(sizesByType);
  if (catalogItems.length) return catalogItems.map((item) => ({ ...item, item_type: item.item_type || 'pants' }));
  const qty = Math.max(1, Number(quantity || 1));
  const hoodieSize = sizesByType.hoodie_size || sizesByType.hoodieSize || sizesByType.size;
  const pantsSize = sizesByType.pants_size || sizesByType.pantsSize || sizesByType.size;
  if (sizesByType.productId || sizesByType.product_id) return [{ item_type: selectionType, product_id: sizesByType.productId || sizesByType.product_id, size: selectionType === 'hoodie' ? hoodieSize : pantsSize, quantity: qty }];
  if (selectionType === 'set') {
    return [
      { item_type: 'hoodie', size: hoodieSize, quantity: qty },
      { item_type: 'pants', size: pantsSize, quantity: qty }
    ];
  }
  return [{ item_type: selectionType, size: selectionType === 'pants' ? pantsSize : hoodieSize, quantity: qty }];
}

function formatOrder(row) {
  const garments = row.selection_type === 'set' ? Number(row.quantity || 0) * 2 : Number(row.quantity || 0);
  const hoodieSize = row.hoodie_size || row.size;
  const pantsSize = row.pants_size || row.size;
  const stockItems = parseJsonArray(row.stock_items_json);
  const productionItems = parseJsonArray(row.production_items_json);
  return {
    ...row,
    has_payment_receipt: Boolean(row.has_payment_receipt),
    customer_email: row.customer_email || '',
    hoodie_size: hoodieSize,
    pants_size: pantsSize,
    stock_items: stockItems,
    production_items: productionItems,
    production_status: row.production_status || 'ready',
    quantity: Number(row.quantity || 0),
    garments,
    deposit_amount: toMoney(row.deposit_amount),
    pending_amount: toMoney(row.pending_amount)
  };
}

function formatRegistration(row) {
  const hoodieSize = row.hoodie_size || row.size;
  const pantsSize = row.pants_size || row.size;
  const { payment_receipt_data: _receiptData, ...safeRow } = row;
  return {
    ...safeRow,
    has_payment_receipt: Boolean(row.has_payment_receipt ?? _receiptData),
    catalog_items: parseJsonArray(row.catalog_items_json),
    hoodie_size: hoodieSize,
    pants_size: pantsSize,
    quantity: Number(row.quantity || 0),
    deposit_amount: toMoney(row.deposit_amount)
  };
}

function launchForRecord(row, catalogById) {
  const productIds = new Set([
    row.product_id,
    ...parseJsonArray(row.catalog_items_json).map((item) => item.product_id),
    ...parseJsonArray(row.stock_items_json).map((item) => item.product_id),
    ...parseJsonArray(row.production_items_json).map((item) => item.product_id)
  ].filter(Boolean));
  const launches = [...productIds]
    .map((productId) => catalogById.get(productId))
    .filter(Boolean)
    .filter((launch, index, all) => all.findIndex((candidate) => candidate.id === launch.id) === index);
  if (!launches.length) return { launch_id: SUKUNA_LAUNCH.id, launch_name: SUKUNA_LAUNCH.name };
  if (launches.length === 1) return { launch_id: launches[0].id, launch_name: launches[0].name };
  return { launch_id: launches.map((launch) => launch.id).sort().join('+'), launch_name: launches.map((launch) => launch.name).join(' + ') };
}

function normalizedOrderSizes(row) {
  return {
    size: row.size || '',
    hoodie_size: row.hoodie_size || row.size || '',
    pants_size: row.pants_size || row.size || ''
  };
}

function orderSizeChanged(order, payload) {
  const current = normalizedOrderSizes(order);
  return current.size !== payload.size
    || current.hoodie_size !== payload.hoodieSize
    || current.pants_size !== payload.pantsSize;
}

function movementItemKey(row) {
  return `${row.item_type || ''}|${row.size || ''}`;
}

function detectHistoricallyEditedSizeOrderIds(db, establishmentId) {
  const rows = db.prepare(
    `SELECT order_id, item_type, size, notes
     FROM renji_stock_movements
     WHERE establishment_id = ?
       AND order_id IS NOT NULL
       AND movement_type = 'sale'
     ORDER BY id ASC`
  ).all(establishmentId);
  const byOrder = new Map();
  for (const row of rows) {
    const orderRows = byOrder.get(row.order_id) || { initial: new Set(), edited: new Set() };
    if (String(row.notes || '').toUpperCase().includes('EDICION')) {
      orderRows.edited.add(movementItemKey(row));
    } else {
      orderRows.initial.add(movementItemKey(row));
    }
    byOrder.set(row.order_id, orderRows);
  }
  const editedIds = new Set();
  for (const [orderId, itemSets] of byOrder.entries()) {
    if (!itemSets.edited.size || !itemSets.initial.size) continue;
    const hasDifferentSize = [...itemSets.edited].some((item) => !itemSets.initial.has(item));
    if (hasDifferentSize) editedIds.add(Number(orderId));
  }
  return editedIds;
}

function getRenjiEstablishment(db) {
  return db.prepare("SELECT * FROM establishments WHERE name = 'RENJI' AND status = 'active'").get()
    || db.prepare("SELECT * FROM establishments WHERE module_type = 'clothing' AND status = 'active' ORDER BY id ASC").get();
}

function readOrderPayload(body, { paidByDefault = false, registrationType = null, requireDeposit = false, requireEmail = false } = {}) {
  const customerName = cleanText(body.customer_name);
  const city = cleanText(body.customer_city);
  const address = cleanText(body.customer_address);
  const phone = cleanText(body.customer_phone);
  const cedula = cleanText(body.customer_cedula);
  const email = cleanText(body.customer_email).toLowerCase();
  const instagram = cleanText(body.customer_instagram).replace(/^@+/, '');
  const purchaseChannel = body.purchase_channel === 'instagram' ? 'instagram' : 'other';
  const selectionType = ['set', 'hoodie', 'pants'].includes(body.selection_type) ? body.selection_type : '';
  const baseSize = normalizeSize(body.size);
  const hoodieSize = normalizeSize(body.hoodie_size) || baseSize;
  const pantsSize = normalizeSize(body.pants_size) || baseSize;
  // The original order tables constrain this compatibility field to S/M/L/XL.
  // The real pants size is preserved in pants_size and in catalog_items_json.
  const size = selectionType === 'pants' ? (legacyPantsSize[pantsSize] || pantsSize) : hoodieSize;
  const quantity = Number(body.quantity ?? 1);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw catalogError('La cantidad debe ser un número entero entre 1 y 1000.', 400);
  }
  const depositAmount = toMoney(body.deposit_amount);
  const pendingAmount = paidByDefault ? 0 : toMoney(body.pending_amount);
  const paymentStatus = paidByDefault ? 'paid' : (body.payment_status === 'paid' ? 'paid' : 'pending');
  const normalizedRegistrationType = registrationType || (body.registration_type === 'separation' ? 'separation' : 'paid');
  const notes = cleanText(body.notes);

  if (!customerName || !city || !address || !phone || !selectionType || !size) {
    const error = new Error('Cliente, ciudad, direccion, celular, prenda y talla son obligatorios');
    error.status = 400;
    throw error;
  }

  if (selectionType === 'set' && (!hoodieSize || !pantsSize)) {
    const error = new Error('Selecciona talla de hoodie y talla de pantalon para el conjunto');
    error.status = 400;
    throw error;
  }

  if (purchaseChannel === 'instagram' && !instagram) {
    const error = new Error('El usuario de Instagram es obligatorio si la compra fue por Instagram');
    error.status = 400;
    throw error;
  }

  if (requireDeposit && depositAmount <= 0) {
    const error = new Error('El valor transferido para separar es obligatorio');
    error.status = 400;
    throw error;
  }

  if (requireEmail && !email) {
    const error = new Error('El correo electronico es obligatorio para confirmar tu pedido');
    error.status = 400;
    throw error;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw catalogError('Ingresa un correo electrónico válido.', 400);

  return {
    productId: cleanText(body.product_id) || null,
    productName: cleanText(body.product_name),
    color: cleanText(body.color) || 'Negro',
    customerName,
    cedula,
    email,
    city,
    address,
    phone,
    instagram,
    purchaseChannel,
    selectionType,
    size,
    hoodieSize,
    pantsSize,
    quantity,
    depositAmount,
    pendingAmount: paymentStatus === 'paid' ? 0 : pendingAmount,
    paymentStatus,
    registrationType: normalizedRegistrationType,
    notes
  };
}

function getRenjiOverview(db, establishmentId) {
  const sizeLabelNotices = privateSizeLabelNotices(db, establishmentId);
  const historicallyEditedSizeIds = detectHistoricallyEditedSizeOrderIds(db, establishmentId);
  const catalog = renjiCatalog(db, establishmentId);
  const catalogById = new Map(catalog.map((product) => [product.id, {
    id: product.launch_id || 'lanzamiento-2-pantalones',
    name: product.launch_name || 'Lanzamiento 2 · Pantalones baggy'
  }]));
  const stock = db
    .prepare(
      `SELECT *
       FROM renji_stock
       WHERE establishment_id = ?
       ORDER BY item_type ASC,
                CASE size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 WHEN 'XL' THEN 4 ELSE 5 END`
    )
    .all(establishmentId);

  const orders = db
    .prepare(
      `SELECT o.*, r.id AS payment_receipt_registration_id,
              r.payment_receipt_name, (r.id IS NOT NULL) AS has_payment_receipt
       FROM renji_orders o
       LEFT JOIN renji_registrations r ON r.id = (
         SELECT rr.id FROM renji_registrations rr
         WHERE rr.order_id = o.id AND rr.establishment_id = o.establishment_id
           AND rr.status = 'confirmed'
           AND rr.payment_receipt_data IS NOT NULL AND rr.payment_receipt_data <> ''
         ORDER BY rr.id DESC LIMIT 1
       )
       WHERE o.establishment_id = ?
       ORDER BY o.created_at DESC, o.id DESC`
    )
    .all(establishmentId)
    .map((row) => ({
      ...formatOrder(row),
      internal_fulfillment_notice: sizeLabelNotices.get(`order:${row.id}`) || '',
      ...launchForRecord(row, catalogById),
      size_edited: Number(row.size_edited || 0) || historicallyEditedSizeIds.has(Number(row.id)) ? 1 : 0
    }));
  // Do not materialize every base64 receipt in Node just to display the list.
  // The authenticated receipt endpoint loads only the document being opened.
  const registrationColumns = db.pragma('table_info(renji_registrations)')
    .filter(column => column.name !== 'payment_receipt_data')
    .map(column => `"${column.name.replaceAll('"', '""')}"`).join(', ');
  const registrations = db
    .prepare(
      `SELECT ${registrationColumns},
              (payment_receipt_data IS NOT NULL AND payment_receipt_data <> '') AS has_payment_receipt
       FROM renji_registrations
       WHERE establishment_id = ? AND status = 'pending'
       ORDER BY created_at DESC, id DESC`
    )
    .all(establishmentId)
    .map((row) => ({ ...formatRegistration(row), ...launchForRecord(row, catalogById),
      internal_fulfillment_notice: sizeLabelNotices.get(`registration:${row.id}`) || '' }));

  const launchMap = new Map([[SUKUNA_LAUNCH.id, SUKUNA_LAUNCH.name]]);
  for (const product of catalog) launchMap.set(product.launch_id, product.launch_name);
  for (const record of [...orders, ...registrations]) launchMap.set(record.launch_id, record.launch_name);
  const launches = [...launchMap].map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const soldGarments = orders.reduce((sum, order) => sum + order.garments, 0);
  const pendingPayments = orders
    .filter((order) => order.payment_status === 'pending')
    .reduce((sum, order) => sum + Number(order.pending_amount || 0), 0);
  const productionOrders = orders.filter((order) => (order.production_status || 'ready') !== 'ready');
  const productionItems = productionOrders.reduce((sum, order) => (
    sum + (order.production_items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0)
  ), 0);

  return {
    stock,
    catalog,
    launches,
    orders,
    registrations,
    summary: {
      sold_orders: orders.length,
      sold_garments: soldGarments,
      pending_shipping: orders.filter((order) => order.shipping_status !== 'sent').length,
      paid_orders: orders.filter((order) => order.payment_status === 'paid').length,
      pending_amount: toMoney(pendingPayments),
      pending_registrations: registrations.length,
      production_orders: productionOrders.length,
      production_items: productionItems
    }
  };
}

function assertRenjiBusiness(db, establishmentId) {
  const establishment = db.prepare('SELECT * FROM establishments WHERE id = ?').get(establishmentId);
  if (!establishment || establishment.module_type !== 'clothing') {
    const error = new Error('Este negocio no corresponde a Renji');
    error.status = 403;
    throw error;
  }
  return establishment;
}

function applyStockMovement(db, { establishmentId, orderId = null, itemType, size, quantity, movementType, notes = '', movementDate = null }) {
  const current = db
    .prepare('SELECT * FROM renji_stock WHERE establishment_id = ? AND item_type = ? AND size = ? AND color = ?')
    .get(establishmentId, itemType, size, 'Negro');

  if (!current) {
    db.prepare(
      `INSERT INTO renji_stock (establishment_id, item_type, size, color, quantity)
       VALUES (?, ?, ?, 'Negro', 0)`
    ).run(establishmentId, itemType, size);
  }

  const nextQuantity = Number(current?.quantity || 0) + Number(quantity || 0);
  if (nextQuantity < 0) {
    const label = itemType === 'hoodie' ? 'hoodie' : 'pantalon';
    const error = new Error(`Stock insuficiente para ${label} talla ${size}`);
    error.status = 400;
    throw error;
  }

  db.prepare(
    `UPDATE renji_stock
     SET quantity = ?, updated_at = datetime('now', 'localtime')
     WHERE establishment_id = ? AND item_type = ? AND size = ? AND color = ?`
  ).run(nextQuantity, establishmentId, itemType, size, 'Negro');

  db.prepare(
    `INSERT INTO renji_stock_movements
     (establishment_id, order_id, movement_date, item_type, size, color, quantity, movement_type, notes)
     VALUES (?, ?, ?, ?, ?, 'Negro', ?, ?, ?)`
  ).run(establishmentId, orderId, movementDate || new Date().toISOString().slice(0, 10), itemType, size, Number(quantity || 0), movementType, notes);
}

function currentStockQuantity(db, establishmentId, itemType, size) {
  const current = db
    .prepare('SELECT quantity FROM renji_stock WHERE establishment_id = ? AND item_type = ? AND size = ? AND color = ?')
    .get(establishmentId, itemType, size, 'Negro');
  return Number(current?.quantity || 0);
}

function reserveRenjiStockForOrder(db, { establishmentId, orderId, orderNumber, items, notesPrefix = '' }) {
  const stockItems = [];
  const productionItems = [];

  for (const item of items) {
    const requested = Math.max(0, Number(item.quantity || 0));
    if (item.product_id) {
      moveCatalogStock(db, establishmentId, item.product_id, item.size, -requested, `${notesPrefix}${orderNumber}`);
      stockItems.push({ ...item, quantity: requested });
      continue;
    }
    const available = currentStockQuantity(db, establishmentId, item.item_type, item.size);
    const reserved = Math.min(available, requested);
    const pending = requested - reserved;

    if (reserved > 0) {
      applyStockMovement(db, {
        establishmentId,
        orderId,
        itemType: item.item_type,
        size: item.size,
        quantity: -reserved,
        movementType: 'sale',
        notes: `${notesPrefix}${orderNumber}`.trim()
      });
      stockItems.push({ item_type: item.item_type, size: item.size, quantity: reserved });
    }

    if (pending > 0) {
      productionItems.push({ item_type: item.item_type, size: item.size, quantity: pending });
    }
  }

  const requestedTotal = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  reserveSizeLabels(db, establishmentId, 'order', orderId, stockItems);
  const productionTotal = productionItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const productionStatus = productionTotal <= 0
    ? 'ready'
    : productionTotal >= requestedTotal
      ? 'in_production'
      : 'partial_production';

  return { stockItems, productionItems, productionStatus };
}

function insertRenjiOrder(db, establishmentId, payload, { alreadyReserved = false } = {}) {
  if (payload.productId) validateCatalogPayload(db, establishmentId, payload);
  const result = db.prepare(
    `INSERT INTO renji_orders
     (establishment_id, customer_name, customer_cedula, customer_email, customer_city, customer_address, customer_phone, customer_instagram, purchase_channel, selection_type, size, hoodie_size, pants_size, quantity, deposit_amount, pending_amount, payment_status, shipping_status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_sent', ?)`
  ).run(
    establishmentId,
    payload.customerName,
    payload.cedula,
    payload.email,
    payload.city,
    payload.address,
    payload.phone,
    payload.instagram,
    payload.purchaseChannel,
    payload.selectionType,
    payload.size,
    payload.hoodieSize,
    payload.pantsSize,
    payload.quantity,
    payload.depositAmount,
    payload.pendingAmount,
    payload.paymentStatus,
    payload.notes
  );

  const orderId = result.lastInsertRowid;
  const orderNumber = `RENJI-${String(orderId).padStart(5, '0')}`;
  db.prepare('UPDATE renji_orders SET order_number = ? WHERE id = ?').run(orderNumber, orderId);
  if (payload.productId) db.prepare('UPDATE renji_orders SET product_id = ?, product_name = ?, color = ? WHERE id = ?')
    .run(payload.productId, payload.productName, payload.color, orderId);

  const items = orderItemsForSelection(payload.selectionType, payload.quantity, payload);
  const reservation = alreadyReserved
    ? { stockItems: items, productionItems: [], productionStatus: 'ready' }
    : reserveRenjiStockForOrder(db, { establishmentId, orderId, orderNumber, items });
  db.prepare(
    `UPDATE renji_orders
     SET stock_items_json = ?, production_items_json = ?, production_status = ?
     WHERE id = ?`
  ).run(
    JSON.stringify(reservation.stockItems),
    JSON.stringify(reservation.productionItems),
    reservation.productionStatus,
    orderId
  );

  return orderId;
}

function restoreOrderStock(db, order, reason = 'Reversa') {
  releaseSizeLabels(db, order.establishment_id, 'order', order.id);
  const restoredItems = [];
  const stockItems = parseJsonArray(order.stock_items_json);
  const itemsToRestore = order.stock_items_json != null ? stockItems : orderItemsForSelection(order.selection_type, order.quantity, order);
  for (const item of itemsToRestore) {
    if (item.product_id) {
      moveCatalogStock(db, order.establishment_id, item.product_id, item.size, Number(item.quantity), `${reason} ${order.order_number || order.id}`);
      restoredItems.push(item);
      continue;
    }
    applyStockMovement(db, {
      establishmentId: order.establishment_id,
      orderId: order.id,
      itemType: item.item_type,
      size: item.size,
      quantity: item.quantity,
      movementType: 'return',
      notes: `${reason} ${order.order_number || order.id}`
    });
    restoredItems.push({ item_type: item.item_type, size: item.size, quantity: item.quantity });
  }
  return restoredItems;
}

export function registerRenjiRoutes(app, db, getRequestEstablishmentId) {
  app.get('/api/renji/catalog', (req, res) => {
    const establishment = getRenjiEstablishment(db);
    if (!establishment) return res.status(404).json({ message: 'RENJI no está disponible' });
    res.set('Cache-Control', 'no-store').json({
      products: renjiCatalog(db, establishment.id).filter((product) => product.active),
      previous_collection: { name: 'Conjunto Sukuna', available: false },
      checkout: {
        payphone_configured: Boolean(process.env.RENJI_PAYPHONE_TOKEN && process.env.RENJI_PAYPHONE_STORE_ID),
        whatsapp_number: cleanText(process.env.RENJI_WHATSAPP_NUMBER)
      }
    });
  });

  const readCatalogProduct = (body, idOverride = '') => {
    const name = cleanText(body.name);
    const color = cleanText(body.color) || 'Negro';
    const itemType = normalizeItemType(body.item_type);
    const id = cleanText(idOverride || body.id || name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    const imageUrl = cleanText(body.image_url);
    const launchName = cleanText(body.launch_name) || `Lanzamiento · ${name}`;
    const launchId = cleanText(body.launch_id) || launchName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const price = toMoney(body.price);
    const compareAtPrice = toMoney(body.compare_at_price);
    if (!id || !name || !itemType || !imageUrl || !launchId) throw catalogError('Nombre, tipo, imagen y lanzamiento son obligatorios.', 400);
    if (!/^[a-z0-9-]{2,80}$/.test(id)) throw catalogError('El identificador del producto no es válido.', 400);
    if (!(imageUrl.startsWith('/renji/') || imageUrl.startsWith('https://') || imageUrl.startsWith('data:image/'))) {
      throw catalogError('La imagen debe ser un archivo seleccionado o una URL https válida.', 400);
    }
    if (imageUrl.length > 8_000_000) throw catalogError('La imagen es demasiado pesada. Usa una imagen menor a 6 MB.', 400);
    const stock = Object.fromEntries(renjiSizesForType(itemType).map((size) => {
      const quantity = Number(body.stock?.[size] ?? 0);
      if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 10000) throw catalogError(`El stock de talla ${size} no es válido.`, 400);
      return [size, quantity];
    }));
    return { id, name, color, itemType, imageUrl, launchId, launchName, description: cleanText(body.description),
      price, compareAtPrice, featured: body.featured ? 1 : 0, active: body.active === false ? 0 : 1,
      sortOrder: Number.isSafeInteger(Number(body.sort_order)) ? Number(body.sort_order) : 100, stock };
  };

  app.post('/api/renji/catalog/products', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const product = readCatalogProduct(req.body);
      db.transaction(() => {
        db.prepare(`INSERT INTO renji_catalog_products
          (establishment_id, id, name, color, image_url, active, launch_id, launch_name, item_type, description, price, compare_at_price, featured, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(establishmentId, product.id, product.name, product.color, product.imageUrl, product.active, product.launchId,
            product.launchName, product.itemType, product.description, product.price, product.compareAtPrice, product.featured, product.sortOrder);
        for (const size of renjiSizesForType(product.itemType)) {
          db.prepare('INSERT INTO renji_catalog_stock (establishment_id, product_id, size, quantity) VALUES (?, ?, ?, ?)')
            .run(establishmentId, product.id, size, product.stock[size]);
          if (product.stock[size]) db.prepare(`INSERT INTO renji_catalog_movements
            (establishment_id, product_id, size, quantity, notes) VALUES (?, ?, ?, ?, ?)`)
            .run(establishmentId, product.id, size, product.stock[size], 'Inventario inicial desde administrador');
        }
      })();
      res.status(201).json({ ok: true, product: renjiCatalog(db, establishmentId).find((entry) => entry.id === product.id) });
    } catch (error) {
      const duplicate = String(error.message || '').includes('UNIQUE constraint');
      res.status(duplicate ? 409 : (error.status || 500)).json({ message: duplicate ? 'Ya existe un producto con ese identificador.' : error.message });
    }
  });

  app.put('/api/renji/catalog/products/:id', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const existing = db.prepare('SELECT * FROM renji_catalog_products WHERE establishment_id = ? AND id = ?')
        .get(establishmentId, req.params.id);
      if (!existing) return res.status(404).json({ message: 'Producto no encontrado' });
      const product = readCatalogProduct(req.body, existing.id);
      db.transaction(() => {
        assertSizeLabelStock(db, establishmentId, existing.id, renjiSizesForType(product.itemType), product.stock);
        db.prepare(`UPDATE renji_catalog_products SET name = ?, color = ?, image_url = ?, active = ?, launch_id = ?, launch_name = ?,
          item_type = ?, description = ?, price = ?, compare_at_price = ?, featured = ?, sort_order = ?
          WHERE establishment_id = ? AND id = ?`)
          .run(product.name, product.color, product.imageUrl, product.active, product.launchId, product.launchName,
            product.itemType, product.description, product.price, product.compareAtPrice, product.featured, product.sortOrder,
            establishmentId, existing.id);
        for (const size of renjiSizesForType(product.itemType)) {
          const current = db.prepare(`SELECT quantity FROM renji_catalog_stock
            WHERE establishment_id = ? AND product_id = ? AND size = ?`).get(establishmentId, existing.id, size);
          const difference = product.stock[size] - Number(current?.quantity || 0);
          db.prepare(`INSERT INTO renji_catalog_stock (establishment_id, product_id, size, quantity) VALUES (?, ?, ?, ?)
            ON CONFLICT(establishment_id, product_id, size) DO UPDATE SET quantity = excluded.quantity`)
            .run(establishmentId, existing.id, size, product.stock[size]);
          if (difference) db.prepare(`INSERT INTO renji_catalog_movements
            (establishment_id, product_id, size, quantity, notes) VALUES (?, ?, ?, ?, ?)`)
            .run(establishmentId, existing.id, size, difference, 'Ajuste desde administrador');
        }
      })();
      res.json({ ok: true, product: renjiCatalog(db, establishmentId).find((entry) => entry.id === existing.id) });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo actualizar el producto' });
    }
  });

  const registerPublicOrder = (mode = 'paid') => async (req, res) => {
    try {
      const isSeparation = mode === 'separation';
      const isWhatsApp = mode === 'whatsapp';
      const establishment = getRenjiEstablishment(db);
      if (!establishment) return res.status(404).json({ message: 'RENJI no está disponible' });
      const firstItem = Array.isArray(req.body.items) ? req.body.items[0] : null;
      const payload = readOrderPayload({
        ...req.body,
        product_id: firstItem?.product_id || req.body.product_id,
        selection_type: firstItem?.item_type || req.body.selection_type || 'pants',
        size: firstItem?.size || req.body.size,
        pants_size: firstItem?.item_type === 'pants' ? firstItem?.size : req.body.pants_size,
        hoodie_size: firstItem?.item_type === 'hoodie' ? firstItem?.size : req.body.hoodie_size,
        quantity: firstItem ? Number(firstItem.quantity || 1) : req.body.quantity
      }, {
        paidByDefault: mode === 'paid', registrationType: isSeparation ? 'separation' : 'paid',
        requireDeposit: isSeparation, requireEmail: true
      });
      const catalogItems = readPublicCatalogItems(db, establishment.id, req.body, payload);
      const firstCatalogItem = catalogItems[0];
      const paymentReceipt = readPaymentReceipt(req.body, {
        required: isSeparation && catalogItems.some((item) => item.product_id === 'hoodie-itadori')
      });
      Object.assign(payload, {
        catalogItems,
        productId: firstCatalogItem.product_id,
        productName: firstCatalogItem.product_name,
        color: firstCatalogItem.color,
        size: firstCatalogItem.item_type === 'pants'
          ? (legacyPantsSize[firstCatalogItem.size] || firstCatalogItem.size)
          : firstCatalogItem.size,
        selectionType: firstCatalogItem.item_type,
        pantsSize: firstCatalogItem.item_type === 'pants' ? firstCatalogItem.size : payload.pantsSize,
        hoodieSize: firstCatalogItem.item_type === 'hoodie' ? firstCatalogItem.size : payload.hoodieSize,
        quantity: catalogItems.reduce((sum, item) => sum + item.quantity, 0)
      });
      payload.paymentStatus = mode === 'paid' ? 'paid' : 'pending';
      const totalAmount = toMoney(catalogItems.reduce((sum, item) => sum + Number(item.line_total || 0), 0));
      const requestKey = cleanText(req.body.request_key);
      if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestKey)) throw catalogError('Actualiza la página e intenta enviar tu pedido nuevamente.', 400);
      const requestHash = createHash('sha256').update(JSON.stringify({ payload, payment_receipt_hash: paymentReceipt.hash })).digest('hex');
      const result = db.transaction(() => {
        const previous = db.prepare('SELECT * FROM renji_registrations WHERE establishment_id = ? AND request_key = ?').get(establishment.id, requestKey);
        if (previous) {
          if (previous.status === 'deleted') throw catalogError('Este registro fue cancelado. Actualiza la página para crear otro pedido.');
          if (previous.request_hash !== requestHash) throw catalogError('Este envío ya fue registrado. Actualiza la página para crear otro pedido.');
          return { id: previous.id, duplicate: true, emailSent: Boolean(previous.email_sent) };
        }
        for (const item of catalogItems) {
          moveCatalogStock(db, establishment.id, item.product_id, item.size, -item.quantity, `Reserva web ${requestKey}`);
        }
        const inserted = db.prepare(`INSERT INTO renji_registrations
          (establishment_id, customer_name, customer_cedula, customer_email, customer_city, customer_address, customer_phone,
           customer_instagram, purchase_channel, selection_type, size, hoodie_size, pants_size, quantity, registration_type,
           deposit_amount, notes, product_id, product_name, color, stock_reserved, request_key, request_hash, catalog_items_json,
           payment_status, sales_origin, total_amount, payment_receipt_data, payment_receipt_name, payment_receipt_mime)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(establishment.id, payload.customerName, payload.cedula, payload.email, payload.city, payload.address,
            payload.phone, payload.instagram, payload.purchaseChannel, payload.selectionType, payload.size, payload.hoodieSize,
            payload.pantsSize, payload.quantity, payload.registrationType, payload.depositAmount, payload.notes,
            payload.productId, payload.productName, payload.color, requestKey, requestHash, JSON.stringify(catalogItems),
            payload.paymentStatus, isWhatsApp ? 'whatsapp' : 'web', totalAmount,
            paymentReceipt.data || null, paymentReceipt.name || null, paymentReceipt.mime || null);
        reserveSizeLabels(db, establishment.id, 'registration', inserted.lastInsertRowid, catalogItems);
        if (paymentReceipt.data) db.prepare("UPDATE renji_registrations SET payment_receipt_uploaded_at = datetime('now', 'localtime') WHERE id = ?")
          .run(inserted.lastInsertRowid);
        return { id: Number(inserted.lastInsertRowid), duplicate: false };
      })();
      let emailResult = { sent: result.emailSent || false };
      if (!result.duplicate) {
        emailResult = await sendRenjiOrderConfirmationEmail({ ...payload, registrationId: result.id }).catch(() => ({ sent: false }));
        db.prepare('UPDATE renji_registrations SET email_sent = ? WHERE id = ?').run(emailResult.sent ? 1 : 0, result.id);
      }
      res.status(result.duplicate ? 200 : 201).json({ ok: true, registration_id: result.id, email: { sent: emailResult.sent },
        product_name: payload.productName, color: payload.color, size: firstCatalogItem.size, quantity: payload.quantity,
        total: totalAmount, deposit_amount: payload.depositAmount,
        items: catalogItems });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo registrar tu pedido' });
    }
  };
  app.post('/api/renji/public-registrations', registerPublicOrder('paid'));
  app.post('/api/renji/public-separations', registerPublicOrder('separation'));
  app.post('/api/renji/public-orders', registerPublicOrder('whatsapp'));

  app.get('/api/renji/registrations/:id/payment-receipt', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const receipt = db.prepare(`SELECT payment_receipt_data, payment_receipt_name, payment_receipt_mime
        FROM renji_registrations WHERE id = ? AND establishment_id = ?`).get(req.params.id, establishmentId);
      if (!receipt?.payment_receipt_data) throw catalogError('Este registro no tiene comprobante adjunto.', 404);
      const match = receipt.payment_receipt_data.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[1] !== receipt.payment_receipt_mime) throw catalogError('El comprobante guardado no es válido.', 409);
      const filename = String(receipt.payment_receipt_name || 'comprobante').replace(/["\r\n]/g, '');
      res.set('Content-Type', receipt.payment_receipt_mime);
      res.set('Content-Disposition', `attachment; filename="${filename}"`);
      res.set('Cache-Control', 'private, no-store');
      res.send(Buffer.from(match[2], 'base64'));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo descargar el comprobante' });
    }
  });

  app.post('/api/renji/payments/payphone/prepare', async (req, res) => {
    try {
      const establishment = getRenjiEstablishment(db);
      const registrationId = Number(req.body.registration_id);
      const registration = establishment && Number.isSafeInteger(registrationId)
        ? db.prepare(`SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ? AND status = 'pending'`)
          .get(registrationId, establishment.id)
        : null;
      if (!registration) throw catalogError('No encontramos el pedido que deseas pagar.', 404);
      if (registration.payment_status === 'paid') throw catalogError('Este pedido ya está pagado.');
      if (Number(registration.total_amount || 0) <= 0) throw catalogError('Este producto aún no tiene un precio habilitado para pago en línea.', 400);
      const { storeId } = renjiPayPhoneCredentials();
      const clientTransactionId = `RENJI-${registration.id}`;
      const total = moneyCents(registration.total_amount);
      const response = await renjiPayPhoneRequest(
        process.env.RENJI_PAYPHONE_PREPARE_URL || process.env.PAYPHONE_PREPARE_URL || 'https://pay.payphonetodoesposible.com/api/button/Prepare',
        {
          amount: total, amountWithoutTax: total, amountWithTax: 0, tax: 0, service: 0, tip: 0,
          clientTransactionId,
          reference: `Pedido RENJI #${registration.id}`,
          storeId, currency: 'USD', timeZone: -5,
          responseUrl: `${renjiPublicUrl()}/api/renji/payments/payphone/response`,
          cancellationUrl: `${renjiPublicUrl()}/renji?payment=cancelled&order=${registration.id}`
        }
      );
      const paymentUrl = cleanText(response.payWithCard || response.payWithPayPhone);
      const providerReference = cleanText(response.paymentId);
      if (!paymentUrl || !providerReference) throw catalogError('PayPhone no devolvió el enlace de pago.', 502);
      db.prepare(`UPDATE renji_registrations SET payphone_provider_reference = ?, sales_origin = 'payphone' WHERE id = ?`)
        .run(providerReference, registration.id);
      res.json({ ok: true, payment_url: paymentUrl });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo iniciar el pago' });
    }
  });

  app.all('/api/renji/payments/payphone/response', async (req, res) => {
    const data = { ...(req.query || {}), ...(req.body || {}) };
    const clientTransactionId = cleanText(data.clientTransactionId || data.clientTransactionID || data.clientTxId);
    const paymentId = data.id || data.transactionId;
    const registrationId = Number(clientTransactionId.replace(/^RENJI-/, ''));
    const finish = (status) => res.redirect(303, `${renjiPublicUrl()}/renji?payment=${status}&order=${Number.isSafeInteger(registrationId) ? registrationId : ''}`);
    const establishment = getRenjiEstablishment(db);
    const registration = establishment && Number.isSafeInteger(registrationId)
      ? db.prepare(`SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ?`).get(registrationId, establishment.id)
      : null;
    if (!registration || !paymentId) return finish('failed');
    if (registration.payment_status === 'paid') return finish('success');
    try {
      const payment = await renjiPayPhoneRequest(
        process.env.RENJI_PAYPHONE_CONFIRM_URL || process.env.PAYPHONE_CONFIRM_URL || 'https://pay.payphonetodoesposible.com/api/button/V2/Confirm',
        { id: Number(paymentId), clientTxId: clientTransactionId }
      );
      const confirmedId = cleanText(payment.clientTransactionId || payment.ClientTransactionId);
      const statusCode = Number(payment.statusCode ?? payment.StatusCode);
      const transactionStatus = cleanText(payment.transactionStatus || payment.TransactionStatus).toLowerCase();
      const amount = Number(payment.amount ?? payment.Amount);
      if (confirmedId !== clientTransactionId || amount !== moneyCents(registration.total_amount)
        || statusCode !== 3 || transactionStatus !== 'approved') return finish('failed');
      db.prepare(`UPDATE renji_registrations SET payment_status = 'paid', paid_at = datetime('now', 'localtime'),
        payphone_provider_reference = ? WHERE id = ?`).run(cleanText(payment.transactionId || payment.TransactionId || paymentId), registration.id);
      return finish('success');
    } catch (error) {
      console.error('PayPhone RENJI:', error.message);
      return finish('failed');
    }
  });

  app.get('/api/renji/overview', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo cargar Renji' });
    }
  });

  app.post('/api/renji/stock', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const movementDate = cleanText(req.body.movement_date) || new Date().toISOString().slice(0, 10);
      const notes = cleanText(req.body.notes);
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      const validItems = items.map((item) => ({
        product_id: cleanText(item.product_id) || null,
        item_type: normalizeItemType(item.item_type),
        size: normalizeSize(item.size),
        quantity: Number(item.quantity || 0)
      })).filter((item) => item.item_type && item.size && Number.isSafeInteger(item.quantity) && item.quantity > 0);

      if (!validItems.length) {
        return res.status(400).json({ message: 'Agrega al menos una prenda con talla y cantidad' });
      }

      const transaction = db.transaction(() => {
        for (const item of validItems) {
          if (item.product_id) {
            const product = validateCatalogPayload(db, establishmentId, { productId: item.product_id, selectionType: item.item_type });
            if (!renjiSizesForType(product.item_type).includes(item.size)) {
              throw catalogError(`La talla ${item.size} no corresponde a ${product.name}.`, 400);
            }
            moveCatalogStock(db, establishmentId, item.product_id, item.size, item.quantity, `Ingreso ${movementDate} ${notes}`);
            continue;
          }
          applyStockMovement(db, {
            establishmentId,
            itemType: item.item_type,
            size: item.size,
            quantity: item.quantity,
            movementType: 'entry',
            movementDate,
            notes
          });
        }
      });
      transaction();
      res.status(201).json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo registrar stock' });
    }
  });

  app.post('/api/renji/orders', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const payload = readOrderPayload(req.body);
      if (!payload.productId) throw catalogError('El conjunto anterior está agotado. Selecciona un pantalón del catálogo.');

      const transaction = db.transaction(() => {
        insertRenjiOrder(db, establishmentId, payload);
      });

      transaction();
      res.status(201).json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo registrar la venta' });
    }
  });

  app.put('/api/renji/orders/:id', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const order = db.prepare('SELECT * FROM renji_orders WHERE id = ? AND establishment_id = ?').get(req.params.id, establishmentId);
      if (!order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      if (parseJsonArray(order.stock_items_json).length + parseJsonArray(order.production_items_json).length > 1) {
        throw catalogError('Este pedido contiene dos prendas y debe mantenerse unido.', 400);
      }
      const payload = readOrderPayload({ ...req.body, product_id: req.body.product_id ?? order.product_id });
      if (order.product_id && !payload.productId) throw catalogError('Selecciona un pantalón del catálogo.');
      if (payload.productId) validateCatalogPayload(db, establishmentId, payload);
      const sizeChanged = orderSizeChanged(order, payload);
      const transaction = db.transaction(() => {
        restoreOrderStock(db, order);
        const updateOrder = db.prepare(
          `UPDATE renji_orders
           SET customer_name = ?, customer_cedula = ?, customer_city = ?, customer_address = ?, customer_phone = ?,
               customer_email = ?, customer_instagram = ?, purchase_channel = ?, selection_type = ?, size = ?, hoodie_size = ?, pants_size = ?, quantity = ?,
               deposit_amount = ?, pending_amount = ?, payment_status = ?, notes = ?,
               stock_items_json = ?, production_items_json = ?, production_status = ?,
               size_edited = CASE WHEN ? = 1 THEN 1 ELSE size_edited END,
               size_edited_at = CASE WHEN ? = 1 THEN datetime('now', 'localtime') ELSE size_edited_at END,
               updated_at = datetime('now', 'localtime')
           WHERE id = ? AND establishment_id = ?`
        );
        const items = orderItemsForSelection(payload.selectionType, payload.quantity, payload);
        const reservation = reserveRenjiStockForOrder(db, {
          establishmentId,
          orderId: order.id,
          orderNumber: order.order_number || String(order.id),
          items,
          notesPrefix: 'Edicion '
        });
        updateOrder.run(
          payload.customerName,
          payload.cedula,
          payload.city,
          payload.address,
          payload.phone,
          payload.email,
          payload.instagram,
          payload.purchaseChannel,
          payload.selectionType,
          payload.size,
          payload.hoodieSize,
          payload.pantsSize,
          payload.quantity,
          payload.depositAmount,
          payload.pendingAmount,
          payload.paymentStatus,
          payload.notes,
          JSON.stringify(reservation.stockItems),
          JSON.stringify(reservation.productionItems),
          reservation.productionStatus,
          sizeChanged ? 1 : 0,
          sizeChanged ? 1 : 0,
          order.id,
          establishmentId
        );
        if (payload.productId) db.prepare('UPDATE renji_orders SET product_id = ?, product_name = ?, color = ? WHERE id = ?')
          .run(payload.productId, payload.productName, payload.color, order.id);
      });
      transaction();
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo editar el pedido' });
    }
  });

  app.delete('/api/renji/orders/:id', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const order = db.prepare('SELECT * FROM renji_orders WHERE id = ? AND establishment_id = ?').get(req.params.id, establishmentId);
      if (!order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      let restoredStock = [];
      const transaction = db.transaction(() => {
        restoredStock = restoreOrderStock(db, order, 'Reversa por eliminacion');
        db.prepare('DELETE FROM renji_orders WHERE id = ? AND establishment_id = ?').run(order.id, establishmentId);
      });
      transaction();
      res.json({ ...getRenjiOverview(db, establishmentId), restored_stock: restoredStock });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo eliminar el pedido' });
    }
  });

  app.put('/api/renji/registrations/:id', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const registration = db.prepare("SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ? AND status = 'pending'").get(req.params.id, establishmentId);
      if (!registration) return res.status(404).json({ message: 'Registro no encontrado o ya confirmado' });
      if (parseJsonArray(registration.catalog_items_json).length > 1) {
        throw catalogError('Este registro contiene dos prendas. Puedes confirmarlo o cancelarlo como un solo pedido.', 400);
      }
      const registrationType = req.body.registration_type === 'separation' ? 'separation' : 'paid';
      const payload = readOrderPayload({ ...req.body, product_id: req.body.product_id ?? registration.product_id }, {
        paidByDefault: registrationType === 'paid',
        registrationType,
        requireDeposit: registrationType === 'separation'
      });
      if (registration.product_id && !payload.productId) throw catalogError('Selecciona un pantalón del catálogo.');
      if (payload.productId) validateCatalogPayload(db, establishmentId, payload);
      db.transaction(() => {
        releaseRegistrationStock(db, registration, 'Edición');
        const catalogSize = payload.selectionType === 'hoodie' ? payload.hoodieSize : payload.pantsSize;
        if (payload.productId) {
          moveCatalogStock(db, establishmentId, payload.productId, catalogSize, -payload.quantity, `Edición registro ${registration.id}`);
          reserveSizeLabels(db, establishmentId, 'registration', registration.id,
            [{ product_id: payload.productId, size: catalogSize, quantity: payload.quantity }]);
        }
        const result = db.prepare(
          `UPDATE renji_registrations
           SET customer_name = ?, customer_cedula = ?, customer_city = ?, customer_address = ?, customer_phone = ?,
               customer_email = ?, customer_instagram = ?, purchase_channel = ?, selection_type = ?, size = ?, hoodie_size = ?, pants_size = ?, quantity = ?,
               registration_type = ?, deposit_amount = ?, notes = ?
           WHERE id = ? AND establishment_id = ? AND status = 'pending'`
        ).run(
          payload.customerName,
          payload.cedula,
          payload.city,
          payload.address,
          payload.phone,
          payload.email,
          payload.instagram,
          payload.purchaseChannel,
          payload.selectionType,
          payload.size,
          payload.hoodieSize,
          payload.pantsSize,
          payload.quantity,
          payload.registrationType,
          payload.depositAmount,
          payload.notes,
          req.params.id,
          establishmentId
        );
        if (!result.changes) {
          throw catalogError('Registro no encontrado o ya confirmado', 404);
        }
        if (payload.productId) db.prepare('UPDATE renji_registrations SET product_id = ?, product_name = ?, color = ?, stock_reserved = 1, email_sent = 0, catalog_items_json = ? WHERE id = ?')
          .run(payload.productId, payload.productName, payload.color, JSON.stringify([{
            item_type: payload.selectionType, product_id: payload.productId, product_name: payload.productName,
            color: payload.color, size: catalogSize, quantity: payload.quantity
          }]), registration.id);
      })();
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo editar el registro' });
    }
  });

  app.delete('/api/renji/registrations/:id', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      db.transaction(() => {
        const registration = db.prepare("SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ? AND status = 'pending'").get(req.params.id, establishmentId);
        if (!registration) throw catalogError('Registro no encontrado o ya procesado', 404);
        releaseRegistrationStock(db, registration, 'Cancelación');
        db.prepare("UPDATE renji_registrations SET status = 'deleted', stock_reserved = 0 WHERE id = ?").run(registration.id);
      })();
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo eliminar el registro' });
    }
  });

  app.post('/api/renji/registrations/:id/confirm', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const registration = db
        .prepare("SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ? AND status = 'pending'")
        .get(req.params.id, establishmentId);
      if (!registration) {
        return res.status(404).json({ message: 'Registro no encontrado o ya procesado' });
      }
      const isSeparation = registration.registration_type === 'separation';
      const registrationIsPaid = (registration.payment_status || (isSeparation ? 'pending' : 'paid')) === 'paid';
      const payload = readOrderPayload(registration, {
        paidByDefault: registrationIsPaid,
        registrationType: registration.registration_type || 'paid',
        requireDeposit: isSeparation && Number(registration.deposit_amount || 0) > 0
      });
      payload.paymentStatus = registrationIsPaid ? 'paid' : 'pending';
      payload.catalogItems = parseJsonArray(registration.catalog_items_json);
      const transaction = db.transaction(() => {
        const orderId = insertRenjiOrder(db, establishmentId, payload, { alreadyReserved: Boolean(registration.product_id && registration.stock_reserved) });
        if (registration.product_id && registration.stock_reserved) confirmSizeLabels(db, establishmentId, registration.id, orderId);
        db.prepare(
          `UPDATE renji_registrations
           SET status = 'confirmed', stock_reserved = 0, order_id = ?, confirmed_at = datetime('now', 'localtime')
           WHERE id = ? AND establishment_id = ?`
        ).run(orderId, registration.id, establishmentId);
      });
      transaction();
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo confirmar el registro' });
    }
  });

  app.post('/api/renji/registrations/:id/resend-email', requireAdmin, async (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const registration = db.prepare("SELECT * FROM renji_registrations WHERE id = ? AND establishment_id = ? AND status = 'pending'").get(req.params.id, establishmentId);
      if (!registration) throw catalogError('Registro no encontrado', 404);
      const payload = readOrderPayload(registration, { requireEmail: true });
      payload.catalogItems = parseJsonArray(registration.catalog_items_json);
      const result = await sendRenjiOrderConfirmationEmail({ ...payload, registrationId: registration.id });
      if (!result.sent) throw catalogError('No se pudo enviar el correo. Revisa la configuración de correo.', 503);
      db.prepare('UPDATE renji_registrations SET email_sent = 1 WHERE id = ?').run(registration.id);
      res.json({ ok: true });
    } catch (error) {
      res.status(error.status || 500).json({ message: 'No se pudo enviar la confirmación por correo. El pedido sigue registrado.' });
    }
  });

  app.patch('/api/renji/orders/:id/payment', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const order = db.prepare('SELECT * FROM renji_orders WHERE id = ? AND establishment_id = ?').get(req.params.id, establishmentId);
      if (!order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      const paymentStatus = req.body.payment_status === 'paid' ? 'paid' : 'pending';
      const pendingAmount = paymentStatus === 'paid' ? 0 : toMoney(req.body.pending_amount);
      db.prepare(
        `UPDATE renji_orders
         SET payment_status = ?, pending_amount = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ? AND establishment_id = ?`
      ).run(paymentStatus, pendingAmount, req.params.id, establishmentId);
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo actualizar el pago' });
    }
  });

  app.patch('/api/renji/orders/:id/shipping', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const shippingStatus = req.body.shipping_status === 'sent' ? 'sent' : 'not_sent';
      const order = db.prepare('SELECT * FROM renji_orders WHERE id = ? AND establishment_id = ?').get(req.params.id, establishmentId);
      if (!order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      if (shippingStatus === 'sent' && (order.production_status || 'ready') !== 'ready') {
        return res.status(400).json({ message: 'No puedes marcar enviado mientras hay prendas en produccion.' });
      }
      const result = db.prepare(
        `UPDATE renji_orders
         SET shipping_status = ?,
             sent_at = CASE WHEN ? = 'sent' THEN datetime('now', 'localtime') ELSE NULL END,
             updated_at = datetime('now', 'localtime')
         WHERE id = ? AND establishment_id = ?`
      ).run(shippingStatus, shippingStatus, req.params.id, establishmentId);
      if (!result.changes) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo actualizar el envio' });
    }
  });

  app.patch('/api/renji/orders/:id/production-ready', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const order = db.prepare('SELECT * FROM renji_orders WHERE id = ? AND establishment_id = ?').get(req.params.id, establishmentId);
      if (!order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }
      const stockItems = parseJsonArray(order.stock_items_json);
      const productionItems = parseJsonArray(order.production_items_json);
      if (!productionItems.length) {
        return res.json(getRenjiOverview(db, establishmentId));
      }
      db.prepare(
        `UPDATE renji_orders
         SET stock_items_json = ?,
             production_items_json = '[]',
             production_status = 'ready',
             updated_at = datetime('now', 'localtime')
         WHERE id = ? AND establishment_id = ?`
      ).run(JSON.stringify([...stockItems, ...productionItems]), order.id, establishmentId);
      res.json(getRenjiOverview(db, establishmentId));
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo marcar como listo' });
    }
  });

  app.post('/api/renji/guides', requireAdmin, (req, res) => {
    try {
      const establishmentId = getRequestEstablishmentId(req);
      assertRenjiBusiness(db, establishmentId);
      const ids = (Array.isArray(req.body.order_ids) ? req.body.order_ids : [])
        .map((id) => Number(id))
        .filter(Boolean);
      if (!ids.length) {
        return res.status(400).json({ message: 'Selecciona al menos un cliente para generar guias' });
      }

      const placeholders = ids.map(() => '?').join(',');
      const orders = db.prepare(
        `SELECT *
         FROM renji_orders
         WHERE establishment_id = ?
           AND payment_status = 'paid'
           AND COALESCE(production_status, 'ready') = 'ready'
           AND id IN (${placeholders})
         ORDER BY customer_name COLLATE NOCASE ASC, id ASC`
      ).all(establishmentId, ...ids).map(formatOrder);
      if (orders.length !== ids.length) {
        return res.status(400).json({ message: 'Solo los pedidos pagados y sin produccion pendiente pueden generar guia' });
      }

      const transaction = db.transaction(() => {
        db.prepare(
          `UPDATE renji_orders
           SET shipping_status = 'sent',
               sent_at = COALESCE(sent_at, datetime('now', 'localtime')),
               updated_at = datetime('now', 'localtime')
           WHERE establishment_id = ?
             AND payment_status = 'paid'
             AND COALESCE(production_status, 'ready') = 'ready'
             AND id IN (${placeholders})`
        ).run(establishmentId, ...ids);
      });
      transaction();

      res.json({ guides: orders, overview: getRenjiOverview(db, establishmentId) });
    } catch (error) {
      res.status(error.status || 500).json({ message: error.message || 'No se pudo generar guias' });
    }
  });
}
