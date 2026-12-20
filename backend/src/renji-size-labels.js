// Warehouse-only labels. Never attach these fields to public catalog/items or emails.
export function initRenjiSizeLabels(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS renji_size_label_batches (
      establishment_id INTEGER NOT NULL, batch_key TEXT NOT NULL,
      product_id TEXT NOT NULL, sale_size TEXT NOT NULL, label_size TEXT NOT NULL,
      total INTEGER NOT NULL CHECK(total > 0),
      remaining INTEGER NOT NULL CHECK(remaining >= 0 AND remaining <= total),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY(establishment_id, batch_key)
    );
    CREATE TABLE IF NOT EXISTS renji_size_label_allocations (
      establishment_id INTEGER NOT NULL, batch_key TEXT NOT NULL,
      owner_type TEXT NOT NULL CHECK(owner_type IN ('registration','order')),
      owner_id INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0),
      PRIMARY KEY(establishment_id, batch_key, owner_type, owner_id)
    );
  `);
}

export function applyItadoriSizeTransfer(db, establishmentId) {
  // Explicitly authorized RENJI production account, not other clothing businesses.
  if (Number(establishmentId) !== 6 || !db.prepare(
    "SELECT 1 FROM establishments WHERE id = ? AND name = 'RENJI' AND module_type = 'clothing'"
  ).get(establishmentId)) return false;
  return db.transaction(() => {
    const key = 'itadori-label-l-sale-xl-3-20261219';
    if (db.prepare('SELECT 1 FROM renji_size_label_batches WHERE establishment_id = ? AND batch_key = ?').get(establishmentId, key)) return false;
    const stock = db.prepare("SELECT size, quantity FROM renji_catalog_stock WHERE establishment_id = ? AND product_id = 'hoodie-itadori'").all(establishmentId);
    if (!stock.some(row => row.size === 'XL') || !stock.some(row => row.size === 'L' && row.quantity >= 3)) return false;
    const update = db.prepare("UPDATE renji_catalog_stock SET quantity = quantity + ? WHERE establishment_id = ? AND product_id = 'hoodie-itadori' AND size = ?");
    update.run(-3, establishmentId, 'L');
    update.run(3, establishmentId, 'XL');
    const log = db.prepare(`INSERT INTO renji_catalog_movements (establishment_id, product_id, size, quantity, notes)
      VALUES (?, 'hoodie-itadori', ?, ?, ?)`);
    for (const [size, quantity] of [['L', -3], ['XL', 3]]) {
      log.run(establishmentId, size, quantity, 'Ajuste autorizado: 3 etiquetas L equivalentes a XL. Seguimiento privado por pedido.');
    }
    db.prepare(`INSERT INTO renji_size_label_batches
      (establishment_id, batch_key, product_id, sale_size, label_size, total, remaining)
      VALUES (?, ?, 'hoodie-itadori', 'XL', 'L', 3, 3)`).run(establishmentId, key);
    return true;
  })();
}

// Call inside the same transaction that reserves/restores ordinary stock.
export function reserveSizeLabels(db, establishmentId, ownerType, ownerId, items) {
  for (const item of items) {
    let needed = Number(item.quantity || 0);
    const batches = db.prepare(`SELECT * FROM renji_size_label_batches
      WHERE establishment_id = ? AND product_id = ? AND sale_size = ? AND remaining > 0
      ORDER BY created_at, batch_key`).all(establishmentId, item.product_id || '', item.size);
    for (const batch of batches) {
      const quantity = Math.min(needed, batch.remaining);
      if (quantity <= 0) break;
      db.prepare(`UPDATE renji_size_label_batches SET remaining = remaining - ?
        WHERE establishment_id = ? AND batch_key = ?`).run(quantity, establishmentId, batch.batch_key);
      db.prepare(`INSERT INTO renji_size_label_allocations (establishment_id, batch_key, owner_type, owner_id, quantity)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(establishment_id, batch_key, owner_type, owner_id)
        DO UPDATE SET quantity = quantity + excluded.quantity`).run(establishmentId, batch.batch_key, ownerType, ownerId, quantity);
      needed -= quantity;
    }
  }
}

export function releaseSizeLabels(db, establishmentId, ownerType, ownerId) {
  const rows = db.prepare(`SELECT * FROM renji_size_label_allocations
    WHERE establishment_id = ? AND owner_type = ? AND owner_id = ?`).all(establishmentId, ownerType, ownerId);
  for (const row of rows) db.prepare(`UPDATE renji_size_label_batches SET remaining = remaining + ?
    WHERE establishment_id = ? AND batch_key = ?`).run(row.quantity, establishmentId, row.batch_key);
  db.prepare('DELETE FROM renji_size_label_allocations WHERE establishment_id = ? AND owner_type = ? AND owner_id = ?')
    .run(establishmentId, ownerType, ownerId);
}

export function confirmSizeLabels(db, establishmentId, registrationId, orderId) {
  db.prepare(`UPDATE renji_size_label_allocations SET owner_type = 'order', owner_id = ?
    WHERE establishment_id = ? AND owner_type = 'registration' AND owner_id = ?`)
    .run(orderId, establishmentId, registrationId);
}

export function privateSizeLabelNotices(db, establishmentId) {
  const rows = db.prepare(`SELECT a.owner_type, a.owner_id, a.quantity, b.label_size, b.sale_size, p.name
    FROM renji_size_label_allocations a
    JOIN renji_size_label_batches b ON b.establishment_id = a.establishment_id AND b.batch_key = a.batch_key
    JOIN renji_catalog_products p ON p.establishment_id = b.establishment_id AND p.id = b.product_id
    WHERE a.establishment_id = ?`).all(establishmentId);
  const notices = new Map();
  for (const row of rows) {
    const key = `${row.owner_type}:${row.owner_id}`;
    const message = `${row.name}: preparar ${row.quantity} unidad(es) con etiqueta ${row.label_size}, equivalentes a ${row.sale_size}.`;
    notices.set(key, [notices.get(key), message].filter(Boolean).join(' '));
  }
  return notices;
}

export function assertSizeLabelStock(db, establishmentId, productId, sizes, stock) {
  const batches = db.prepare(`SELECT sale_size, SUM(remaining) AS remaining FROM renji_size_label_batches
    WHERE establishment_id = ? AND product_id = ? GROUP BY sale_size`).all(establishmentId, productId);
  for (const batch of batches) {
    if (batch.remaining > 0 && (!sizes.includes(batch.sale_size) || Number(stock[batch.sale_size] || 0) < batch.remaining)) {
      throw Object.assign(new Error(`Conserva al menos ${batch.remaining} unidades en ${batch.sale_size}: tienen etiqueta interna asignada.`), { status: 409 });
    }
  }
}
