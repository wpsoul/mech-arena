# python3 tools/sheet.py fight.json out.png t0 t1 count [yaw]: a contact sheet of the simulation, drawn from the shapes that really touch
import json, sys, math; from PIL import Image, ImageDraw
F, out, t0, t1, n = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5]); yaw = float(sys.argv[6]) if len(sys.argv) > 6 else 0.6
d = json.load(open(F)); shapes = [{s['uid']: s['shapes'] for s in b} for b in d['shapes']]
def mul(R, v): return [R[k] * v[0] + R[3 + k] * v[1] + R[6 + k] * v[2] for k in range(3)]
def hinge(R, x, q):
  c, s = math.cos(q), math.sin(q); u = 1 - c; M = [u*x[0]*x[0]+c, u*x[0]*x[1]+s*x[2], u*x[0]*x[2]-s*x[1], u*x[0]*x[1]-s*x[2], u*x[1]*x[1]+c, u*x[1]*x[2]+s*x[0], u*x[0]*x[2]+s*x[1], u*x[1]*x[2]-s*x[0], u*x[2]*x[2]+c]
  return [v for m in range(3) for v in mul(R, M[3*m:3*m+3])]
W, H = 480, 360; cols = 4; rows = math.ceil(n / cols); sheet = Image.new('RGB', (W * cols, H * rows), '#0c0d10')
for i in range(n):
  t = t0 + (t1 - t0) * i / max(1, n - 1); k = min(len(d['frames']) - 1, round(t * 100)); fr = d['frames'][k]; bodies = [b for b in d['bodies'] if b['t'] <= t + 0.011][-1]['list']; o = 0; items = []; mids = []
  for b in bodies:
    p = fr[o:o+3]; x, y, z, w = fr[o+3:o+7]; o += 7; Rs = [[1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w), 2*(x*y-z*w), 1-2*(x*x+z*z), 2*(y*z+x*w), 2*(x*z+y*w), 2*(y*z-x*w), 1-2*(x*x+y*y)]]; Ps = [p]
    for l in b['links'][1:]:
      q = fr[o]; o += 1; a = mul(Rs[l['parent']], l['at']); Ps.append([Ps[l['parent']][j] + a[j] for j in range(3)]); Rs.append(hinge(Rs[l['parent']], l['axis'], q))
    if not b['limb']: mids.append(p)
    for l, R, P in zip(b['links'], Rs, Ps):
      for s in shapes[b['team']].get(l.get('of') or l['uid'], []):
        at = lambda v: [P[j] + mul(R, v)[j] for j in range(3)]
        if s['k'] == 'cap':
          A, B = s['a'], s['b']
          if l.get('cut') and s['id'] == 0:
            L = math.dist(A, B); f0, f1 = l['cut'][0] / L, l['cut'][1] / L; C = [A[j] + (B[j] - A[j]) * f0 for j in range(3)]; E = [A[j] + (B[j] - A[j]) * f1 for j in range(3)]; off = C if l.get('of') else [0, 0, 0]; A = [C[j] - off[j] for j in range(3)]; B = [E[j] - off[j] for j in range(3)]
          elif l.get('cut'): continue
          items.append(('c', at(A), at(B), (s['r0'] + s['r1']) / 2, b['team'], s.get('tool')))
        else:
          pts = []
          for a in range(0, 360, 20):
            for e in (-60, -30, 0, 30, 60):
              dx, dy, dz = math.cos(math.radians(a)) * math.cos(math.radians(e)), math.sin(math.radians(a)) * math.cos(math.radians(e)), math.sin(math.radians(e)); r = 1 / math.sqrt(s['sq'] * math.sqrt(dx**4 + dy**4 + dz**4) + 1 - s['sq']); X, Y, Z = dx * r, dy * r, dz * r; pts.append(at([s['at'][0] + s['a'] * X, s['at'][1] + s['b'] * (1 + s['ky'] * X) * Y, s['at'][2] + s['arch'] * X * X + (s['up'] if Z > 0 else s['down']) * (1 + s['kz'] * X) * Z]))
          items.append(('s', pts, None, 0, b['team'], None))
  c = [sum(m[j] for m in mids) / len(mids) for j in range(3)]; cy, sy = math.cos(yaw), math.sin(yaw); el = 0.38; ce, se = math.cos(el), math.sin(el); S = 150
  def pr(v): x, y, z = v[0] - c[0], v[1] - c[1], v[2] - 0.45; a = -sy * x + cy * y; b = cy * x + sy * y; return (W / 2 + a * S, H * 0.55 - (z * ce - b * se * -1 * -1) * S, b * ce + z * se)
  im = Image.new('RGB', (W, H), '#16181d'); D = ImageDraw.Draw(im)
  for g in range(-6, 7):
    for a, b in ((( g, -6, 0), (g, 6, 0)), ((-6, g, 0), (6, g, 0))): D.line([pr(a)[:2], pr(b)[:2]], fill='#23262d')
  def depth(it): return pr(it[1])[2] if it[0] == 'c' else sum(pr(p)[2] for p in it[1]) / len(it[1])
  for it in sorted(items, key=depth, reverse=False):
    col = [(150, 158, 175), (214, 160, 66)][it[4]]
    if it[0] == 's':
      q = sorted(set((round(pr(p)[0], 1), round(pr(p)[1], 1)) for p in it[1]))
      def half(z):
        h = []
        for p in z:
          while len(h) > 1 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1]) - (h[-1][1]-h[-2][1])*(p[0]-h[-2][0]) <= 0: h.pop()
          h.append(p)
        return h[:-1]
      D.polygon(half(q) + half(q[::-1]), fill=tuple(v // 2 for v in col), outline=col)
    else:
      a, b = pr(it[1]), pr(it[2]); f = '#ff4a30' if it[5] in ('spike', 'blade') else col; D.line([a[:2], b[:2]], fill=f, width=max(2, int(it[3] * 2 * S)))
  D.text((8, 8), f'{t:.2f}', fill='white'); sheet.paste(im, ((i % cols) * W, (i // cols) * H))
sheet.save(out)
