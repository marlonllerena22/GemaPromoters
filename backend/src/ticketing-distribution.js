import { requireAuth } from './auth.js';
import { initDistributionSupplyDb, registerDistributionSupplyRoutes } from './ticketing-distribution-supply.js';
import { physicalRanges } from './ticketing-physical-ranges.js';

const outletKey = (name, city) => `${name}|${city}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
// Locations supplied by the organizer and confirmed in each published event description.
const announcedOutlets = [
  ['rata-blanca-ambato-2027','Hotel Emperador','Ambato',''],
  ['rata-blanca-ambato-2027','Choco Cafetería','Ambato',''],
  ['rata-blanca-ambato-2027','Crepería Sr Mostacho','Latacunga',''],
  ['rata-blanca-ambato-2027','Heladería Geltokia','Riobamba',''],
  ['jose-andrea-guayaquil','CHOEZ ROCKER','Guayaquil','Calle Sucre 220 y Pedro Carbo'],
  ['jose-andrea-guayaquil','HOTEL AIRPORT','Guayaquil','Av. de las Américas y Calle 14'],
  ['vallenato-con-amor-cuenca-2027','TICKETMAS','Cuenca','Mariscal Sucre y Hermano Miguel']
];

export function initTicketDistributionDb(db) {
  initDistributionSupplyDb(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ticketing_outlets (
      id INTEGER PRIMARY KEY, establishment_id INTEGER NOT NULL REFERENCES establishments(id),
      name TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', name_key TEXT NOT NULL,
      created_by TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(establishment_id, name_key)
    );
    CREATE TABLE IF NOT EXISTS ticketing_deliveries (
      id INTEGER PRIMARY KEY, establishment_id INTEGER NOT NULL REFERENCES establishments(id),
      outlet_id INTEGER NOT NULL REFERENCES ticketing_outlets(id),
      event_id INTEGER NOT NULL REFERENCES ticketing_events(id),
      ticket_type_id INTEGER NOT NULL REFERENCES ticketing_ticket_types(id),
      event_title TEXT NOT NULL, ticket_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0), unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0),
      delivered_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, request_key TEXT NOT NULL,
      voided_at TEXT, voided_by TEXT, void_reason TEXT,
      UNIQUE(establishment_id, request_key)
    );
    CREATE TABLE IF NOT EXISTS ticketing_delivery_movements (
      id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES ticketing_deliveries(id),
      kind TEXT NOT NULL CHECK(kind IN ('sale','return')),
      quantity INTEGER NOT NULL CHECK(quantity > 0), note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, request_key TEXT NOT NULL UNIQUE,
      voided_at TEXT, voided_by TEXT, void_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_delivery_event ON ticketing_deliveries(establishment_id,event_id,outlet_id);
    CREATE INDEX IF NOT EXISTS idx_ticket_delivery_movements ON ticketing_delivery_movements(delivery_id);
    CREATE TABLE IF NOT EXISTS ticketing_event_outlets (
      event_id INTEGER NOT NULL REFERENCES ticketing_events(id),
      outlet_id INTEGER NOT NULL REFERENCES ticketing_outlets(id),
      PRIMARY KEY(event_id,outlet_id)
    );
  `);
  if (!db.pragma('table_info(ticketing_outlets)').some(c=>c.name==='address')) {
    db.exec("ALTER TABLE ticketing_outlets ADD COLUMN address TEXT NOT NULL DEFAULT ''");
  }
  if(!db.pragma('table_info(ticketing_deliveries)').some(c=>c.name==='serial_ranges'))db.exec("ALTER TABLE ticketing_deliveries ADD COLUMN serial_ranges TEXT NOT NULL DEFAULT '[]'");
  db.transaction(()=>{
    db.exec(`INSERT OR IGNORE INTO ticketing_event_outlets(event_id,outlet_id) SELECT DISTINCT event_id,outlet_id FROM ticketing_deliveries`);
    for (const [slug,name,city,address] of announcedOutlets) {
      const events = db.prepare('SELECT id,establishment_id FROM ticketing_events WHERE slug=?').all(slug);
      for (const event of events) {
        const key = outletKey(name,city);
        db.prepare(`INSERT INTO ticketing_outlets(establishment_id,name,city,address,name_key,created_by,created_at)
          VALUES(?,?,?,?,?,'Configuración de evento',?) ON CONFLICT(establishment_id,name_key) DO NOTHING`)
          .run(event.establishment_id,name,city,address,key,new Date().toISOString());
        const point=db.prepare('SELECT id FROM ticketing_outlets WHERE establishment_id=? AND name_key=?').get(event.establishment_id,key);
        if(address)db.prepare("UPDATE ticketing_outlets SET address=? WHERE id=? AND address=''").run(address,point.id);
        db.prepare('INSERT OR IGNORE INTO ticketing_event_outlets(event_id,outlet_id) VALUES(?,?)').run(event.id,point.id);
      }
    }
  })();
}

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const identity = req => clean(req.ticketDistributor?.name || req.user.username || 'Administrador', 120);
const keyValid = value => /^[a-zA-Z0-9_-]{16,100}$/.test(value || '');
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const positiveInt = v => Number.isSafeInteger(Number(v)) && Number(v) > 0 && Number(v) <= 100000;
const dateValid = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
// Keep today's events available through the end of their Ecuador calendar day.
// Physical delivery quantities remain independent of online stock.
const currentEventSql = `e.status='published' AND e.sales_enabled=1 AND e.is_past=0
  AND date(e.event_date,'-5 hours') >= date('now','-5 hours')`;

