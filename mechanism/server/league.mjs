// The league: robots that people sent in, the fights they still owe each other, the results. Everything lies in one folder as plain files.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Hand } from './hand.mjs';
import { rank } from './rank.mjs';
import { robots, print, homeFights, valid, sparring } from './files.mjs';
const sha = (s) => createHash('sha256').update(s).digest('hex'),
  same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)),
  fold = (s) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
const write = (p, s) => {
    fs.writeFileSync(p + '.new', s);
    fs.renameSync(p + '.new', p);
  },
  no = (status, ...errors) => ({ status, body: { errors } });

export class League {
  constructor({ root, data, threads = 1, seconds, limit = 15 * 60e3, checkLimit = 30e3, goal = 12, room = 200, log = () => {} }) {
    Object.assign(this, { root, data, seconds, limit, checkLimit, goal, room, log });
    this.robots = new Map();
    this.running = [];
    this.skip = new Map();
    this.took = [];
    this.turn = 0;
    this.asking = 0;
    this.open = true;
    this.hands = Array.from({ length: threads }, () => new Hand());
    this.door = new Hand();
    this.line = Promise.resolve();
    for (const d of ['robots', 'reports']) fs.mkdirSync(path.join(data, d), { recursive: true });
    const k = path.join(data, 'admin.key');
    if (!fs.existsSync(k)) fs.writeFileSync(k, randomBytes(24).toString('base64url') + '\n', { mode: 0o600 });
    this.admin = sha(fs.readFileSync(k, 'utf8').trim());
  }
  async start() {
    const rules = print(null, this.root),
      home = robots(this.root),
      guests = fs
        .readdirSync(path.join(this.data, 'robots'))
        .filter((f) => f.endsWith('.json'))
        .flatMap((f) => {
          try {
            return [JSON.parse(fs.readFileSync(path.join(this.data, 'robots', f), 'utf8'))];
          } catch (e) {
            this.log(`${f}: ${e.message}`);
            return [];
          }
        });
    for (const r of home) {
      const c = await this.door.run({ kind: 'check', file: r.file }, this.checkLimit);
      if (c.ok) this.robots.set(r.id, { id: r.id, file: r.file, home: true, entered: 0, version: 1, pa: print(r.file, this.root) });
    }
    for (const r of guests) {
      if (r.checked !== rules && !r.out) {
        const c = await this.door.run({ kind: 'check', file: r.file, foe: this.partner() }, this.checkLimit);
        if (!c.ok) r.out = `The rules have changed. ${c.errors?.[0] ?? 'The check took too long.'}`;
        r.checked = rules;
        this.keep(r);
      }
      this.robots.set(r.id, { ...r, pa: print(r.file, this.root) });
    }
    const book = path.join(this.data, 'fights.jsonl'),
      all = fs.existsSync(book)
        ? fs
            .readFileSync(book, 'utf8')
            .split('\n')
            .flatMap((l) => {
              try {
                return l ? [JSON.parse(l)] : [];
              } catch {
                return [];
              }
            })
        : [],
      prints = this.prints();
    this.guestFights = valid(all, prints);
    this.homeFights = valid(homeFights(this.root), prints);
    this.n = all.reduce((m, f) => Math.max(m, f.n), 0);
    if (this.guestFights.length < all.length) write(book, this.guestFights.map((f) => JSON.stringify(f) + '\n').join(''));
    const live = new Set(this.guestFights.map((f) => `${f.n}.json.gz`));
    for (const f of fs.readdirSync(path.join(this.data, 'reports'))) if (!live.has(f)) fs.rmSync(path.join(this.data, 'reports', f));
    this.pump();
    return this;
  }
  partner() {
    return sparring(this.root, 'anvil') ?? [...this.robots.values()].find((r) => r.home)?.file;
  }
  prints() {
    return Object.fromEntries([...this.robots.values()].filter((r) => !r.out).map((r) => [r.id, r.pa]));
  }
  get fights() {
    return [...this.homeFights, ...this.guestFights];
  }
  get active() {
    return [...this.robots.values()].filter((r) => !r.out);
  }
  table() {
    return (this.memo ??= rank(
      this.fights,
      this.active.map((r) => r.id)
    ));
  }
  changed() {
    this.memo = null;
    this.turn++;
  }
  keep(r) {
    const { pa, ...x } = r;
    write(path.join(this.data, 'robots', `${r.id}.json`), JSON.stringify(x));
  }

