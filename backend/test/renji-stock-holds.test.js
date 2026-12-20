import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { initRenjiStockHolds, applyItadoriTemporaryHold, releaseExpiredRenjiStockHolds } from '../src/renji-stock-holds.js';

test('two Itadori L units return at 19:28 Ecuador once, preserving intervening sales and restarts', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`CREATE TABLE establishments (id INTEGER, name TEXT, module_type TEXT);
      INSERT INTO establishments VALUES (6, 'RENJI', 'clothing'), (7, 'OTHER', 'clothing');
      CREATE TABLE renji_catalog_stock (establishment_id INTEGER, product_id TEXT, size TEXT, quantity INTEGER);
      INSERT INTO renji_catalog_stock VALUES (6, 'hoodie-itadori', 'L', 5), (6, 'hoodie-itadori', 'XL', 3), (7, 'hoodie-itadori', 'L', 5);`);
    initRenjiStockHolds(db);
    const end = Date.parse('2026-12-19T19:28:00-05:00');
    const stock = () => db.prepare("SELECT quantity FROM renji_catalog_stock WHERE establishment_id = 6 AND size = 'L'").get().quantity;
    assert.equal(applyItadoriTemporaryHold(db, 7, end - 60000), false);
    assert.equal(applyItadoriTemporaryHold(db, 6, end - 60000), true);
    assert.equal(stock(), 3);
    initRenjiStockHolds(db);
    assert.equal(applyItadoriTemporaryHold(db, 6, end - 30000), false);
    assert.equal(stock(), 3);
    db.prepare("UPDATE renji_catalog_stock SET quantity = quantity - 1 WHERE establishment_id = 6 AND size = 'L'").run();
    assert.equal(releaseExpiredRenjiStockHolds(db, end - 1), 0);
    assert.equal(stock(), 2);
    assert.equal(releaseExpiredRenjiStockHolds(db, end), 1);
    assert.equal(stock(), 4);
    assert.equal(releaseExpiredRenjiStockHolds(db, end + 1), 0);
    assert.equal(applyItadoriTemporaryHold(db, 6, end + 2), false);
    assert.equal(stock(), 4);
    assert.equal(db.prepare("SELECT quantity FROM renji_catalog_stock WHERE establishment_id = 6 AND size = 'XL'").get().quantity, 3);
    db.prepare('DELETE FROM renji_stock_holds').run();
    assert.equal(applyItadoriTemporaryHold(db, 6, end + 3), false, 'a delayed deployment must not hold stock after the deadline');
    assert.equal(stock(), 4);
  } finally { db.close(); }
});
