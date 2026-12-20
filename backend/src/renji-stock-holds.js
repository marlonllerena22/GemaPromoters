const ITADORI_HOLD_END = Date.parse('2026-12-19T19:28:00-05:00');

export function initRenjiStockHolds(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS renji_stock_holds (
    hold_key TEXT PRIMARY KEY, establishment_id INTEGER NOT NULL,
    product_id TEXT NOT NULL, size TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    expires_at INTEGER NOT NULL, restored_at INTEGER
  )`);
}

export function releaseExpiredRenjiStockHolds(db, now = Date.now()) {
  return db.transaction(() => {
    const rows = db.prepare('SELECT * FROM renji_stock_holds WHERE restored_at IS NULL AND expires_at <= ?').all(now);
    for (const hold of rows) {
      const updated = db.prepare(`UPDATE renji_catalog_stock SET quantity = quantity + ?
        WHERE establishment_id = ? AND product_id = ? AND size = ?`)
        .run(hold.quantity, hold.establishment_id, hold.product_id, hold.size);
      if (!updated.changes) throw new Error('No se encontró la variante para restaurar la reserva temporal de RENJI.');
      db.prepare('UPDATE renji_stock_holds SET restored_at = ? WHERE hold_key = ?').run(now, hold.hold_key);
    }
    return rows.length;
  })();
}

export function applyItadoriTemporaryHold(db, establishmentId, now = Date.now()) {
  releaseExpiredRenjiStockHolds(db, now);
  // One explicitly requested hold. Never apply after its deadline or to another business.
  if (Number(establishmentId) !== 6 || now >= ITADORI_HOLD_END) return false;
  if (!db.prepare("SELECT 1 FROM establishments WHERE id = ? AND name = 'RENJI' AND module_type = 'clothing'").get(establishmentId)) return false;
  return db.transaction(() => {
    const key = 'itadori-L-2-until-20261219-1928';
    if (db.prepare('SELECT 1 FROM renji_stock_holds WHERE hold_key = ?').get(key)) return false;
    const updated = db.prepare(`UPDATE renji_catalog_stock SET quantity = quantity - 2
      WHERE establishment_id = ? AND product_id = 'hoodie-itadori' AND size = 'L' AND quantity >= 2`).run(establishmentId);
    if (!updated.changes) return false;
    db.prepare(`INSERT INTO renji_stock_holds (hold_key, establishment_id, product_id, size, quantity, expires_at)
      VALUES (?, ?, 'hoodie-itadori', 'L', 2, ?)`).run(key, establishmentId, ITADORI_HOLD_END);
    return true;
  })();
}
