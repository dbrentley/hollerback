import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMailbox } from './mailbox.mjs';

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