  // --- who meets whom -----------------------------------------------------------------------------------------------
  want() {
    return Math.min(this.goal, this.active.length - 1) * 2;
  } // everybody fights at least this often: twice against the same robot, once from each side
  next() {
    // the robot with the fewest fights goes first; it meets the one closest in strength that it has not met yet
    const act = this.active,
      T = new Map(this.table().map((r) => [r.id, r])),
      met = new Map(act.map((r) => [r.id, new Map()])),
      add = (a, b) => {
        const x = met.get(a),
          y = met.get(b);
        if (!x || !y) return;
        x.set(b, (x.get(b) ?? 0) | 1);
        y.set(a, (y.get(a) ?? 0) | 2);
      };
    for (const f of this.fights) add(f.a, f.b);
    for (const j of this.running) if (this.robots.get(j.a)?.pa === j.pa && this.robots.get(j.b)?.pa === j.pb) add(j.a, j.b);
    for (const k of this.skip.values())
      if (k.n > 1 && met.has(k.a) && met.has(k.b)) {
        met.get(k.a).set(k.b, 3);
        met.get(k.b).set(k.a, 3);
      }
    const job = (x, y, m) => (m & 1 ? { a: y, b: x } : { a: x, b: y }),
      order = act.map((r) => ({ id: r.id, met: met.get(r.id), at: r.entered })).sort((x, y) => x.met.size - y.met.size || x.at - y.at);
    for (const r of order) {
      for (const [foe, m] of r.met) if (m !== 3) return job(r.id, foe, m);
      if (r.met.size >= Math.min(this.goal, act.length - 1)) continue;
      const s = Math.log(T.get(r.id).s),
        foes = order
          .filter((o) => o.id !== r.id && !r.met.has(o.id))
          .sort((x, y) => Math.abs(Math.log(T.get(x.id).s) - s) - Math.abs(Math.log(T.get(y.id).s) - s) || x.met.size - y.met.size);
      if (foes.length) return job(r.id, foes[0].id, 0);
    }
    return null;
  }
  owed() {
    const w = this.want();
    return Math.ceil(this.table().reduce((n, r) => n + Math.max(0, w - r.fights), 0) / 2);
  }
  pump() {
    if (this.open)
      for (const h of this.hands)
        if (!h.busy) {
          const j = this.next();
          if (!j) return;
          h.busy = true;
          this.fight(h, j)
            .catch((e) => this.log(e.stack))
            .finally(() => {
              h.busy = false;
              this.pump();
            });
        }
  }
  async fight(hand, { a, b }) {
    const A = this.robots.get(a),
      B = this.robots.get(b),
      j = { a, b, seed: randomInt(1, 1e9), pa: A.pa, pb: B.pa, from: Date.now() };
    this.running.push(j);
    this.turn++;
    const r = await hand.run({ kind: 'fight', a: A.file, b: B.file, seed: j.seed, seconds: this.seconds }, this.limit);
    this.running.splice(this.running.indexOf(j), 1);
    if (!this.open) return;
    const now = [this.robots.get(a), this.robots.get(b)];
    if (now[0]?.pa !== j.pa || now[1]?.pa !== j.pb || now[0].out || now[1].out) return this.changed(); // one of them has left or was rebuilt meanwhile
    if (r.fault) {
      const bad = r.side === null || r.side === undefined ? null : now[r.side];
      this.log(`${a} - ${b}, seed ${j.seed}: no result, ${r.fault}${bad ? `, held up by ${bad.id}` : ''}`);
      if (bad && !bad.home) {
        bad.out =
          r.fault === 'time' ? 'The control program is too slow, a fight could not be finished.' : 'The control program broke the fight.';
        this.keep(bad);
      } else {
        const k = [a, b].sort().join(),
          x = this.skip.get(k) ?? { a, b, n: 0 };
        x.n++;
        this.skip.set(k, x);
      }
      return this.changed();
    }
    const f = { n: ++this.n, a, b, seed: j.seed, winner: r.winner, how: r.how, t: r.t, pa: j.pa, pb: j.pb, at: Date.now(), hash: r.hash };
    fs.writeFileSync(path.join(this.data, 'reports', `${f.n}.json.gz`), zlib.gzipSync(JSON.stringify(r.reports)));
    fs.appendFileSync(path.join(this.data, 'fights.jsonl'), JSON.stringify(f) + '\n');
    this.guestFights.push(f);
    this.took.push(Date.now() - j.from);
    if (this.took.length > 30) this.took.shift();
    this.changed();
    this.log(
      `fight ${f.n}: ${a} - ${b}, ${f.winner === 'A' ? a : b} wins, ${f.how}, ${f.t} s, computed in ${Math.round(this.took.at(-1) / 1000)} s`
    );
  }