export function registerTicketDistributionRoutes(app, db, { requireTicketAdmin }) {
  function access(req, res, next) {
    res.set('Cache-Control', 'no-store');
    requireAuth(req, res, () => {
      if (['admin', 'supreme'].includes(req.user.role)) return requireTicketAdmin(req, res, next);
      if (req.user.role !== 'ticket_distribution') return res.status(403).json({ message: 'Acceso exclusivo a puntos de venta' });
      const person = db.prepare(`SELECT v.id,v.name,v.username,v.establishment_id FROM ticketing_validators v
        JOIN establishments e ON e.id=v.establishment_id WHERE v.id=? AND v.establishment_id=?
        AND v.access_scope='distribution' AND v.status='active' AND e.status='active' AND e.module_type='ticketing'`)
        .get(req.user.validatorId, req.user.establishmentId);
      if (!person) return res.status(401).json({ message: 'Este acceso ya no está disponible' });
      req.ticketDistributor = person;
      req.ticketEstablishment = { id: person.establishment_id };
      next();
    });
  }
  const wrap = fn => (req, res, next) => { try { fn(req, res); } catch (e) { if (e.status) res.status(e.status).json({ message: e.message }); else next(e); } };
  registerDistributionSupplyRoutes(app,db,{access,wrap,currentEventSql,identity,fail,positiveInt,dateValid,keyValid,clean});
  function getDelivery(id, establishmentId) {
    const row = db.prepare(`SELECT d.*,p.name AS outlet_name,p.city AS outlet_city,
      COALESCE(SUM(CASE WHEN m.kind='sale' AND m.voided_at IS NULL THEN m.quantity ELSE 0 END),0) AS sold,
      COALESCE(SUM(CASE WHEN m.kind='return' AND m.voided_at IS NULL THEN m.quantity ELSE 0 END),0) AS returned
      FROM ticketing_deliveries d JOIN ticketing_outlets p ON p.id=d.outlet_id
      LEFT JOIN ticketing_delivery_movements m ON m.delivery_id=d.id
      WHERE d.id=? AND d.establishment_id=? GROUP BY d.id`).get(id, establishmentId);
    if (!row) fail(404, 'Entrega no encontrada');
    row.remaining = row.voided_at ? 0 : row.quantity - row.sold - row.returned;
    return row;
  }

  app.get('/api/ticketing/distribution/catalog', access, (req, res) => {
    const id = req.ticketEstablishment.id;
    const events = db.prepare(`SELECT e.id,e.title,e.city,e.event_date,e.is_past,e.status,
      COALESCE(NULLIF(e.card_image_url,''),e.hero_image_url,'') AS image_url FROM ticketing_events e
      WHERE e.establishment_id=? AND ${currentEventSql} ORDER BY datetime(e.event_date),e.id`).all(id);
    const types = db.prepare(`SELECT t.id,t.event_id,t.name,t.price,t.status,COALESCE(c.color,'#64748b') AS color FROM ticketing_ticket_types t
      LEFT JOIN ticketing_physical_colors c ON c.ticket_type_id=t.id
      JOIN ticketing_events e ON e.id=t.event_id WHERE e.establishment_id=? AND ${currentEventSql} ORDER BY t.sort_order,t.id`).all(id);
    const linked = db.prepare(`SELECT p.id,p.name,p.city,p.address,e.id AS event_id FROM ticketing_outlets p
      JOIN ticketing_event_outlets l ON l.outlet_id=p.id JOIN ticketing_events e ON e.id=l.event_id
      WHERE p.establishment_id=? AND e.establishment_id=p.establishment_id AND ${currentEventSql} ORDER BY p.name`).all(id);
    const outlets = [...new Set(linked.map(p=>p.id))].map(id=>{
      const {event_id,...point}=linked.find(p=>p.id===id);
      return {...point,event_ids:linked.filter(p=>p.id===id).map(p=>p.event_id)};
    });
    res.json({ events: events.map(e => ({ ...e, ticket_types: types.filter(t => t.event_id === e.id) })), outlets });
  });

  app.get('/api/ticketing/distribution/overview', access, wrap((req, res) => {
    const id = req.ticketEstablishment.id;
    const eventId = Number(req.query.event_id || 0);
    const outletId = Number(req.query.outlet_id || 0);
    if (![eventId, outletId].every(n => Number.isSafeInteger(n) && n >= 0)) fail(400, 'Filtro no válido');
    const rows = db.prepare(`SELECT d.id FROM ticketing_deliveries d JOIN ticketing_events e ON e.id=d.event_id
      WHERE d.establishment_id=? AND ${currentEventSql}
      AND (?=0 OR d.event_id=?) AND (?=0 OR d.outlet_id=?) ORDER BY d.delivered_on DESC,d.id DESC`)
      .all(id, eventId, eventId, outletId, outletId);
    const deliveries = rows.map(r => getDelivery(r.id, id));
    const totals = deliveries.filter(d => !d.voided_at).reduce((a, d) => ({
      delivered: a.delivered + d.quantity, sold: a.sold + d.sold, returned: a.returned + d.returned,
      remaining: a.remaining + d.remaining, sales_cents: a.sales_cents + d.sold * d.unit_price_cents,
      entrusted_cents: a.entrusted_cents + d.remaining * d.unit_price_cents
    }), { delivered: 0, sold: 0, returned: 0, remaining: 0, sales_cents: 0, entrusted_cents: 0 });
    // Aggregate paid online sales without loading payment payloads or customer details.
    const online = db.prepare(`SELECT COUNT(*) AS orders,COALESCE(SUM(ROUND(subtotal*100)),0) AS sales_cents,
      COALESCE(SUM(ROUND(total*100)),0) AS collected_cents FROM ticketing_orders o JOIN ticketing_events e ON e.id=o.event_id
      WHERE o.establishment_id=? AND o.payment_status='paid' AND ${currentEventSql} AND (?=0 OR o.event_id=?)`).get(id,eventId,eventId);
    online.tickets = db.prepare(`SELECT COUNT(*) AS n FROM ticketing_tickets t JOIN ticketing_orders o ON o.id=t.order_id
      JOIN ticketing_events e ON e.id=o.event_id
      WHERE o.establishment_id=? AND o.payment_status='paid' AND t.status IN ('valid','used') AND ${currentEventSql}
      AND (?=0 OR o.event_id=?)`).get(id,eventId,eventId).n;
    const onlineLocalities = db.prepare(`SELECT e.title AS event_title,i.ticket_name, SUM(i.quantity) AS quantity,
      SUM(ROUND(i.unit_price*100)*i.quantity) AS sales_cents FROM ticketing_order_items i
      JOIN ticketing_orders o ON o.id=i.order_id JOIN ticketing_events e ON e.id=o.event_id
      WHERE o.establishment_id=? AND o.payment_status='paid' AND ${currentEventSql} AND (?=0 OR o.event_id=?)
      GROUP BY o.event_id,i.ticket_type_id,i.ticket_name ORDER BY e.title,i.ticket_name`).all(id,eventId,eventId);
    res.json({ deliveries, totals, online, online_localities: onlineLocalities, generated_at: new Date().toISOString() });
  }));

  app.post('/api/ticketing/distribution/deliveries', access, wrap((req, res) => {
    const b = req.body || {}, id = req.ticketEstablishment.id;
    if (!keyValid(b.request_key)) fail(400, 'Identificador de registro no válido');
    const result = db.transaction(() => {
      const existing = db.prepare('SELECT id FROM ticketing_deliveries WHERE establishment_id=? AND request_key=?').get(id,b.request_key);
      if (existing) return { replay: true, delivery: getDelivery(existing.id,id) };
      if (!positiveInt(b.quantity)) fail(400, 'Ingresa una cantidad entera entre 1 y 100000');
      const serialRanges=physicalRanges(b.serial_ranges,Number(b.quantity),fail);
      if (typeof b.unit_price !== 'string' && typeof b.unit_price !== 'number') fail(400, 'Ingresa el valor por entrada');
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(String(b.unit_price))) fail(400, 'El valor debe ser positivo y tener hasta dos decimales');
      const price = Math.round(Number(b.unit_price)*100);
      const date = clean(b.delivered_on,10);
      if (!dateValid(date)) fail(400, 'Fecha de entrega no válida');
      const type = db.prepare(`SELECT t.id,t.name,t.event_id,e.title FROM ticketing_ticket_types t JOIN ticketing_events e ON e.id=t.event_id
        WHERE t.id=? AND e.id=? AND e.establishment_id=? AND ${currentEventSql}`).get(Number(b.ticket_type_id),Number(b.event_id),id);
      if (!type) fail(400, 'Elige una localidad de un evento actual disponible');
      let outlet;
      const now = new Date().toISOString(), actor = identity(req);
      if (Number(b.outlet_id)) outlet = db.prepare(`SELECT p.id FROM ticketing_outlets p JOIN ticketing_event_outlets l ON l.outlet_id=p.id
        WHERE p.id=? AND p.establishment_id=? AND l.event_id=?`).get(Number(b.outlet_id),id,type.event_id);
      else {
        const name = clean(b.outlet_name,100), city = clean(b.outlet_city,80);
        if (!name) fail(400, 'Escribe el nombre del punto de venta');
        const nameKey = outletKey(name,city);
        db.prepare(`INSERT INTO ticketing_outlets (establishment_id,name,city,name_key,created_by,created_at,address)
          VALUES (?,?,?,?,?,?,?) ON CONFLICT(establishment_id,name_key) DO NOTHING`).run(id,name,city,nameKey,actor,now,clean(b.outlet_address,200));
        outlet = db.prepare('SELECT id FROM ticketing_outlets WHERE establishment_id=? AND name_key=?').get(id,nameKey);
        db.prepare('INSERT OR IGNORE INTO ticketing_event_outlets(event_id,outlet_id) VALUES(?,?)').run(type.event_id,outlet.id);
      }
      if (!outlet) fail(400, 'Punto de venta no válido');
      const insert = db.prepare(`INSERT INTO ticketing_deliveries (establishment_id,outlet_id,event_id,ticket_type_id,event_title,ticket_name,
        quantity,unit_price_cents,delivered_on,note,created_by,created_at,request_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id,outlet.id,type.event_id,type.id,type.title,type.name,Number(b.quantity),price,date,clean(b.note,500),actor,now,b.request_key);
      db.prepare('UPDATE ticketing_deliveries SET serial_ranges=? WHERE id=?').run(serialRanges,insert.lastInsertRowid);
      return { replay: false, delivery: getDelivery(insert.lastInsertRowid,id) };
    })();
    res.status(result.replay ? 200 : 201).json(result.delivery);
  }));

  app.get('/api/ticketing/distribution/deliveries/:id', access, wrap((req,res) => {
    const delivery = getDelivery(req.params.id,req.ticketEstablishment.id);
    res.json({ ...delivery, movements: db.prepare('SELECT * FROM ticketing_delivery_movements WHERE delivery_id=? ORDER BY id DESC').all(delivery.id) });
  }));

  app.post('/api/ticketing/distribution/deliveries/:id/movements', access, wrap((req,res) => {
    const b = req.body || {}, id = req.ticketEstablishment.id;
    if (!keyValid(b.request_key)) fail(400,'Identificador no válido');
    db.transaction(() => {
      const d = getDelivery(req.params.id,id);
      const previous = db.prepare('SELECT delivery_id FROM ticketing_delivery_movements WHERE request_key=?').get(b.request_key);
      if (previous) { if (previous.delivery_id !== d.id) fail(409,'Identificador ya utilizado'); return; }
      if (d.voided_at) fail(409,'Esta entrega está anulada');
      if (!['sale','return'].includes(b.kind) || !positiveInt(b.quantity)) fail(400,'Movimiento no válido');
      if (Number(b.quantity) > d.remaining) fail(409,`Solo quedan ${d.remaining} entradas en este punto de venta`);
      db.prepare(`INSERT INTO ticketing_delivery_movements (delivery_id,kind,quantity,note,created_by,created_at,request_key)
        VALUES (?,?,?,?,?,?,?)`).run(d.id,b.kind,Number(b.quantity),clean(b.note,500),identity(req),new Date().toISOString(),b.request_key);
    })();
    res.json(getDelivery(req.params.id,id));
  }));

  app.post('/api/ticketing/distribution/deliveries/:id/void', access, wrap((req,res) => {
    const reason = clean(req.body?.reason,500);
    if (reason.length < 3) fail(400,'Indica el motivo de la corrección');
    db.transaction(() => {
      const d = getDelivery(req.params.id,req.ticketEstablishment.id);
      if (d.voided_at) return;
      if (d.sold || d.returned) fail(409,'Anula primero los movimientos de esta entrega');
      db.prepare('UPDATE ticketing_deliveries SET voided_at=?,voided_by=?,void_reason=? WHERE id=?')
        .run(new Date().toISOString(),identity(req),reason,d.id);
    })();
    res.json({ ok:true });
  }));

  app.post('/api/ticketing/distribution/movements/:id/void', access, wrap((req,res) => {
    const reason = clean(req.body?.reason,500);
    if (reason.length < 3) fail(400,'Indica el motivo de la corrección');
    db.transaction(() => {
      const m = db.prepare(`SELECT m.* FROM ticketing_delivery_movements m JOIN ticketing_deliveries d ON d.id=m.delivery_id
        WHERE m.id=? AND d.establishment_id=?`).get(req.params.id,req.ticketEstablishment.id);
      if (!m) fail(404,'Movimiento no encontrado');
      if (!m.voided_at) db.prepare('UPDATE ticketing_delivery_movements SET voided_at=?,voided_by=?,void_reason=? WHERE id=?')
        .run(new Date().toISOString(),identity(req),reason,m.id);
    })();
    res.json({ ok:true });
  }));
}
