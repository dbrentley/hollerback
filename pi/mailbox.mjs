import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Each process owns a lease. A crash leaves at most 30 seconds of stale presence.
const lease = 30_000;
export function openMailbox(dir, cwd) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'local.db'));
  const id = randomUUID().slice(0, 12);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  try {
    db.exec(`PRAGMA busy_timeout=1000;
      CREATE TABLE IF NOT EXISTS peers(id TEXT PRIMARY KEY,cwd TEXT,about TEXT,seen INTEGER);
      CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,
        sender TEXT,recipient TEXT,kind TEXT,body TEXT,reply_to TEXT UNIQUE,received INTEGER);
      CREATE INDEX IF NOT EXISTS inbox ON messages(recipient,received,seq);`);
    run('INSERT INTO peers VALUES(?,?,?,?)', id, cwd, '', Date.now());
  } catch (error) {
    db.close();
    throw error;
  }
  const pending = db.prepare('SELECT * FROM messages WHERE recipient=? AND received IS NULL ORDER BY seq LIMIT 1');
  return {
    id,
    heartbeat() { run('UPDATE peers SET seen=? WHERE id=?', Date.now(), id); },
    peers() { return all('SELECT id,cwd,about FROM peers WHERE seen>=? AND id<>?', Date.now()-lease, id); },
    announce(text) { run('UPDATE peers SET about=? WHERE id=?', text, id); },
    send(to, body, kind='note', replyTo=null) {
      if (!body.trim() || body.length > 16000) throw Error('Expected 1–16000 characters');
      if (to === id) throw Error('Cannot message yourself');
      const mid = randomUUID();
      const result = run(`INSERT INTO messages(id,sender,recipient,kind,body,reply_to)
        SELECT ?,?,?,?,?,? FROM peers WHERE id=? AND seen>=?`,
        mid, id, to, kind, body, replyTo, to, Date.now()-lease);
      if (!result.changes) throw Error('Peer not online; run discover again');
      return mid;
    },
    inbox() {
      return all(`SELECT id,sender,body FROM messages m WHERE recipient=? AND kind='question'
        AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.reply_to=m.id) ORDER BY seq`, id);
    },
    answer(request, text) {
      const q = this.inbox().find(row => row.id === request);
      if (!q) throw Error('No such open question for this session');
      return this.send(q.sender, text, 'answer', request);
    },
    receive(deliver) {
      const row = pending.get(id);
      if (!row) return;
      deliver(row);
      run('UPDATE messages SET received=? WHERE seq=?', Date.now(), row.seq);
    },
    close() {
      try { run('DELETE FROM peers WHERE id=?', id); }
      finally { db.close(); }
    },
  };
}
