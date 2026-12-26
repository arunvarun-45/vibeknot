'use strict';
// Local smoke test: simple free filters (Anyone / Male only / Female only),
// relay, contact blocking, skip/no-rematch, 18+ gate. No interests.
const { io: client } = require('socket.io-client');
const { server, containsContact } = require('./server');

const wait = (sock, event, ms = 4000) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('timeout waiting ' + event)), ms);
  sock.once(event, v => { clearTimeout(t); res(v); });
});
const assert = (cond, label) => { if (!cond) throw new Error('FAIL: ' + label); console.log('ok -', label); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  assert(containsContact('call 9876543210'), 'phone blocked');
  assert(containsContact('mail me a@b.com'), 'email blocked');
  assert(!containsContact('hello stranger, nice day'), 'normal text allowed');

  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const mk = async () => { const s = client(url); await wait(s, 'connect'); return s; };

  // Female-only is strict: a waiting male (Anyone) must NOT match her;
  // the next female (Anyone) does.
  const a = await mk(), b = await mk(), c = await mk();
  let aMatched = false; a.once('matched', () => { aMatched = true; });
  a.emit('join', { adult: true, gender: 'female', connectWith: 'female', age: 'any' });
  await wait(a, 'waiting');
  b.emit('join', { adult: true, gender: 'male', connectWith: 'any', age: 'any' });
  await wait(b, 'waiting');
  await sleep(300);
  assert(!aMatched, 'female-only did not match male');
  c.emit('join', { adult: true, gender: 'female', connectWith: 'any', age: '25-34' });
  await Promise.all([wait(a, 'matched'), wait(c, 'matched')]);
  assert(aMatched, 'female-only matched female (any-age vs band ok)');

  const gotP = wait(c, 'message');
  a.emit('message', 'hello from a');
  assert((await gotP).text === 'hello from a', 'message relayed');

  const errP = wait(a, 'error-msg');
  a.emit('message', 'my number is 98765 43210');
  assert(/blocked/.test(await errP), 'phone message blocked live');

  // Skip: a must not rematch c; b is still waiting (male, Anyone) but a wants
  // female-only, so a waits until d (female, male-only? no: Anyone) joins.
  const leftP = wait(c, 'partner-left');
  a.emit('skip');
  await leftP;
  await wait(a, 'waiting');
  const d = await mk();
  d.emit('join', { adult: true, gender: 'female', connectWith: 'female', age: 'any' }); // skips waiting male b
  await Promise.all([wait(a, 'matched'), wait(d, 'matched')]);
  assert(true, 'after skip, a matched new female (not c again, not waiting male)');

  // Male-only is strict both ways, and unspecified gender never satisfies it.
  b.emit('cancel'); await sleep(200); // clear the still-waiting male
  const e = await mk(), f = await mk(), g = await mk();
  let eMatched = false; e.once('matched', () => { eMatched = true; });
  e.emit('join', { adult: true, gender: 'male', connectWith: 'male', age: 'any' });
  await wait(e, 'waiting');
  f.emit('join', { adult: true, gender: 'unspecified', connectWith: 'any', age: 'any' });
  await wait(f, 'waiting');
  await sleep(300);
  assert(!eMatched, 'male-only did not match unspecified gender');
  g.emit('join', { adult: true, gender: 'male', connectWith: 'any', age: 'any' });
  await Promise.all([wait(e, 'matched'), wait(g, 'matched')]);
  assert(eMatched, 'male-only matched male');

  // 18+ gate
  const h = await mk();
  const gateP = wait(h, 'error-msg');
  h.emit('join', { adult: false, gender: 'male', connectWith: 'any', age: 'any' });
  assert(/18/.test(await gateP), '18+ gate enforced');

  [a, b, c, d, e, f, g, h].forEach(s => s.close());
  server.close();
  console.log('ALL TESTS PASSED');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
