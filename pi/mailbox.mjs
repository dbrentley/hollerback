import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Each process owns a lease. A crash leaves at most 30 seconds of stale presence.
const lease = 30_000;

// Turn a session name into an ID: lowercase letters, digits, '.', '_', '-'.
export function slug(name) {
  return String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^\x00-\x7f]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40).replace(/[-.]+$/, '');
}

export function openMailbox(dir, cwd, name) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'local.db'));
  let id;
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const atomic = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  // Pick a free ID from the name (name, name-2, ...), or a random one if no name.
  // A stale row from a dead session with that ID is removed, and its old mail is
  // moved aside so the new session does not inherit it. Call inside atomic().
  const claim = wanted => {
    const base = slug(wanted);
    if (!base) return randomUUID().slice(0, 12);
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      if (candidate === id) return candidate;
      const row = db.prepare('SELECT seen FROM peers WHERE id=?').get(candidate);
      if (row && row.seen >= Date.now() - lease) continue;
      run('DELETE FROM peers WHERE id=?', candidate);
      run(`UPDATE messages SET recipient=recipient||'#gone' WHERE recipient=?`, candidate);
      run(`UPDATE messages SET sender=sender||'#gone' WHERE sender=?`, candidate);
      return candidate;
    }
  };
  try {
    db.exec(`PRAGMA busy_timeout=1000;
      CREATE TABLE IF NOT EXISTS peers(id TEXT PRIMARY KEY,cwd TEXT,about TEXT,seen INTEGER);
      CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,
        sender TEXT,recipient TEXT,kind TEXT,body TEXT,reply_to TEXT UNIQUE,received INTEGER);
      CREATE INDEX IF NOT EXISTS inbox ON messages(recipient,received,seq);`);
    atomic(() => {
      id = claim(name);
      run('INSERT INTO peers VALUES(?,?,?,?)', id, cwd, '', Date.now());
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const pending = db.prepare('SELECT * FROM messages WHERE recipient=? AND received IS NULL ORDER BY seq LIMIT 1');
  return {
    get id() { return id; },
    // Change this session's ID to match a new name. Mail to and from the old ID
    // moves with it, so open questions and pending answers still work.
    rename(newName) {
      return atomic(() => {
        const next = claim(newName);
        if (next === id) return id;
        run('UPDATE peers SET id=? WHERE id=?', next, id);
        run('UPDATE messages SET recipient=? WHERE recipient=?', next, id);
        run('UPDATE messages SET sender=? WHERE sender=?', next, id);
        return id = next;
      });
    },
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
