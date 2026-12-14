import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { initRenjiCatalog } from '../src/renji-catalog.js';

test('RENJI migrates pants from letter sizes to numeric sizes without changing black stock', () => {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE renji_orders (id INTEGER PRIMARY KEY);
    CREATE TABLE renji_registrations (id INTEGER PRIMARY KEY, establishment_id INTEGER, request_key TEXT);
    CREATE TABLE renji_catalog_products (
      establishment_id INTEGER NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
      color TEXT NOT NULL, image_url TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      launch_id TEXT NOT NULL, launch_name TEXT NOT NULL, item_type TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 100,
      PRIMARY KEY (establishment_id, id)
    );
    CREATE TABLE renji_catalog_stock (
      establishment_id INTEGER NOT NULL, product_id TEXT NOT NULL,
      size TEXT NOT NULL CHECK (size IN ('S','M','L','XL')),
      quantity INTEGER NOT NULL CHECK (quantity >= 0),
      PRIMARY KEY (establishment_id, product_id, size)
    );
    CREATE TABLE renji_catalog_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, establishment_id INTEGER NOT NULL,
      product_id TEXT NOT NULL, size TEXT NOT NULL, quantity INTEGER NOT NULL,
      notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const saveProduct = db.prepare(`INSERT INTO renji_catalog_products
    (establishment_id, id, name, color, image_url, launch_id, launch_name, item_type)
    VALUES (1, ?, 'Producto', ?, '/renji/test.jpg', 'lanzamiento', 'Lanzamiento', ?)`);
  saveProduct.run('baggy-negro', 'Negro', 'pants');
  saveProduct.run('baggy-gris', 'Gris', 'pants');
  saveProduct.run('hoodie-toros-negros', 'Negro', 'hoodie');
  const saveStock = db.prepare('INSERT INTO renji_catalog_stock VALUES (1, ?, ?, ?)');
  for (const [size, quantity] of Object.entries({ S: 0, M: 0, L: 1, XL: 1 })) saveStock.run('baggy-negro', size, quantity);
  for (const [size, quantity] of Object.entries({ S: 1, M: 0, L: 1, XL: 1 })) saveStock.run('baggy-gris', size, quantity);
  for (const [size, quantity] of Object.entries({ S: 1, M: 4, L: 3, XL: 3 })) saveStock.run('hoodie-toros-negros', size, quantity);

  initRenjiCatalog(db);
  initRenjiCatalog(db);

  const stock = (productId) => db.prepare(`SELECT size, quantity FROM renji_catalog_stock
    WHERE establishment_id = 1 AND product_id = ? ORDER BY size`).all(productId);
  assert.deepEqual(stock('baggy-negro'), [
    { size: '30', quantity: 0 }, { size: '32', quantity: 0 },
    { size: '34', quantity: 1 }, { size: '36', quantity: 1 }
  ]);
  assert.deepEqual(stock('baggy-gris'), [
    { size: '30', quantity: 0 }, { size: '32', quantity: 1 },
    { size: '34', quantity: 1 }, { size: '36', quantity: 1 }
  ]);
  assert.deepEqual(stock('hoodie-toros-negros'), [
    { size: 'L', quantity: 3 }, { size: 'M', quantity: 4 },
    { size: 'S', quantity: 1 }, { size: 'XL', quantity: 3 }
  ]);
  db.close();
});
