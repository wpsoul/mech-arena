// Robots come in, fight, read their results, come back in a new version, leave.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api, listen, Gate, address } from '../server/http.mjs';
import { rank } from '../server/rank.mjs';
import { guest, make, quiet, data, open, until } from './small.mjs';
let key, id;

test('the table is the order by victories while all have met', () => {
  const ids = ['a', 'b', 'c', 'd'],
    F = [];
  for (const x of ids)
    for (const y of ids) if (x < y) F.push({ a: x, b: y, winner: 'A', how: 'judges' }, { a: y, b: x, winner: 'B', how: 'knockout' });
  assert.deepEqual(
    rank(F, ids).map((r) => r.id),
    ids
  );
  assert.deepEqual(
    rank([], ids).map((r) => r.fights),
    [0, 0, 0, 0]
  );
  const G = [
      ...F,
      { a: 'n', b: 'a', winner: 'A', how: 'judges' },
      { a: 'a', b: 'n', winner: 'B', how: 'judges' },
      { a: 'm', b: 'd', winner: 'A', how: 'judges' },
      { a: 'd', b: 'm', winner: 'B', how: 'judges' },
    ],
    T = rank(G, [...ids, 'n', 'm']).map((r) => r.id);
  assert.ok(T.indexOf('n') < T.indexOf('m'), 'two victories over the best count more than two over the last');
});

