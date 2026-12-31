// node tools/steel.mjs : translates the inner loops of the impact solver (sim/steel.mjs) into WebAssembly and writes sim/steel.wasm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, PLACE } from '../sim/steel.mjs';
const SIZE = { f: 8, i: 4, b: 1 },
  at = PLACE;
const uleb = (n) => {
    const o = [];
    do {
      let b = n & 127;
      n >>>= 7;
      if (n) b |= 128;
      o.push(b);
    } while (n);
    return o;
  },
  sleb = (n) => {
    const o = [];
    for (;;) {
      const b = n & 127;
      n >>= 7;
      if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) {
        o.push(b);
        return o;
      }
      o.push(b | 128);
    }
  },
  f64 = (v) => [...new Uint8Array(new Float64Array([v]).buffer)];

// --- reading: text -> words -> tree
const words = (s) =>
  [
    ...s
      .replace(/\/\/[^\n]*/g, '')
      .matchAll(/\s*(\d[\d.]*(?:e-?\d+)?|\.\d+|[A-Za-z_]\w*(?:\.(?:sqrt|min|max))?|[-+*\/]=|[<>=!]==?|&&|\|\||\+\+|[^\s])/g),
  ].map((m) => m[1]);
const PREC = { '||': 1, '&&': 2, '===': 3, '!==': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6 };
function parse(src) {
  const w = words(src);
  let p = 0;
  const eat = (x) => {
      if (w[p] !== x) throw new Error(`expected ${x}, got ${w.slice(p - 5, p + 5).join(' ')}`);
      p++;
    },
    is = (x) => w[p] === x && (p++, true);
  const atom = () => {
      const x = w[p++];
      if (x === '(') {
        const e = expr();
        eat(')');
        return e;
      }
      if (x === '-') return { neg: unary() };
      if (x === '!') return { not: unary() };
      if (/^[\d.]/.test(x)) return { num: +x };
      if (x.startsWith('Math.')) {
        eat('(');
        const a = [expr()];
        while (is(',')) a.push(expr());
        eat(')');
        return { call: x.slice(5), a };
      }
      if (is('[')) {
        const i = expr();
        eat(']');
        return { arr: x, i };
      }
      return { id: x };
    },
    unary = atom;
  const bin = (min) => {
      let l = unary();
      while (PREC[w[p]] >= min) {
        const op = w[p++];
        l = { op, l, r: bin(PREC[op] + 1) };
      }
      return l;
    },
    expr = () => {
      const c = bin(1);
      if (!is('?')) return c;
      const a = expr();
      eat(':');
      return { c, a, b: expr() };
    };
  const stat = () => {
    if (is('{')) {
      const l = [];
      while (!is('}')) l.push(stat());
      return { block: l };
    }
    if (is(';')) return { block: [] };
    if (w[p] === 'const' || w[p] === 'let') {
      p++;
      const l = [];
      do {
        const name = w[p++];
        l.push({ name, e: is('=') ? expr() : null });
      } while (is(','));
      eat(';');
      return { decl: l };
    }
    if (is('if')) {
      eat('(');
      const c = expr();
      eat(')');
      const a = stat();
      return { if: c, a, b: is('else') ? stat() : null };
    }
    if (is('for')) {
      eat('(');
      eat('let');
      const v = w[p++];
      eat('=');
      eat('0');
      eat(';');
      eat(v);
      eat('<');
      const to = expr();
      eat(';');
      eat(v);
      eat('++');
      eat(')');
      return { for: v, to, body: stat() };
    }
    if (is('continue')) {
      eat(';');
      return { cont: true };
    }
    if (is('return')) {
      const e = expr();
      eat(';');
      return { ret: e };
    }
    const l = atom(),
      op = w[p++],
      r = expr();
    eat(';');
    return { set: l, op, r };
  };
  const out = [];
  while (p < w.length) {
    while (w[p] !== 'function') {
      p++;
      if (p >= w.length) return out;
    }
    p++;
    const name = w[p++];
    eat('(');
    eat('{');
    while (w[p] !== '}') p++;
    p++;
    const args = [];
    while (is(',')) args.push(w[p++]);
    eat(')');
    eat('{');
    const body = [];
    while (!is('}')) body.push(stat());
    out.push({ name, args, body });
  }
  return out;
}

