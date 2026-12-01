// Server authorization is authoritative, even when an old APK says it is paired.
export function readerHealth(devices, now=Date.now()) {
  const active=devices.filter(d=>!d.revoked&&d.expires_at>now&&d.session_expires_at>now);
  const lastSeen=devices.map(d=>d.last_seen).filter(Boolean).sort().at(-1)||null;
  if(!active.length)return {state:'disconnected',last_received_at:lastSeen};
  const healthy=active.filter(d=>d.health?.permission&&d.health?.enabled&&d.health?.paired&&d.health?.listener_connected!==false&&!d.health?.error);
  if(healthy.some(d=>Date.parse(d.health.reported_at)>now-24*3600000))return {state:'ready',last_received_at:lastSeen};
  if(active.some(d=>Date.parse(d.health?.reported_at)>now-24*3600000))return {state:'attention',last_received_at:lastSeen};
  return {state:'unverified',last_received_at:lastSeen};
}
export function bankReaderHealth(db,user,now=Date.now()) {
  if(user.role!=='owner')return null;
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='finance_notification_devices'").get())return readerHealth([],now);
  const devices=db.prepare(`SELECT d.revoked,d.expires_at,d.last_seen,s.expires_at session_expires_at,h.status_json
    FROM finance_notification_devices d LEFT JOIN finance_sessions s ON s.token_hash=d.session_hash AND s.member_id=d.member_id
    LEFT JOIN finance_notification_device_health h ON h.device_id=d.id WHERE d.member_id=?`).all(user.id).map(d=>({...d,health:JSON.parse(d.status_json||'null')}));
  return readerHealth(devices,now);
}
