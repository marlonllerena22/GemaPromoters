import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import nodemailer from 'nodemailer';

process.env.DB_PATH = ':memory:';
const { db, initDb } = await import('../src/db.js');
const { registerRenjiRoutes } = await import('../src/renji-routes.js');
const { seedRenjiCatalog } = await import('../src/renji-catalog.js');
const { applyItadoriSizeTransfer } = await import('../src/renji-size-labels.js');
const { createToken } = await import('../src/auth.js');

test('RENJI tracks the three equivalent label-L units privately throughout the order lifecycle', async (t) => {
  initDb();
  const original = db.prepare("SELECT id FROM establishments WHERE name = 'RENJI'").get().id;
  db.prepare("UPDATE establishments SET name = 'OTHER CLOTHING' WHERE id = ?").run(original);
  db.prepare("UPDATE establishments SET name = 'RENJI', module_type = 'clothing' WHERE id = 6").run();
  seedRenjiCatalog(db, 6);
  db.prepare("UPDATE renji_catalog_stock SET quantity = 0 WHERE establishment_id = 6 AND product_id = 'hoodie-itadori' AND size = 'XL'").run();
  const stock = (size, business = 6) => db.prepare("SELECT quantity FROM renji_catalog_stock WHERE establishment_id = ? AND product_id = 'hoodie-itadori' AND size = ?").get(business, size).quantity;
  const remaining = () => db.prepare('SELECT remaining FROM renji_size_label_batches WHERE establishment_id = 6').get().remaining;
  const registration = id => db.prepare('SELECT * FROM renji_registrations WHERE id = ?').get(id);
  const messages = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async message => messages.push(message) }));
  for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
    const previous = process.env[key];
    process.env[key] = 'isolated-test';
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const app = express();
  app.use(express.json());
  registerRenjiRoutes(app, db, req => req.user.establishmentId);
  const server = await new Promise(resolve => { const running = app.listen(0, '127.0.0.1', () => resolve(running)); });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const token = createToken({ role: 'admin', establishmentId: 6 });
  const base = `http://127.0.0.1:${server.address().port}/api/renji`;
  async function request(path, method = 'GET', body, authorization = token) {
    const response = await fetch(base + path, { method,
      headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  const payload = (quantity = 1, size = 'XL') => ({
    request_key: randomUUID(), customer_name: 'Prueba privada', customer_email: 'test@example.invalid',
    customer_city: 'Ambato', customer_address: 'Dirección de prueba', customer_phone: '0990000000',
    selection_type: 'hoodie', product_id: 'hoodie-itadori', size, hoodie_size: size, pants_size: 'M', quantity,
    items: [{ product_id: 'hoodie-itadori', item_type: 'hoodie', size, quantity }]
  });

  await t.test('transfer is scoped, atomic, and applied once; public catalog has no private fields', async () => {
    assert.equal(applyItadoriSizeTransfer(db, original), false);
    assert.equal(stock('L', original), 8);
    assert.equal(applyItadoriSizeTransfer(db, 6), true);
    assert.equal(stock('L'), 5);
    assert.equal(stock('XL'), 3);
    assert.equal(applyItadoriSizeTransfer(db, 6), false);
    assert.equal(stock('L') + stock('XL'), 8);
    assert.equal(remaining(), 3);
    const catalog = await request('/catalog', 'GET', null, '');
    assert.equal(catalog.status, 200);
    assert.doesNotMatch(JSON.stringify(catalog.body), /label_size|batch_key|internal_fulfillment|equivalentes|etiqueta/);
    assert.equal((await request('/overview', 'GET', null, '')).status, 401);
  });

  let firstId;
  await t.test('duplicate lines and retries cannot consume labels twice; emails and public responses stay clean', async () => {
    const body = payload(1);
    body.items.push({ ...body.items[0] });
    const first = await request('/public-orders', 'POST', body, '');
    assert.equal(first.status, 201);
    firstId = first.body.registration_id;
    assert.equal(remaining(), 1);
    assert.equal(stock('XL'), 1);
    assert.equal((await request('/public-orders', 'POST', body, '')).status, 200);
    assert.equal(remaining(), 1);
    assert.equal(messages.length, 1);
    assert.match(messages[0].text, /Talla XL/);
    assert.doesNotMatch(messages[0].text + messages[0].html + JSON.stringify(first.body), /label_size|internal_fulfillment|etiqueta|equivalentes/);
    const overview = await request('/overview');
    assert.match(overview.body.registrations.find(row => row.id === firstId).internal_fulfillment_notice, /2 unidad\(es\) con etiqueta L, equivalentes a XL/);
    const other = await request('/overview', 'GET', null, createToken({ role: 'admin', establishmentId: original }));
    assert.equal(other.body.registrations.some(row => row.id === firstId), false);
  });

  await t.test('failed overbooking rolls back and confirmation carries the private notice without another debit', async () => {
    assert.equal((await request('/public-orders', 'POST', payload(2), '')).status, 409);
    assert.equal(remaining(), 1);
    const result = await request(`/registrations/${firstId}/confirm`, 'POST');
    assert.equal(result.status, 200);
    const orderId = registration(firstId).order_id;
    assert.match(result.body.orders.find(row => row.id === orderId).internal_fulfillment_notice, /2 unidad/);
    assert.equal(remaining(), 1);
    assert.equal(stock('XL'), 1);
    assert.equal((await request(`/registrations/${firstId}/confirm`, 'POST')).status, 404);
    assert.equal((await request(`/orders/${orderId}`, 'DELETE')).status, 200);
    assert.equal(remaining(), 3);
    assert.equal(stock('XL'), 3);
    assert.equal((await request(`/orders/${orderId}`, 'DELETE')).status, 404);
    assert.equal(remaining(), 3);
  });

  await t.test('mixed XL stock labels only three units and cancellation restores exactly those three', async () => {
    assert.equal((await request('/stock', 'POST', { items: [{ product_id: 'hoodie-itadori', item_type: 'hoodie', size: 'XL', quantity: 2 }] })).status, 201);
    const result = await request('/public-orders', 'POST', payload(4), '');
    assert.equal(result.status, 201);
    assert.equal(remaining(), 0);
    const id = result.body.registration_id;
    const overview = await request('/overview');
    assert.match(overview.body.registrations.find(row => row.id === id).internal_fulfillment_notice, /3 unidad/);
    const ordinary = await request('/public-orders', 'POST', payload(1), '');
    assert.equal(ordinary.status, 201);
    const ordinaryId = ordinary.body.registration_id;
    assert.equal((await request('/overview')).body.registrations.find(row => row.id === ordinaryId).internal_fulfillment_notice, '');
    assert.equal((await request(`/registrations/${ordinaryId}`, 'DELETE')).status, 200);
    assert.equal(remaining(), 0);
    assert.equal((await request(`/registrations/${id}`, 'DELETE')).status, 200);
    assert.equal(remaining(), 3);
    assert.equal(stock('XL'), 5);
  });

  await t.test('editing and direct sales follow hoodie size, not the legacy pants field', async () => {
    const result = await request('/public-orders', 'POST', payload(1), '');
    const id = result.body.registration_id;
    const edited = await request(`/registrations/${id}`, 'PUT', { ...payload(1, 'L'), pants_size: 'XL' });
    assert.equal(edited.status, 200);
    assert.equal(remaining(), 3);
    assert.equal(stock('L'), 4);
    assert.equal(edited.body.registrations.find(row => row.id === id).internal_fulfillment_notice, '');
    assert.equal((await request(`/registrations/${id}`, 'DELETE')).status, 200);
    const direct = await request('/orders', 'POST', payload(2));
    assert.equal(direct.status, 201);
    const order = direct.body.orders[0];
    assert.match(order.internal_fulfillment_notice, /2 unidad/);
    assert.equal(remaining(), 1);
    const failed = await request(`/orders/${order.id}`, 'PUT', payload(99));
    assert.equal(failed.status, 409);
    assert.equal(remaining(), 1);
    const changed = await request(`/orders/${order.id}`, 'PUT', payload(1, 'L'));
    assert.equal(changed.status, 200);
    assert.equal(remaining(), 3);
    assert.equal(changed.body.orders.find(row => row.id === order.id).internal_fulfillment_notice, '');
    assert.equal((await request(`/orders/${order.id}`, 'DELETE')).status, 200);
    assert.equal(applyItadoriSizeTransfer(db, 6), false);
    assert.equal(stock('L'), 5);
    assert.equal(stock('XL'), 5);
  });

  await t.test('absolute stock edits cannot discard the tracked private units', async () => {
    const product = (await request('/catalog')).body.products.find(row => row.id === 'hoodie-itadori');
    const before = stock('XL');
    const changed = await request('/catalog/products/hoodie-itadori', 'PUT', {
      ...product, stock: { S: 3, M: 8, L: 5, XL: 0 }
    });
    assert.equal(changed.status, 409);
    assert.equal(stock('XL'), before);
    assert.equal(remaining(), 3);
  });
});