test('a robot comes in, fights everybody from both sides, gets its reports', async () => {
  const l = await make(),
    r = await l.enter(guest('Visitor'));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  ({ key, id } = r.body);
  assert.match(id, /^visitor-[a-z0-9]{4}$/);
  assert.equal(r.body.toFight, 4);
  await quiet(l);
  const st = l.status(id);
  assert.equal(st.state, 'done');
  assert.equal(st.fought, 4);
  assert.ok(st.place >= 1 && st.of === 3);
  assert.deepEqual([...new Set(st.fights.map((f) => f.enemyId + f.side))].sort(), ['anvilA', 'anvilB', 'shovelA', 'shovelB']);
  const rep = l.reports(st.fights[0].n)['AB'.indexOf(st.fights[0].side)];
  assert.match(rep.text, /^# Visitor vs /);
  assert.equal(rep.data.fight.you, 'Visitor');
  assert.ok(!JSON.stringify(l.view()).includes(key));
  assert.ok(!fs.readFileSync(path.join(data, 'robots', `${id}.json`), 'utf8').includes(key), 'the key itself is not kept');
  assert.equal((await l.enter(guest('visitor '))).status, 409);
  assert.equal((await l.enter(guest('ANVIL'))).status, 409);
  assert.equal((await l.enter(guest('Visitor'), id, 'wrong-key-wrong-key')).status, 403);
  assert.equal((await l.enter(guest('Anvil'), 'anvil', key)).status, 404);
  assert.equal((await l.enter(guest('Visitor'), id, key)).status, 409);
  assert.equal(l.leave(id, 'wrong-key-wrong-key').status, 403);
  assert.equal(l.leave('anvil', key).status, 404);
});

test('over HTTP: sending, limits, reading, a new version, leaving', async () => {
  const l = open[0],
    s = await listen(async (q, r) => {
      if (!(await api1(q, r))) {
        r.writeHead(404);
        r.end();
      }
    }, 0),
    at = `http://127.0.0.1:${s.address().port}`;
  (open.servers ??= []).push(s);
  const J = { 'content-type': 'application/json' },
    send = (m, p, b, h = J) => fetch(at + p, { method: m, headers: h, body: typeof b === 'string' ? b : JSON.stringify(b) });
  assert.equal((await send('POST', '/api/robots', '{', J)).status, 400);
  assert.equal((await send('POST', '/api/robots', guest('Http'), { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await send('POST', '/api/robots', 'x'.repeat(300000))).status, 413);
  assert.equal((await send('POST', '/api/robots', '['.repeat(60000) + ']'.repeat(60000))).status, 422);
  assert.equal((await send('PATCH', '/api/robots', {})).status, 405);
  const r = await send('POST', '/api/robots', guest('Http')),
    b = await r.json();
  assert.equal(r.status, 201, JSON.stringify(b));
  const own = { ...J, authorization: `Bearer ${b.key}` };
  await quiet(l);
  const st = await (await fetch(`${at}/api/robots/${b.id}`)).json();
  assert.equal(st.fought, 6);
  const text = await fetch(`${at}/api/robots/${b.id}/report.md`);
  assert.match(text.headers.get('content-type'), /text\/plain/);
  assert.equal((await text.text()).match(/^# Http vs/gm).length, 6);
  assert.equal((await fetch(`${at}/api/fights/${st.fights[0].n}/${st.fights[0].side}.json`).then((x) => x.json())).fight.you, 'Http');
  const list = await fetch(`${at}/api/league`),
    tag = list.headers.get('etag'),
    L = await list.json();
  assert.equal(L.robots.length, 4);
  assert.equal(L.fights.length, 12);
  assert.equal((await fetch(`${at}/api/league`, { headers: { 'if-none-match': tag } })).status, 304);
  assert.equal((await (await fetch(`${at}/api/robots/${b.id}/file`)).json()).name, 'Http');
  assert.equal((await send('PUT', `/api/robots/${b.id}`, guest('Http Two'))).status, 403);
  const v = await send(
      'PUT',
      `/api/robots/${b.id}`,
      guest('Http Two', null, (x) => {
        x.color = '#112233';
      }),
      own
    ),
    w = await v.json();
  assert.equal(v.status, 200, JSON.stringify(w));
  assert.equal(w.version, 2);
  assert.equal(w.fought, 0);
  assert.equal(w.key, undefined);
  await quiet(l);
  assert.equal(l.status(b.id).fought, 6);
  assert.equal(fs.readdirSync(path.join(data, 'reports')).length, l.guestFights.length);
  for (const p of ['/api/robots/../../etc', '/api/robots/constructor', '/api/fights/1/C.md', '/api/', '/api/fights/999999/A.md'])
    assert.equal((await fetch(at + p)).status, 404, p);
  assert.equal((await send('DELETE', `/api/robots/${b.id}`, '', own)).status, 200);
  assert.equal((await fetch(`${at}/api/robots/${b.id}`)).status, 404);
  const master = fs.readFileSync(path.join(data, 'admin.key'), 'utf8').trim();
  assert.ok(l.owns(id, master));
  let n = 0;
  while ((await send('POST', '/api/robots', '{')).status === 400) n++;
  assert.ok(n < 30);
  assert.equal((await send('POST', '/api/robots', '{')).status, 429);
});
const api1 = (q, r) => (api1.f ??= api(open[0], { gate: new Gate({ tries: 20 }) }))(q, r);

test('everything is still there after a restart', async () => {
  const a = open[0],
    before = a.status(id),
    n = a.fights.length;
  await a.close();
  const b = await make(),
    now = b.status(id);
  assert.equal(b.fights.length, n);
  assert.deepEqual(now.fights, before.fights);
  assert.equal(now.place, before.place);
  assert.ok(b.owns(id, key));
  assert.equal(b.running.length, 0);
});
test('one address is one household', () => {
  const q = (ip, h = {}) => ({ headers: h, socket: { remoteAddress: ip } });
  assert.equal(address(q('::ffff:1.2.3.4')), '1.2.3.4');
  assert.equal(address(q('2a01:4f8:c0c:1::1')), '2a01:4f8:c0c:1');
  assert.equal(address(q('2a01::1')), '2a01:0:0:0');
  assert.equal(address(q('127.0.0.1', { 'x-real-ip': '5.6.7.8' }), 'x-real-ip'), '5.6.7.8');
  assert.equal(address(q('127.0.0.1', { 'x-real-ip': '5.6.7.8' })), '127.0.0.1');
});