  // --- robots come and go ----------------------------------------------------------------------------------------------
  owns(id, key) {
    const r = this.robots.get(id);
    return !!key && ((r?.key && same(sha(key), r.key)) || same(sha(key), this.admin));
  }
  async enter(raw, id = null, key = null) {
    // a new robot, or a new version of one that is here
    const old = id && this.robots.get(id);
    if (id && (!old || old.home)) return no(404, 'There is no such robot.');
    if (id && !this.owns(id, key)) return no(403, 'This key does not belong to the robot.');
    if (!old && this.robots.size >= this.room) return no(503, 'The league is full.');
    if (this.asking >= 8) return no(503, 'Too many robots are being checked, try again in a minute.');
    this.asking++;
    const c = await (this.line = this.line
      .then(() => this.door.run({ kind: 'check', file: raw, foe: this.partner() }, this.checkLimit))
      .catch((e) => ({ fault: e.message })));
    this.asking--;
    if (c.fault)
      return no(
        422,
        c.side === 0
          ? 'The control program takes too long.'
          : c.fault === 'time'
            ? 'The check takes too long. Use simpler outlines and fewer holes.'
            : `The check failed: ${c.fault}`
      );
    if (!c.ok) return no(422, ...c.errors);
    const file = c.file,
      name = fold(file.name),
      pa = print(file, this.root);
    if (id && this.robots.get(id) !== old) return no(404, 'There is no such robot.');
    if ([...this.robots.values()].some((r) => r.id !== id && fold(r.file.name) === name))
      return no(409, `There is already a robot called ${file.name}. Choose another name.`);
    if (old?.pa === pa && !old.out) return no(409, 'This version is in the league already.');
    if (!old && [...this.robots.values()].some((r) => fold(r.file.name) !== name && r.pa === pa))
      return no(409, 'This robot is in the league already.');
    let mine = null;
    if (!id) {
      mine = randomBytes(18).toString('base64url');
      const slug =
        file.name
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 20) || 'robot';
      do id = `${slug}-${randomInt(36 ** 3, 36 ** 4).toString(36)}`;
      while (this.robots.has(id));
    }
    const r = {
      id,
      version: (old?.version ?? 0) + 1,
      entered: Date.now(),
      first: old?.first ?? Date.now(),
      key: old?.key ?? sha(mine),
      checked: print(null, this.root),
      file,
      pa,
    };
    this.robots.set(id, r);
    this.keep(r);
    this.drop(id);
    this.log(`${old ? 'new version' : 'new robot'}: ${id}`);
    this.pump();
    return { status: old ? 200 : 201, body: { ...this.status(id), warnings: c.warnings, ...(mine ? { key: mine } : {}) } };
  }
  drop(id) {
    this.guestFights = this.guestFights.filter((f) => {
      const keep = f.a !== id && f.b !== id;
      if (!keep) fs.rmSync(path.join(this.data, 'reports', `${f.n}.json.gz`), { force: true });
      return keep;
    });
    write(path.join(this.data, 'fights.jsonl'), this.guestFights.map((f) => JSON.stringify(f) + '\n').join(''));
    for (const [k, x] of this.skip) if (x.a === id || x.b === id) this.skip.delete(k);
    this.changed();
  }
  leave(id, key) {
    const r = this.robots.get(id);
    if (!r || r.home) return no(404, 'There is no such robot.');
    if (!this.owns(id, key)) return no(403, 'This key does not belong to the robot.');
    this.robots.delete(id);
    fs.rmSync(path.join(this.data, 'robots', `${id}.json`), { force: true });
    this.drop(id);
    this.log(`left: ${id}`);
    this.pump();
    return { status: 200, body: { left: id } };
  }

  // --- what the page and the agents see -------------------------------------------------------------------------------------
  view() {
    const w = this.want(),
      T = new Map(this.table().map((r) => [r.id, r]));
    return {
      robots: this.active.map((r) => ({
        id: r.id,
        v: r.pa,
        name: r.file.name,
        agent: r.file.agent ?? '',
        home: !!r.home,
        due: Math.max(0, w - (T.get(r.id)?.fights ?? 0)),
      })),
      fights: this.fights.map(({ n, a, b, seed, winner, how, t }) => ({ n, a, b, seed, winner, how, t })),
      now: this.running.map(({ a, b }) => ({ a, b })),
    };
  }
  status(id) {
    const r = this.robots.get(id);
    if (!r) return null;
    const T = this.table().filter((x) => x.fights),
      k = T.findIndex((x) => x.id === id),
      t = T[k],
      w = this.want(),
      name = (x) => this.robots.get(x)?.file.name ?? x,
      mean = this.took.length ? this.took.reduce((a, b) => a + b, 0) / this.took.length : 60e3;
    const fights = this.fights
        .filter((f) => f.a === id || f.b === id)
        .map((f) => {
          const side = f.a === id ? 'A' : 'B',
            foe = side === 'A' ? f.b : f.a;
          return {
            n: f.n,
            enemy: name(foe),
            enemyId: foe,
            side,
            result: f.winner === side ? 'won' : 'lost',
            how: f.how,
            seconds: f.t,
            seed: f.seed,
          };
        }),
      due = r.out ? 0 : Math.max(0, w - fights.length);
    return {
      id,
      name: r.file.name,
      version: r.version,
      state: r.out ? 'out' : due ? 'fighting' : 'done',
      why: r.out,
      place: k < 0 ? null : k + 1,
      of: T.length,
      won: t?.won ?? 0,
      lost: t?.lost ?? 0,
      fought: fights.length,
      toFight: due,
      minutesLeft: due ? Math.ceil((this.owed() * mean) / Math.max(1, this.hands.length) / 60e3) : 0,
      fights,
    };
  }
  reports(n) {
    const p = path.join(this.data, 'reports', `${+n}.json.gz`);
    return fs.existsSync(p) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(p))) : null;
  }
  async close() {
    this.open = false;
    await Promise.all([...this.hands, this.door].map((h) => h.stop()));
  }
}