// --- writing
const OP = {
    f: { '+': 0xa0, '-': 0xa1, '*': 0xa2, '/': 0xa3, '===': 0x61, '!==': 0x62, '<': 0x63, '>': 0x64, '<=': 0x65, '>=': 0x66 },
    i: { '+': 0x6a, '-': 0x6b, '*': 0x6c, '===': 0x46, '!==': 0x47, '<': 0x48, '>': 0x4a, '<=': 0x4c, '>=': 0x4e },
  },
  LOAD = { f: [0x2b, 3], i: [0x28, 2], b: [0x2d, 0] },
  STORE = { f: [0x39, 3], i: [0x36, 2], b: [0x3a, 0] };
function build(fn) {
  const types = fn.args.map((a) => (a === 'm' || a === 'n' ? 'i' : 'f')),
    params = types.length,
    scopes = [new Map(fn.args.map((a, i) => [a, { i, t: types[i] }]))],
    code = [],
    put = (...b) => {
      for (const x of b)
        if (Array.isArray(x)) for (const y of x) code.push(y);
        else code.push(x);
    };
  const find = (id) => {
      for (let k = scopes.length - 1; k >= 0; k--) if (scopes[k].has(id)) return scopes[k].get(id);
      throw new Error(`${fn.name}: what is ${id}?`);
    },
    local = (name, t) => {
      const v = { i: types.length, t };
      types.push(t);
      scopes.at(-1).set(name, v);
      return v;
    },
    wide = (t) => (t === 'b' ? 'i' : t);
  const type = (e) => {
    if ('num' in e) return 'n';
    if (e.id) {
      const v = find(e.id);
      return 'is' in v ? 'n' : v.t;
    }
    if (e.arr) return wide(at[e.arr].t);
    if (e.neg) return type(e.neg);
    if (e.not) return 'i';
    if (e.call) return 'f';
    if (e.c) {
      const a = type(e.a);
      return a === 'n' ? type(e.b) : a;
    }
    if (PREC[e.op] <= 4) return 'i';
    if (e.op === '/') return 'f';
    const a = type(e.l),
      b = type(e.r);
    return a === 'n' ? b : b === 'n' ? a : a === b ? a : 'f';
  };
  const split = (e) => {
    if ('num' in e) return [null, e.num];
    if (e.id && 'is' in find(e.id)) return [null, find(e.id).is];
    if (e.op === '+') {
      const [a, x] = split(e.l),
        [b, y] = split(e.r);
      return [a && b ? { op: '+', l: a, r: b } : (a ?? b), x + y];
    }
    return [e, 0];
  }; // a place in an array: what is known now goes into the address
  const place = (e) => {
    const A = at[e.arr],
      [v, k] = split(e.i),
      s = [0, 1, 2, 3].find((x) => 1 << x === SIZE[A.t]);
    if (v) {
      gen(v, 'i');
      if (s) put(0x41, sleb(s), 0x74);
    } else put(0x41, 0);
    return uleb(A.at + k * SIZE[A.t]);
  };
  const gen = (e, want) => {
    let t = type(e);
    if (t === 'n') t = want ?? 'f';
    if ('num' in e) put(t === 'i' ? [0x41, ...sleb(e.num)] : [0x44, ...f64(e.num)]);
    else if (e.id) {
      const v = find(e.id);
      if ('is' in v) put(t === 'i' ? [0x41, ...sleb(v.is)] : [0x44, ...f64(v.is)]);
      else put(0x20, uleb(v.i));
    } else if (e.arr) {
      const A = at[e.arr],
        o = place(e);
      put(LOAD[A.t], o);
    } else if (e.neg) {
      gen(e.neg, 'f');
      put(0x9a);
    } else if (e.not) {
      bool(e.not);
      put(0x45);
    } else if (e.call) {
      for (const a of e.a) gen(a, 'f');
      put({ sqrt: 0x9f, min: 0xa4, max: 0xa5 }[e.call]);
    } else if (e.c) {
      gen(e.a, t);
      gen(e.b, t);
      bool(e.c);
      put(0x1b);
    } // both sides are worked out and one is taken: no guess for the processor to get wrong
    else if (e.op === '&&' || e.op === '||') {
      bool(e.l);
      bool(e.r);
      put(e.op === '&&' ? 0x71 : 0x72);
    } else {
      const a = type(e.l),
        b = type(e.r),
        k = e.op === '/' || a === 'f' || b === 'f' ? 'f' : a === 'i' || b === 'i' ? 'i' : t;
      gen(e.l, k);
      gen(e.r, k);
      put(OP[k][e.op]);
    }
    if (t === 'i' && want === 'f') put(0xb7);
    return t;
  };
  const bool = (e) => {
    const t = type(e);
    if (t === 'f') {
      gen(e, 'f');
      put(0x44, f64(0), 0x62);
    } else gen(e, 'i');
  };
  const assign = (s) => {
    const op = s.op === '=' ? null : s.op[0];
    if (s.set.id) {
      const v = find(s.set.id);
      gen(op ? { op, l: s.set, r: s.r } : s.r, v.t);
      put(0x21, uleb(v.i));
    } else {
      const A = at[s.set.arr],
        o = place(s.set);
      gen(op ? { op, l: s.set, r: s.r } : s.r, wide(A.t));
      put(STORE[A.t], o);
    }
  };
  let depth = 0;
  const loops = [];
  const run = (s) => {
    if (s.block) {
      scopes.push(new Map());
      s.block.forEach(run);
      scopes.pop();
    } else if (s.decl)
      for (const { name, e } of s.decl) {
        if (!e) {
          local(name, 'f');
          continue;
        }
        const t = type(e) === 'i' ? 'i' : 'f';
        gen(e, t);
        put(0x21, uleb(local(name, t).i));
      }
    else if (s.if) {
      const one = s.a.set ? s.a : s.a.block?.length === 1 && s.a.block[0].set ? s.a.block[0] : null;
      if (!s.b && one?.set.id) {
        const v = find(one.set.id),
          op = one.op === '=' ? null : one.op[0];
        gen(op ? { op, l: one.set, r: one.r } : one.r, v.t);
        put(0x20, uleb(v.i));
        bool(s.if);
        put(0x1b, 0x21, uleb(v.i));
        return;
      }
      bool(s.if);
      put(0x04, 0x40);
      depth++;
      run(s.a);
      if (s.b) {
        put(0x05);
        run(s.b);
      }
      put(0x0b);
      depth--;
    } else if (s.for && 'num' in s.to)
      for (let k = 0; k < s.to.num; k++) {
        scopes.push(new Map([[s.for, { is: k }]]));
        run(s.body);
        scopes.pop();
      } // a short loop of known length is written out
    else if (s.for) {
      scopes.push(new Map());
      const v = local(s.for, 'i');
      put(0x41, 0, 0x21, uleb(v.i), 0x02, 0x40, 0x03, 0x40);
      gen({ op: '<', l: { id: s.for }, r: s.to }, 'i');
      put(0x45, 0x0d, 1, 0x02, 0x40);
      depth += 3;
      loops.push(depth);
      run(s.body);
      loops.pop();
      depth -= 3;
      put(0x0b, 0x20, uleb(v.i), 0x41, 1, 0x6a, 0x21, uleb(v.i), 0x0c, 0, 0x0b, 0x0b);
      scopes.pop();
    } else if (s.cont) put(0x0c, uleb(depth - loops.at(-1)));
    else if (s.ret) {
      gen(s.ret, 'f');
      put(0x0f);
    } else assign(s);
  };
  fn.body.forEach(run);
  put(0x44, f64(0), 0x0b);
  const V = { f: 0x7c, i: 0x7f },
    l = types.slice(params),
    body = [...uleb(l.length), ...l.flatMap((t) => [1, V[t]]), ...code];
  return { type: [0x60, ...uleb(params), ...types.slice(0, params).map((t) => V[t]), 1, 0x7c], body: [...uleb(body.length), ...body] };
}
export function translate(src) {
  const F = parse(src),
    B = F.map(build),
    sec = (id, items) => {
      const b = [...uleb(items.length), ...items.flat()];
      return [id, ...uleb(b.length), ...b];
    },
    str = (s) => [...uleb(s.length), ...Buffer.from(s)];
  return new Uint8Array([
    0,
    0x61,
    0x73,
    0x6d,
    1,
    0,
    0,
    0,
    ...sec(
      1,
      B.map((b) => b.type)
    ),
    ...sec(2, [[...str('a'), ...str('m'), 2, 1, ...uleb(PAGES), ...uleb(PAGES)]]),
    ...sec(
      3,
      B.map((_, i) => uleb(i))
    ),
    ...sec(
      7,
      F.map((f, i) => [...str(f.name), 0, ...uleb(i)])
    ),
    ...sec(
      10,
      B.map((b) => b.body)
    ),
  ]);
}
export const written = (src) =>
  `// Made by tools/steel.mjs from sim/steel.mjs: do not edit.\nexport const CODE = '${Buffer.from(translate(src)).toString('base64')}';\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../sim'),
    src = fs.readFileSync(path.join(dir, 'steel.mjs'), 'utf8'),
    out = written(src);
  fs.writeFileSync(path.join(dir, 'steel.wasm.mjs'), out);
  console.log('sim/steel.wasm.mjs', out.length, 'bytes');
  new WebAssembly.Module(translate(src));
}
