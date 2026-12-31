// The league over HTTP: everything under /api/. Reading is open to all, sending has limits, changing a robot needs its key.
import http from 'node:http';
import zlib from 'node:zlib';
import { isIPv6 } from 'node:net';
import { LIMITS } from '../sim/entry.mjs';
const MIN = 60e3,
  DAY = 24 * 60 * MIN;

export class Gate {
  // how often one address may send: attempts (a refused robot counts too) and robots that got in
  constructor({ tries = 30, per = 10 * MIN, robots = 20 } = {}) {
    Object.assign(this, { tries, per, robots });
    this.seen = new Map();
  }
  ask(ip) {
    const now = Date.now(),
      x = this.seen.get(ip) ?? { t: [], r: [] };
    x.t = x.t.filter((v) => now - v < this.per);
    x.r = x.r.filter((v) => now - v < DAY);
    if (this.seen.size > 5000) for (const [k, v] of this.seen) if (now - (v.t.at(-1) ?? 0) > DAY) this.seen.delete(k);
    if (x.t.length >= this.tries) return Math.ceil((this.per - now + x.t[0]) / 1000);
    if (x.r.length >= this.robots) return Math.ceil((DAY - now + x.r[0]) / 1000);
    x.t.push(now);
    this.seen.set(ip, x);
    return 0;
  }
  got(ip) {
    this.seen.get(ip)?.r.push(Date.now());
  }
}
export const address = (q, header) => {
  const ip = String((header && q.headers[header]) || q.socket.remoteAddress || '')
    .split(',')
    .at(-1)
    .trim()
    .replace(/^::ffff:/, '');
  if (!isIPv6(ip)) return ip;
  const [a, b = ''] = ip.toLowerCase().split('::'),
    A = a.split(':').filter(Boolean),
    B = b.split(':').filter(Boolean);
  return [...A, ...(ip.includes('::') ? Array(Math.max(0, 8 - A.length - B.length)).fill('0') : []), ...B].slice(0, 4).join(':');
}; // one household = the first half of an IPv6 address

const body = (q) =>
  new Promise((ok, bad) => {
    let n = 0;
    const parts = [];
    q.on('data', (c) => {
      n += c.length;
      if (n > LIMITS.file) {
        bad(Object.assign(new Error(`The file is larger than ${LIMITS.file / 1024} KB.`), { status: 413 }));
        q.removeAllListeners('data');
        q.resume();
      } else parts.push(c);
    });
    q.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    q.on('error', bad);
  });
export function api(league, { header = null, gate = new Gate() } = {}) {
  // -> async (request, response) => was it for us?
  const boot = Date.now().toString(36);
  return async (q, s) => {
    const url = new URL(q.url, 'http://x'),
      p = url.pathname;
    if (!p.startsWith('/api/')) return false;
    const send = (status, data, type = 'application/json; charset=utf-8', extra = {}) => {
      let b = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
      const h = { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extra };
      if (b.length > 1000 && /\bgzip\b/.test(q.headers['accept-encoding'] ?? '')) {
        b = zlib.gzipSync(b);
        h['content-encoding'] = 'gzip';
        h.vary = 'accept-encoding';
      }
      s.writeHead(status, { ...h, 'content-length': b.length });
      s.end(q.method === 'HEAD' ? undefined : b);
      return true;
    };
    const fail = (status, ...errors) => send(status, { errors }),
      text = 'text/plain; charset=utf-8',
      get = q.method === 'GET' || q.method === 'HEAD',
      key = /^Bearer ([\w-]{10,80})$/.exec(q.headers.authorization ?? '')?.[1] ?? null;
    let m;
    try {
      if (p === '/api/league' && get) {
        const tag = `"${boot}-${league.turn}"`;
        if (q.headers['if-none-match'] === tag) {
          s.writeHead(304, { etag: tag });
          s.end();
          return true;
        }
        return send(200, league.view(), undefined, { etag: tag, 'cache-control': 'no-cache' });
      }
      if ((m = /^\/api\/fights\/(\d{1,9})\/([AB])\.(md|json)$/.exec(p)) && get) {
        const r = league.reports(m[1]);
        return r
          ? m[3] === 'md'
            ? send(200, r['AB'.indexOf(m[2])].text, text)
            : send(200, r['AB'.indexOf(m[2])].data)
          : fail(404, 'There is no such report.');
      }
      if ((m = /^\/api\/robots\/([a-z0-9-]{1,40})(\/file|\/report\.md)?$/.exec(p))) {
        const r = league.robots.get(m[1]);
        if (!r) return fail(404, 'There is no such robot.');
        if (get && m[2] === '/file')
          return send(200, r.file, undefined, {
            'cache-control': url.searchParams.get('v') === r.pa ? 'public, max-age=86400, immutable' : 'no-cache',
          });
        if (get && m[2]) {
          const st = league.status(r.id),
            all = st.fights.flatMap((f) => {
              const x = league.reports(f.n);
              return x ? [x['AB'.indexOf(f.side)].text] : [];
            });
          return send(
            200,
            `${st.name}: ${st.won} won, ${st.lost} lost${st.place ? `, place ${st.place} of ${st.of}` : ''}\n\n${all.join('\n\n')}`,
            text
          );
        }
        if (get) return send(200, league.status(r.id));
      }
      const change = m && !m[2] && q.method === 'PUT',
        add = p === '/api/robots' && q.method === 'POST',
        gone = m && !m[2] && q.method === 'DELETE';
      if (!change && !add && !gone) return fail(p === '/api/robots' || m ? 405 : 404, 'Nothing here answers that.');
      const ip = address(q, header),
        wait = gate.ask(ip);
      if (wait) {
        q.resume();
        s.setHeader('retry-after', wait);
        return fail(
          429,
          `Too many robots from one address. Try again in ${wait > 3600 ? `${Math.ceil(wait / 3600)} hours` : `${Math.ceil(wait / 60)} minutes`}.`
        );
      }
      if (gone) {
        const r = league.leave(m[1], key);
        return send(r.status, r.body);
      }
      if (!/^application\/json\b/.test(q.headers['content-type'] ?? '')) {
        q.resume();
        return fail(415, 'Send the robot as application/json.');
      } // also keeps other web sites from sending robots in the name of their visitors
      let raw;
      const t = await body(q);
      try {
        raw = JSON.parse(t);
      } catch {
        return fail(400, 'The file is not valid JSON.');
      }
      const r = await league.enter(raw, change ? m[1] : null, key);
      if (r.status < 300) gate.got(ip);
      return send(r.status, r.body);
    } catch (e) {
      if (!e.status) league.log(e.stack);
      if (!s.headersSent) return fail(e.status ?? 500, e.status ? e.message : 'The arena made a mistake. Try again.');
      s.end();
      return true;
    }
  };
}
export function listen(handler, port, host = '127.0.0.1') {
  return new Promise((ok) => {
    const s = http.createServer({ requestTimeout: 30e3, headersTimeout: 10e3, keepAliveTimeout: 65e3, maxHeaderSize: 16384 }, (q, r) => {
      handler(q, r).catch((e) => {
        console.error(e);
        if (!r.headersSent) r.writeHead(500);
        r.end();
      });
    });
    s.maxConnections = 500;
    s.listen(...(typeof port === 'string' ? [port] : [port, host]), () => ok(s));
  });
}
