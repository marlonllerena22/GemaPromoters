// Temporary, operator-authorized recovery. No HTTP endpoint or embedded credential.
export function recoverRenjiAccount(db, env = process.env) {
  const password = env.RENJI_ACCOUNT_RECOVERY_PASSWORD;
  if (!password) return 'disabled';
  if (password.length < 8) return 'invalid-password';
  return db.transaction(() => {
    const accounts = db.prepare(`SELECT id, admin_username FROM establishments
      WHERE module_type = 'clothing'
      AND status = 'active' AND (upper(name) = 'RENJI' OR upper(display_name) = 'RENJI')`).all();
    if (accounts.length !== 1) return 'target-not-unique';
    db.exec(`CREATE TABLE IF NOT EXISTS renji_account_maintenance (
      operation_id TEXT PRIMARY KEY, establishment_id INTEGER NOT NULL, completed_at TEXT NOT NULL)`);
    const operationId = 'renji-admin-recovery-20261217';
    if (db.prepare('SELECT 1 FROM renji_account_maintenance WHERE operation_id = ?').get(operationId)) return 'already-completed';
    db.prepare(`UPDATE establishments SET admin_password = ?, admin_must_change_password = 0,
      admin_temp_password_expires_at = NULL WHERE id = ?`).run(password, accounts[0].id);
    db.prepare(`INSERT INTO renji_account_maintenance (operation_id, establishment_id, completed_at)
      VALUES (?, ?, datetime('now'))`).run(operationId, accounts[0].id);
    return { status: 'completed', username: accounts[0].admin_username };
  }).immediate();
}
