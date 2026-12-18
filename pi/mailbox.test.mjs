import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMailbox, slug } from './mailbox.mjs';

test('independent sessions in the same project', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hb test-'));
  const a = openMailbox(dir, process.cwd());
  const b = openMailbox(dir, process.cwd());
  t.after(() => {
    a.close();
    rmSync(dir, { recursive: true, force: true });
  });
  b.announce('résumé');
  assert.equal(a.peers()[0].about, 'résumé');
  const first = a.send(b.id, 'one', 'question');
  const second = a.send(b.id, 'two', 'question');
  assert.throws(() => b.receive(() => { throw Error('retry'); }), /retry/);
  const seen = [];
  for (let i = 0; i < 3; i++) b.receive(m => seen.push(m.id));
  assert.deepEqual(seen, [first, second]);
  assert.throws(() => a.answer(first, 'wrong recipient'));
  b.answer(second, '✓');
  assert.throws(() => b.answer(second, 'duplicate'));
  assert.deepEqual(b.inbox().map(m => m.id), [first]);
  const replies = [];
  a.receive(m => replies.push([m.reply_to, m.body]));
  assert.deepEqual(replies, [[second, '✓']]);
  b.close();
  assert.deepEqual(a.peers(), []);
  assert.throws(() => a.send(b.id, 'offline'), /not online/);
});

test('IDs come from session names', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hb test-'));
  const a = openMailbox(dir, process.cwd(), 'Login API Owner!');
  const b = openMailbox(dir, process.cwd(), 'login api owner');
  const c = openMailbox(dir, process.cwd());
  const boxes = [a, b, c];
  t.after(() => {
    for (const box of boxes) try { box.close(); } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(slug('  Café: iOS/Task #12  '), 'cafe-ios-task-12');
  assert.equal(slug('***'), '');
  assert.equal(a.id, 'login-api-owner');
  assert.equal(b.id, 'login-api-owner-2');
  assert.match(c.id, /^[0-9a-f-]{12}$/);

  // Rename keeps open questions and pending answers working.
  const q = a.send(c.id, 'hi', 'question');
  c.rename('Checkout');
  assert.equal(c.id, 'checkout');
  assert.deepEqual(c.inbox().map(m => m.id), [q]);
  a.rename('Auth');
  assert.equal(a.id, 'auth');
  c.answer(q, 'hello');
  const got = [];
  a.receive(m => got.push(m.body));
  assert.deepEqual(got, ['hello']);
  assert.throws(() => c.send('login-api-owner', 'old id'), /not online/);

  // A new session reusing a closed session's name does not inherit its mail.
  a.send(b.id, 'for the old b', 'question');
  b.close();
  const d = openMailbox(dir, process.cwd(), 'login api owner-2');
  boxes.push(d);
  assert.equal(d.id, 'login-api-owner-2');
  assert.deepEqual(d.inbox(), []);
});
