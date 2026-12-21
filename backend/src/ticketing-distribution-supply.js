import { physicalRanges } from './ticketing-physical-ranges.js';
// Physical ticket planning is deliberately independent of online ticket stock.
export function initDistributionSupplyDb(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ticketing_physical_colors (
      ticket_type_id INTEGER PRIMARY KEY REFERENCES ticketing_ticket_types(id), color TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ticketing_physical_plans (
      ticket_type_id INTEGER PRIMARY KEY REFERENCES ticketing_ticket_types(id),
      quantity INTEGER NOT NULL CHECK(quantity>=0), version INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ticketing_supply_batches (
      id INTEGER PRIMARY KEY, ticket_type_id INTEGER NOT NULL REFERENCES ticketing_ticket_types(id),
      quantity INTEGER NOT NULL CHECK(quantity>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=quantity),
      requested_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, request_key TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1, voided_at TEXT, void_reason TEXT, serial_ranges TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_supply_type ON ticketing_supply_batches(ticket_type_id);
    CREATE TABLE IF NOT EXISTS ticketing_supply_audit (
      id INTEGER PRIMARY KEY, ticket_type_id INTEGER NOT NULL REFERENCES ticketing_ticket_types(id),
      batch_id INTEGER REFERENCES ticketing_supply_batches(id), action TEXT NOT NULL,
      before_json TEXT NOT NULL, after_json TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  if(!db.pragma('table_info(ticketing_supply_batches)').some(c=>c.name==='serial_ranges'))db.exec("ALTER TABLE ticketing_supply_batches ADD COLUMN serial_ranges TEXT NOT NULL DEFAULT '[]'");
}

export function registerDistributionSupplyRoutes(app,db,{access,wrap,currentEventSql,identity,fail,positiveInt,dateValid,keyValid,clean}) {
  function getType(typeId,establishmentId) {
    const type=db.prepare(`SELECT t.id,t.name,t.event_id,e.title AS event_title FROM ticketing_ticket_types t
      JOIN ticketing_events e ON e.id=t.event_id WHERE t.id=? AND e.establishment_id=? AND ${currentEventSql}`).get(Number(typeId),establishmentId);
    if(!type)fail(404,'Localidad de evento actual no encontrada');
    return type;
  }
  function counts(typeId) {
    const supply=db.prepare('SELECT COALESCE(SUM(quantity),0) requested,COALESCE(SUM(received),0) received FROM ticketing_supply_batches WHERE ticket_type_id=? AND voided_at IS NULL').get(typeId);
    const deliveries=db.prepare('SELECT COALESCE(SUM(quantity),0) delivered FROM ticketing_deliveries WHERE ticket_type_id=? AND voided_at IS NULL').get(typeId);
    const returns=db.prepare(`SELECT COALESCE(SUM(m.quantity),0) returned FROM ticketing_delivery_movements m JOIN ticketing_deliveries d ON d.id=m.delivery_id
      WHERE d.ticket_type_id=? AND d.voided_at IS NULL AND m.voided_at IS NULL AND m.kind='return'`).get(typeId);
    return {...supply,...deliveries,...returns};
  }
  function audit(typeId,batchId,action,before,after,reason,req) {
    db.prepare(`INSERT INTO ticketing_supply_audit(ticket_type_id,batch_id,action,before_json,after_json,reason,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(typeId,batchId,action,JSON.stringify(before),JSON.stringify(after),clean(reason,500),identity(req),new Date().toISOString());
  }
  app.get('/api/ticketing/distribution/supply',access,wrap((req,res)=>{
    const eventId=Number(req.query.event_id||0);
    if(!Number.isSafeInteger(eventId)||eventId<0)fail(400,'Evento no válido');
    const types=db.prepare(`SELECT t.id,t.name,t.event_id,e.title AS event_title,p.quantity AS planned,COALESCE(p.version,0) AS version,COALESCE(c.color,'#64748b') AS color
      FROM ticketing_ticket_types t JOIN ticketing_events e ON e.id=t.event_id LEFT JOIN ticketing_physical_plans p ON p.ticket_type_id=t.id
      LEFT JOIN ticketing_physical_colors c ON c.ticket_type_id=t.id
      WHERE e.establishment_id=? AND ${currentEventSql} AND (?=0 OR e.id=?) ORDER BY datetime(e.event_date),t.sort_order,t.id`).all(req.ticketEstablishment.id,eventId,eventId);
    const rows=types.map(t=>{const c=counts(t.id);return {...t,...c,to_request:t.planned===null?null:Math.max(0,t.planned-c.requested),pending_receipt:c.requested-c.received,in_hand:c.received-c.delivered+c.returned};});
    const batches=db.prepare(`SELECT b.*,t.name AS ticket_name,e.title AS event_title,e.id AS event_id FROM ticketing_supply_batches b
      JOIN ticketing_ticket_types t ON t.id=b.ticket_type_id JOIN ticketing_events e ON e.id=t.event_id
      WHERE e.establishment_id=? AND ${currentEventSql} AND (?=0 OR e.id=?) ORDER BY b.requested_on DESC,b.id DESC`).all(req.ticketEstablishment.id,eventId,eventId);
    res.json({rows,batches});
  }));
  app.post('/api/ticketing/distribution/colors',access,wrap((req,res)=>{
    const type=getType(req.body?.ticket_type_id,req.ticketEstablishment.id),color=String(req.body?.color||'').toLowerCase();
    if(!/^#[0-9a-f]{6}$/.test(color))fail(400,'Elige un color válido');
    db.transaction(()=>{
      const old=db.prepare('SELECT color FROM ticketing_physical_colors WHERE ticket_type_id=?').get(type.id);
      db.prepare('INSERT INTO ticketing_physical_colors(ticket_type_id,color) VALUES(?,?) ON CONFLICT(ticket_type_id) DO UPDATE SET color=excluded.color').run(type.id,color);
      audit(type.id,null,'color',old||null,{color},'Color de entrada física',req);
    })();
    res.json({ok:true,color});
  }));
  app.post('/api/ticketing/distribution/plans',access,wrap((req,res)=>{
    const items=req.body?.items;
    if(!Array.isArray(items)||!items.length||items.length>100||new Set(items.map(i=>Number(i.ticket_type_id))).size!==items.length)fail(400,'Plan no válido');
    db.transaction(()=>{
      for(const i of items){
        const type=getType(i.ticket_type_id,req.ticketEstablishment.id);
        if(i.quantity===''||i.quantity===null||typeof i.quantity==='boolean'||!Number.isSafeInteger(Number(i.quantity))||Number(i.quantity)<0||Number(i.quantity)>100000)fail(400,'Ingresa un total entero entre 0 y 100000 por localidad');
        const old=db.prepare('SELECT * FROM ticketing_physical_plans WHERE ticket_type_id=?').get(type.id);
        if(Number(i.version)!==(old?.version||0))fail(409,'El plan cambió. Cierra y vuelve a abrir para ver los datos actuales.');
        const c=counts(type.id),quantity=Number(i.quantity);
        if(quantity<Math.max(c.requested,c.delivered-c.returned))fail(409,`${type.name}: el total no puede ser menor que lo solicitado o ya distribuido`);
        db.prepare(`INSERT INTO ticketing_physical_plans(ticket_type_id,quantity,updated_by,updated_at) VALUES(?,?,?,?)
          ON CONFLICT(ticket_type_id) DO UPDATE SET quantity=excluded.quantity,version=version+1,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).run(type.id,quantity,identity(req),new Date().toISOString());
        audit(type.id,null,'plan',old||null,{quantity},'Actualización del total previsto',req);
      }
    })();
    res.json({ok:true});
  }));
  app.post('/api/ticketing/distribution/supply/batches',access,wrap((req,res)=>{
    const b=req.body||{};
    if(!keyValid(b.request_key))fail(400,'Identificador no válido');
    const result=db.transaction(()=>{
      const type=getType(b.ticket_type_id,req.ticketEstablishment.id);
      const old=db.prepare('SELECT * FROM ticketing_supply_batches WHERE request_key=?').get(b.request_key);
      if(old){if(old.ticket_type_id!==type.id)fail(409,'Identificador ya utilizado');return {replay:true,batch:old};}
      if(!positiveInt(b.quantity)||!dateValid(clean(b.requested_on,10)))fail(400,'Revisa la cantidad y la fecha de solicitud');
      const plan=db.prepare('SELECT quantity FROM ticketing_physical_plans WHERE ticket_type_id=?').get(type.id);
      if(!plan)fail(409,'Primero define el total previsto de esta localidad');
      const c=counts(type.id);
      if(c.requested+Number(b.quantity)>plan.quantity)fail(409,`Quedan ${Math.max(0,plan.quantity-c.requested)} entradas por solicitar. Puedes ajustar el total previsto.`);
      const row=db.prepare(`INSERT INTO ticketing_supply_batches(ticket_type_id,quantity,requested_on,note,created_by,created_at,request_key) VALUES(?,?,?,?,?,?,?)`).run(type.id,Number(b.quantity),b.requested_on,clean(b.note,500),identity(req),new Date().toISOString(),b.request_key);
      const batch=db.prepare('SELECT * FROM ticketing_supply_batches WHERE id=?').get(row.lastInsertRowid);
      audit(type.id,batch.id,'request',null,batch,'',req);
      return {replay:false,batch};
    })();
    res.status(result.replay?200:201).json(result.batch);
  }));
  app.post('/api/ticketing/distribution/supply/batches/:id',access,wrap((req,res)=>{
    const b=req.body||{};
    db.transaction(()=>{
      const old=db.prepare(`SELECT b.* FROM ticketing_supply_batches b JOIN ticketing_ticket_types t ON t.id=b.ticket_type_id
        JOIN ticketing_events e ON e.id=t.event_id WHERE b.id=? AND e.establishment_id=? AND ${currentEventSql}`).get(req.params.id,req.ticketEstablishment.id);
      if(!old)fail(404,'Solicitud no encontrada');
      if(old.voided_at||Number(b.version)!==old.version)fail(409,'Este registro cambió. Cierra y vuelve a abrir para actualizarlo.');
      const reason=clean(b.reason,500);
      if(b.void===true){
        if(old.received)fail(409,'Corrige primero las entradas recibidas antes de anular esta solicitud');
        if(reason.length<3)fail(400,'Indica el motivo de la anulación');
        db.prepare('UPDATE ticketing_supply_batches SET voided_at=?,void_reason=?,version=version+1 WHERE id=?').run(new Date().toISOString(),reason,old.id);
      }else{
        const n=Number(b.received);
        if(b.received===''||b.received===null||typeof b.received==='boolean'||!Number.isSafeInteger(n)||n<0||n>old.quantity)fail(400,`El total recibido debe estar entre 0 y ${old.quantity}`);
        if(n<old.received&&reason.length<3)fail(400,'Indica el motivo de la corrección');
        const ranges=physicalRanges(b.serial_ranges??JSON.parse(old.serial_ranges),n,fail);
        db.prepare('UPDATE ticketing_supply_batches SET received=?,serial_ranges=?,version=version+1 WHERE id=?').run(n,ranges,old.id);
      }
      audit(old.ticket_type_id,old.id,b.void===true?'void':'receipt',old,db.prepare('SELECT * FROM ticketing_supply_batches WHERE id=?').get(old.id),reason,req);
    })();
    res.json({ok:true});
  }));
}
