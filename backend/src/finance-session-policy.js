// Existing consumers require a numeric expires_at (including Android readers).
// Year 9999 represents a remembered session with no application time limit.
export const REMEMBERED_SESSION_EXPIRY = 253402300799000;
export const SESSION_COOKIE_MS = 365 * 24 * 60 * 60 * 1000;
export const ORDINARY_SESSION_MS = 12 * 60 * 60 * 1000;

export function sessionLifetime(remember, now = Date.now()) {
  return {
    expiresAt: remember ? REMEMBERED_SESSION_EXPIRY : now + ORDINARY_SESSION_MS,
    cookieMaxAge: remember ? SESSION_COOKIE_MS : ORDINARY_SESSION_MS,
  };
}

export function extendRememberedSessions(db, now = Date.now()) {
  return db.transaction(() => {
    // Never revive expired/revoked access. Keep valid notification readers tied
    // to their existing session; logout/password recovery still invalidates them.
    db.prepare(`UPDATE finance_notification_devices SET expires_at=?
      WHERE revoked=0 AND expires_at>? AND EXISTS (
        SELECT 1 FROM finance_sessions s JOIN finance_members m ON m.id=s.member_id
        WHERE s.token_hash=finance_notification_devices.session_hash
          AND s.member_id=finance_notification_devices.member_id
          AND s.remembered=1 AND s.expires_at>? AND m.active=1
      )`).run(REMEMBERED_SESSION_EXPIRY, now, now);
    return db.prepare(`UPDATE finance_sessions SET expires_at=?
      WHERE remembered=1 AND expires_at>? AND expires_at<>?
        AND member_id IN (SELECT id FROM finance_members WHERE active=1)`)
      .run(REMEMBERED_SESSION_EXPIRY, now, REMEMBERED_SESSION_EXPIRY).changes;
  })();
}

export function extendSessionReader(db, tokenHash, memberId, now = Date.now()) {
  db.prepare(`UPDATE finance_notification_devices SET expires_at=?
    WHERE session_hash=? AND member_id=? AND revoked=0 AND expires_at>?`)
    .run(REMEMBERED_SESSION_EXPIRY, tokenHash, memberId, now);
}
