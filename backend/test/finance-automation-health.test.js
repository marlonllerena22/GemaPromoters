import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initFinanceDb} from '../src/finance-db.js';
import {initBankNotifications} from '../src/finance-bank-notifications.js';
import {readerHealth,bankReaderHealth} from '../src/finance-automation-health.js';
const now=Date.parse('2026-12-01T18:00:00Z');
const device={revoked:0,expires_at:now+60000,session_expires_at:now+60000,last_seen:'2026-11-20T10:00:00Z',health:{permission:true,enabled:true,paired:true,listener_connected:true,reported_at:new Date(now).toISOString()}};
test('revocation and expired authorization override stale local paired state',()=>{
 for(const d of [{...device,revoked:1},{...device,expires_at:now-1},{...device,session_expires_at:null}])assert.equal(readerHealth([d],now).state,'disconnected');
});
test('quiet banks do not mean a broken reader; stale health is unverified, not disconnected',()=>{
 assert.equal(readerHealth([device],now).state,'ready');
 assert.equal(readerHealth([{...device,health:{...device.health,reported_at:'2026-11-20T10:00:00Z'}}],now).state,'unverified');
 assert.equal(readerHealth([{...device,health:{...device.health,permission:false}}],now).state,'attention');
});
test('health is private to owner and reads only that owner devices and sessions',t=>{
 const db=new Database(':memory:');initFinanceDb(db);initBankNotifications(db);t.after(()=>db.close());
 assert.equal(bankReaderHealth(db,{id:1,role:'collector'},now),null);
 assert.equal(bankReaderHealth(db,{id:1,role:'owner'},now).state,'disconnected');
});
