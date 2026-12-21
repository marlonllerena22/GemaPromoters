import { initTicketingTrackingDb } from './ticketing-tracking.js';
import { initTicketDistributionDb } from './ticketing-distribution.js';

function addColumnIfMissing(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  }
  return false;
}

export function initTicketingDb(db) {
  let establishment = db.prepare("SELECT * FROM establishments WHERE name = 'PROTICKETS'").get();
  if (!establishment) {
    const result = db.prepare(
      `INSERT INTO establishments
       (name, display_name, business_type, module_type, code_prefix, theme, logo_url,
        admin_username, admin_password, status, promoter_sales_enabled)
       VALUES (?, ?, 'event', 'ticketing', 'PT', 'protickets', ?, ?, ?, 'active', 0)`
    ).run(
      'PROTICKETS',
      'ProTickets',
      '/protickets/protickets-logo.png',
      'protickets',
      'protickets123'
    );
    establishment = db.prepare('SELECT * FROM establishments WHERE id = ?').get(result.lastInsertRowid);
  } else {
    db.prepare(
      `UPDATE establishments
       SET display_name = COALESCE(NULLIF(display_name, ''), 'ProTickets'),
           business_type = 'event',
           module_type = 'ticketing',
           code_prefix = 'PT',
           theme = 'protickets',
           logo_url = COALESCE(NULLIF(logo_url, ''), '/protickets/protickets-logo.png'),
           admin_username = COALESCE(NULLIF(admin_username, ''), 'protickets'),
           admin_password = COALESCE(NULLIF(admin_password, ''), 'protickets123'),
           promoter_sales_enabled = 0
       WHERE id = ?`
    ).run(establishment.id);
    establishment = db.prepare('SELECT * FROM establishments WHERE id = ?').get(establishment.id);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS ticketing_customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      cedula TEXT,
      phone TEXT,
      password_hash TEXT,
      google_sub TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      UNIQUE(establishment_id, email)
    );

    CREATE TABLE IF NOT EXISTS ticketing_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      description TEXT,
      venue TEXT,
      city TEXT,
      address TEXT,
      event_date TEXT,
      doors_time TEXT,
      hero_image_url TEXT,
      card_image_url TEXT,
      hero_display_mode TEXT NOT NULL DEFAULT 'cover',
      organizer TEXT,
      terms TEXT,
      bendo_payment_url TEXT,
      sales_enabled INTEGER NOT NULL DEFAULT 1,
      payment_enabled INTEGER NOT NULL DEFAULT 1,
      presale_active INTEGER NOT NULL DEFAULT 0 CHECK (presale_active IN (0, 1)),
      is_past INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'sold_out', 'archived')),
      featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      UNIQUE(establishment_id, slug)
    );

    CREATE TABLE IF NOT EXISTS ticketing_ticket_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      price REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
      service_fee REAL NOT NULL DEFAULT 0 CHECK (service_fee >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      sold INTEGER NOT NULL DEFAULT 0 CHECK (sold >= 0),
      max_per_order INTEGER NOT NULL DEFAULT 6 CHECK (max_per_order >= 1),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'sold_out')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (event_id) REFERENCES ticketing_events(id),
      UNIQUE(event_id, name)
    );

    CREATE TABLE IF NOT EXISTS ticketing_banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      event_id INTEGER,
      image_url TEXT NOT NULL,
      mobile_image_url TEXT,
      title TEXT,
      subtitle TEXT,
      cta_label TEXT,
      cta_url TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      show_overlay INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      event_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      order_number TEXT NOT NULL UNIQUE,
      subtotal REAL NOT NULL DEFAULT 0,
      service_fee REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'rejected', 'expired', 'refunded')),
      payment_url TEXT,
      external_reference TEXT,
      expires_at TEXT,
      paid_at TEXT,
      email_sent_at TEXT,
      cancellation_reason TEXT,
      cancellation_scan_message TEXT,
      cancelled_at TEXT,
      cancelled_by TEXT,
      cancellation_email_sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (event_id) REFERENCES ticketing_events(id),
      FOREIGN KEY (customer_id) REFERENCES ticketing_customers(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      ticket_type_id INTEGER NOT NULL,
      ticket_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL DEFAULT 0,
      unit_fee REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (order_id) REFERENCES ticketing_orders(id),
      FOREIGN KEY (ticket_type_id) REFERENCES ticketing_ticket_types(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      event_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      order_item_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'used', 'void')),
      used_at TEXT,
      checked_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (event_id) REFERENCES ticketing_events(id),
      FOREIGN KEY (order_id) REFERENCES ticketing_orders(id),
      FOREIGN KEY (order_item_id) REFERENCES ticketing_order_items(id),
      FOREIGN KEY (customer_id) REFERENCES ticketing_customers(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_validators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      UNIQUE (establishment_id, username)
    );

    CREATE TABLE IF NOT EXISTS ticketing_validation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      ticket_id INTEGER,
      code TEXT NOT NULL,
      result TEXT NOT NULL,
      message TEXT NOT NULL,
      checked_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (ticket_id) REFERENCES ticketing_tickets(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_offline_scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      event_id INTEGER,
      ticket_id INTEGER,
      client_event_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      gate_name TEXT,
      code TEXT NOT NULL,
      scanned_at TEXT,
      client_result TEXT,
      server_result TEXT NOT NULL,
      message TEXT NOT NULL,
      checked_by TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (event_id) REFERENCES ticketing_events(id),
      FOREIGN KEY (ticket_id) REFERENCES ticketing_tickets(id),
      UNIQUE(establishment_id, client_event_id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_payment_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      order_id INTEGER,
      provider TEXT NOT NULL DEFAULT 'payphone',
      provider_reference TEXT,
      event_status TEXT,
      payload TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (order_id) REFERENCES ticketing_orders(id)
    );

    CREATE TABLE IF NOT EXISTS ticketing_password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (establishment_id) REFERENCES establishments(id),
      FOREIGN KEY (customer_id) REFERENCES ticketing_customers(id)
    );

    CREATE INDEX IF NOT EXISTS idx_ticketing_events_public
      ON ticketing_events(establishment_id, status, featured, event_date);
    CREATE INDEX IF NOT EXISTS idx_ticketing_orders_customer
      ON ticketing_orders(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ticketing_orders_status
      ON ticketing_orders(establishment_id, payment_status, created_at);
    CREATE INDEX IF NOT EXISTS idx_ticketing_tickets_code
      ON ticketing_tickets(code, status);
    CREATE INDEX IF NOT EXISTS idx_ticketing_validators_login
      ON ticketing_validators(establishment_id, username, status);
    CREATE INDEX IF NOT EXISTS idx_ticketing_validation_logs_date
      ON ticketing_validation_logs(establishment_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ticketing_offline_scans_device
      ON ticketing_offline_scans(establishment_id, device_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ticketing_offline_scans_event
      ON ticketing_offline_scans(establishment_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ticketing_password_resets_customer
      ON ticketing_password_resets(customer_id, expires_at);
  `);

  addColumnIfMissing(db, 'ticketing_orders', 'payment_url', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'external_reference', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'expires_at', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'email_sent_at', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'payment_method', "TEXT NOT NULL DEFAULT 'payphone'");
  addColumnIfMissing(db, 'ticketing_orders', 'provider_fee_rate', 'REAL');
  addColumnIfMissing(db, 'ticketing_orders', 'transfer_reference', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'transfer_checked_by', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'cancellation_reason', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'cancellation_scan_message', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'cancelled_at', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'cancelled_by', 'TEXT');
  addColumnIfMissing(db, 'ticketing_orders', 'cancellation_email_sent_at', 'TEXT');
  addColumnIfMissing(db, 'ticketing_customers', 'marketing_opt_out', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ticketing_customers', 'marketing_unsubscribe_token', 'TEXT');
  addColumnIfMissing(db, 'ticketing_validators', 'access_scope', "TEXT NOT NULL DEFAULT 'qr'");
  addColumnIfMissing(db, 'ticketing_validators', 'event_scope', 'TEXT');
  addColumnIfMissing(db, 'ticketing_validators', 'magic_token_hash', 'TEXT');
  addColumnIfMissing(db, 'ticketing_validators', 'magic_token_created_at', 'TEXT');
  addColumnIfMissing(db, 'ticketing_offline_scans', 'gate_name', 'TEXT');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ticketing_marketing_unsubscribe
      ON ticketing_customers(marketing_unsubscribe_token) WHERE marketing_unsubscribe_token IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ticketing_validator_magic_token
      ON ticketing_validators(magic_token_hash) WHERE magic_token_hash IS NOT NULL;
    CREATE TABLE IF NOT EXISTS ticketing_promotion_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      establishment_id INTEGER NOT NULL,
      request_key TEXT NOT NULL,
      event_id INTEGER,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      link_url TEXT NOT NULL,
      file_name TEXT,
      file_mime TEXT,
      file_data TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      completed_at TEXT,
      UNIQUE(establishment_id, request_key)
    );
    CREATE TABLE IF NOT EXISTS ticketing_promotion_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      reason TEXT,
      sent_at TEXT,
      UNIQUE(campaign_id, customer_id),
      FOREIGN KEY (campaign_id) REFERENCES ticketing_promotion_campaigns(id)
    );
    CREATE INDEX IF NOT EXISTS idx_ticketing_promotion_deliveries_campaign
      ON ticketing_promotion_deliveries(campaign_id, status);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ticketing_payment_settings (
      establishment_id INTEGER PRIMARY KEY,
      transfer_enabled INTEGER NOT NULL DEFAULT 1,
      beneficiary TEXT NOT NULL DEFAULT 'Henry Freire',
      bank_name TEXT NOT NULL DEFAULT 'Banco Pichincha',
      identification TEXT NOT NULL DEFAULT '1804888988',
      account_number TEXT NOT NULL DEFAULT '',
      account_type TEXT NOT NULL DEFAULT '',
      deuna_qr_url TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '593979243134',
      transfer_minutes INTEGER NOT NULL DEFAULT 30,
      payphone_fee_percent REAL NOT NULL DEFAULT 5.75,
      FOREIGN KEY (establishment_id) REFERENCES establishments(id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ticketing_transfer_reference
      ON ticketing_orders(establishment_id, transfer_reference)
      WHERE transfer_reference IS NOT NULL AND transfer_reference != '';
  `);
  db.prepare('INSERT OR IGNORE INTO ticketing_payment_settings (establishment_id) VALUES (?)').run(establishment.id);
  addColumnIfMissing(db, 'ticketing_events', 'hero_display_mode', "TEXT NOT NULL DEFAULT 'cover'");
  const addedTransferQr = addColumnIfMissing(db, 'ticketing_events', 'transfer_qr_url', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'ticketing_events', 'sales_enabled', 'INTEGER NOT NULL DEFAULT 1');
  const addedPaymentEnabled = addColumnIfMissing(db, 'ticketing_events', 'payment_enabled', 'INTEGER NOT NULL DEFAULT 1');
  const addedPresaleActive = addColumnIfMissing(db, 'ticketing_events', 'presale_active', 'INTEGER NOT NULL DEFAULT 0');
  const addedPastState = addColumnIfMissing(db, 'ticketing_events', 'is_past', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ticketing_banners', 'event_id', 'INTEGER');
  addColumnIfMissing(db, 'ticketing_banners', 'mobile_image_url', 'TEXT');
  addColumnIfMissing(db, 'ticketing_banners', 'show_overlay', 'INTEGER NOT NULL DEFAULT 1');

  let event = db.prepare(
    `SELECT * FROM ticketing_events
     WHERE establishment_id = ? AND slug = 'kris-r-el-trap-de-kolombia'`
  ).get(establishment.id);
  if (!event) {
    const result = db.prepare(
      `INSERT INTO ticketing_events
       (establishment_id, slug, title, subtitle, description, venue, city, address,
        event_date, hero_image_url, card_image_url, organizer, terms, status, featured,
        sales_enabled, payment_enabled, is_past)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 0, 0, 0, 1)`
    ).run(
      establishment.id,
      'kris-r-el-trap-de-kolombia',
      'KRIS R EL TRAP DE KOLOMBIA',
      'Una noche para vivir el trap en grande',
      'El primer evento de ProTickets. La fecha, el lugar, las imágenes y toda la información pueden editarse desde el administrador.',
      'Lugar por confirmar',
      'Ambato',
      'Ambato, Ecuador',
      '2026-08-01T19:00',
      '/protickets/kris-r-evento-pasado.png',
      '/protickets/kris-r-evento-pasado.png',
      'GEMASHOW',
      'La entrada es personal. Presenta tu código QR y documento de identidad al ingresar.'
    );
    event = db.prepare('SELECT * FROM ticketing_events WHERE id = ?').get(result.lastInsertRowid);
  }

  if (addedPastState) {
    db.prepare(
      `UPDATE ticketing_events
       SET is_past = 1, featured = 0, sales_enabled = 0, payment_enabled = 0,
           updated_at = datetime('now', 'localtime')
       WHERE establishment_id = ? AND slug = 'kris-r-el-trap-de-kolombia'`
    ).run(establishment.id);
  }
  db.prepare(
    `UPDATE ticketing_events
     SET event_date = COALESCE(event_date, '2026-08-01T19:00'),
         venue = CASE WHEN venue IS NULL OR venue = '' OR venue = 'Lugar por confirmar' THEN 'Casa de Campo' ELSE venue END,
         address = CASE WHEN address IS NULL OR address = '' OR address = 'Ambato, Ecuador' THEN 'Casa de Campo, Ambato, Ecuador' ELSE address END,
         hero_image_url = CASE WHEN hero_image_url IS NULL OR hero_image_url = '' OR hero_image_url = '/protickets/kris-r-hero.png' THEN '/protickets/kris-r-evento-pasado.png' ELSE hero_image_url END,
         card_image_url = CASE WHEN card_image_url IS NULL OR card_image_url = '' OR card_image_url = '/protickets/kris-r-hero.png' THEN '/protickets/kris-r-evento-pasado.png' ELSE card_image_url END,
         updated_at = datetime('now', 'localtime')
     WHERE establishment_id = ? AND slug = 'kris-r-el-trap-de-kolombia'`
  ).run(establishment.id);

  const insertType = db.prepare(
    `INSERT OR IGNORE INTO ticketing_ticket_types
     (event_id, name, description, price, service_fee, stock, max_per_order, status, sort_order)
     VALUES (?, ?, ?, ?, 0, 0, 6, 'active', ?)`
  );
  insertType.run(event.id, 'FAN', 'Acceso localidad Fan', 20, 1);
  insertType.run(event.id, 'VIP', 'Acceso localidad VIP', 30, 2);
  insertType.run(event.id, 'BOX', 'Acceso localidad Box', 40, 3);

  let magoEvent = db.prepare(
    `SELECT * FROM ticketing_events
     WHERE establishment_id = ? AND slug = 'las-leyendas-de-mago-de-oz-imbabura'`
  ).get(establishment.id);
  if (!magoEvent) {
    const result = db.prepare(
      `INSERT INTO ticketing_events
       (establishment_id, slug, title, subtitle, description, venue, city, address,
        event_date, doors_time, hero_image_url, card_image_url, hero_display_mode,
        organizer, terms, status, featured, sales_enabled, payment_enabled, is_past)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'contain', ?, ?, 'published', 1, 1, 0, 0)`
    ).run(
      establishment.id,
      'las-leyendas-de-mago-de-oz-imbabura',
      'LAS LEYENDAS DE MAGO DE OZ - KABRONES!!!',
      'Por primera vez en Imbabura, Ecuador',
      'Una noche histórica llega por primera vez a Imbabura. Las leyendas de Mago de Oz, Kabrones!!!, presentan un espectáculo de dos horas en el Coliseo Atuntaqui con José Andrëa, Frank, Salva y Carlitos. Vive en directo los himnos que marcaron generaciones en una experiencia cargada de rock, energía y nostalgia.',
      'Coliseo Atuntaqui',
      'Atuntaqui, Imbabura',
      'Coliseo Atuntaqui, Imbabura, Ecuador',
      '2026-10-08T20:00',
      '20:00',
      '/protickets/mago-de-oz-imbabura/portada-evento.png',
      '/protickets/mago-de-oz-imbabura/portada-principal.png',
      'ProTickets',
      'Preventa sujeta a disponibilidad. PROMO GOLDEN es válida para el ingreso de 2 personas juntas. La entrada digital será personal y deberá presentarse junto con un documento de identidad. Las compras permanecerán deshabilitadas hasta el anuncio oficial de apertura de ventas.'
    );
    magoEvent = db.prepare('SELECT * FROM ticketing_events WHERE id = ?').get(result.lastInsertRowid);
  }

  if (addedPaymentEnabled) {
    db.prepare(
      `UPDATE ticketing_events
       SET sales_enabled = 1, payment_enabled = 0, is_past = 0,
           updated_at = datetime('now', 'localtime')
       WHERE establishment_id = ? AND slug = 'las-leyendas-de-mago-de-oz-imbabura'`
    ).run(establishment.id);
  }

  const insertMagoType = db.prepare(
    `INSERT OR IGNORE INTO ticketing_ticket_types
     (event_id, name, description, price, service_fee, stock, max_per_order, status, sort_order)
     VALUES (?, ?, ?, ?, 0, 0, 6, 'active', ?)`
  );
  insertMagoType.run(magoEvent.id, 'GENERAL', 'Preventa General', 15, 1);
  insertMagoType.run(magoEvent.id, 'PREFERENCIA', 'Preventa Preferencia', 25, 2);
  insertMagoType.run(magoEvent.id, 'GOLDEN', 'Preventa Golden', 40, 3);
  insertMagoType.run(magoEvent.id, 'PROMO GOLDEN', 'Preventa válida para 2 personas', 70, 4);

  let macasEvent = db.prepare(
    `SELECT * FROM ticketing_events
     WHERE establishment_id = ? AND slug = 'jose-andrea-macas-2026'`
  ).get(establishment.id);
  if (!macasEvent) {
    const result = db.prepare(
      `INSERT INTO ticketing_events
       (establishment_id, slug, title, subtitle, description, venue, city, address,
        event_date, doors_time, hero_image_url, card_image_url, hero_display_mode,
        organizer, terms, status, featured, sales_enabled, payment_enabled, presale_active, is_past)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'contain', ?, ?, 'published', 1, 1, 1, 1, 0)`
    ).run(
      establishment.id,
      'jose-andrea-macas-2026',
      'JOSÉ ANDRËA EN MACAS',
      'La voz legendaria de Mägo de Oz, por primera vez en Macas',
      'José Andrëa llega desde España junto a Fabiola Jaramillo y bandas invitadas para una tarde histórica de rock en Macas.',
      'Coliseo Luis Rivadeneira Polo',
      'Macas, Morona Santiago',
      'Coliseo Luis Rivadeneira Polo, Macas, Morona Santiago, Ecuador',
      '2026-11-22T16:00',
      '16:00',
      '/protickets/jose-andrea-macas/afiche-oficial.jpg',
      '/protickets/jose-andrea-macas/afiche-oficial.jpg',
      'Gema Show',
      'Preventa limitada y sujeta a disponibilidad. La entrada digital es personal y deberá presentarse con su código QR y un documento de identidad al momento del ingreso.'
    );
    macasEvent = db.prepare('SELECT * FROM ticketing_events WHERE id = ?').get(result.lastInsertRowid);
  }

  const insertMacasType = db.prepare(
    `INSERT OR IGNORE INTO ticketing_ticket_types
     (event_id, name, description, price, service_fee, stock, max_per_order, status, sort_order)
     VALUES (?, ?, ?, ?, 0, 100, 6, 'active', ?)`
  );
  insertMacasType.run(macasEvent.id, 'GENERAL', 'Preventa General · Precio normal $25', 15, 1);
  insertMacasType.run(macasEvent.id, 'GOLDEN', 'Preventa Golden · Precio normal $30', 20, 2);

  if (addedPresaleActive) {
    db.prepare(
      `UPDATE ticketing_events
       SET presale_active = 1, updated_at = datetime('now', 'localtime')
       WHERE establishment_id = ? AND slug IN ('jose-andrea-loja-2026', 'jose-andrea-macas-2026')`
    ).run(establishment.id);
  }

  db.prepare(
    `INSERT INTO ticketing_banners
     (establishment_id, event_id, image_url, mobile_image_url, title, subtitle,
      cta_label, cta_url, status, show_overlay, sort_order)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 0
     WHERE NOT EXISTS (
       SELECT 1 FROM ticketing_banners WHERE establishment_id = ? AND event_id = ?
     )`
  ).run(
    establishment.id,
    magoEvent.id,
    '/protickets/mago-de-oz-imbabura/banner-pc.png',
    '/protickets/mago-de-oz-imbabura/banner-celular.png',
    'LAS LEYENDAS DE MAGO DE OZ - KABRONES!!!',
    '8 de octubre · Coliseo Atuntaqui',
    'Ver evento',
    '/tickets/evento/las-leyendas-de-mago-de-oz-imbabura',
    establishment.id,
    magoEvent.id
  );

  db.prepare(
    `INSERT INTO ticketing_banners
     (establishment_id, event_id, image_url, mobile_image_url, title, subtitle,
      cta_label, cta_url, status, show_overlay, sort_order)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 2
     WHERE NOT EXISTS (
       SELECT 1 FROM ticketing_banners WHERE establishment_id = ? AND event_id = ?
     )`
  ).run(
    establishment.id,
    macasEvent.id,
    '/protickets/jose-andrea-macas/afiche-oficial.jpg',
    '/protickets/jose-andrea-macas/afiche-oficial.jpg',
    'JOSÉ ANDRËA EN MACAS',
    '22 de noviembre · Coliseo Luis Rivadeneira Polo',
    'Comprar entradas',
    '/tickets/evento/jose-andrea-macas-2026',
    establishment.id,
    macasEvent.id
  );

  db.prepare(
    `INSERT INTO ticketing_banners
     (establishment_id, image_url, title, subtitle, cta_label, cta_url, status, sort_order)
     SELECT ?, ?, ?, ?, ?, ?, 'active', 1
     WHERE NOT EXISTS (SELECT 1 FROM ticketing_banners WHERE establishment_id = ?)`
  ).run(
    establishment.id,
    '/protickets/kris-r-hero.png',
    'KRIS R EL TRAP DE KOLOMBIA',
    'Muy pronto en Ambato',
    'Ver evento',
    '/tickets/evento/kris-r-el-trap-de-kolombia',
    establishment.id
  );

  if (addedTransferQr) {
    db.prepare('UPDATE ticketing_events SET transfer_qr_url = ? WHERE establishment_id = ? AND slug = ?')
      .run('/protickets/deuna-mago.png', establishment.id, 'las-leyendas-de-mago-de-oz-imbabura');
  }
  initTicketingTrackingDb(db);
  initTicketDistributionDb(db);
  return establishment;
}
