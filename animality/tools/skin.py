# Cuts the two downloaded spider robots into parts that hang on the joints of our creatures.
# python3 tools/skin.py <robot_spider.glb> <sci_fi_spider_robot.glb> <out folder>; then node tools/skin.mjs <out folder> makes them light enough for the page.
# Frame of a leg part: its joint at the origin, the leg stretched out straight along its own direction (x forward, y left, z up), in metres.
import sys, json, io, os, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import G, parts
from PIL import Image
norm = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
def picture(g, i, mode='RGB'): im = g.j['images'][g.j['textures'][i]['source']]; v = g.j['bufferViews'][im['bufferView']]; o = v.get('byteOffset', 0); return np.asarray(Image.open(io.BytesIO(g.b[o:o+v['byteLength']])).convert(mode).resize((1024, 1024)), float) / 255
class Out:
    def __init__(s): s.list = []
    def add(s, P, N, U, I, layer, link, kind='frame', **more):
        if not len(I): return
        u, inv = np.unique(I.ravel(), return_inverse=True); s.list.append(dict(P=P[u], N=norm(N[u]), U=U[u], I=inv.reshape(-1, 3), layer=layer, link=link, kind=kind, **more))
    def save(s, path, **head):
        head['parts'] = []; blob = b''
        for p in s.list: q = {k: v for k, v in p.items() if k not in 'PNUI'}; q['nv'] = len(p['P']); q['ni'] = len(p['I']) * 3; q['at'] = len(blob); blob += np.concatenate([p['P'], p['N'], p['U']], 1).astype('<f4').tobytes() + p['I'].astype('<u4').tobytes(); head['parts'].append(q)
        open(path + '.json', 'w').write(json.dumps(head)); open(path + '.raw', 'wb').write(blob); print(path, len(s.list), 'parts', sum(len(p['I']) for p in s.list), 'triangles')
def meshes(g, M0): # every primitive in the axes and metres of our creature
    for i, n in enumerate(g.j['nodes']):
        if 'mesh' not in n: continue
        M = M0 @ g.world(i); bone = None; k = i
        while k in g.par: k = g.par[k]; b = g.j['nodes'][k].get('name', ''); bone = bone or (b if b.startswith('Bone') else None)
        for p in g.j['meshes'][n['mesh']]['primitives']:
            a = p['attributes']; I = g.acc(p['indices']).reshape(-1, 3).astype(int); R = M[:3, :3]; P = g.acc(a['POSITION']) @ R.T + M[:3, 3]; N = g.acc(a['NORMAL']) @ np.linalg.inv(R)
            if np.linalg.det(R) < 0: I = I[:, ::-1]
            yield n['name'], bone, p['material'], P, norm(N), g.acc(a['TEXCOORD_0']).astype(float), I
def straight(P, N, J, E, yaw, L): # a bone from J to E, laid along the direction yaw of its leg
    e = E - J; h = np.hypot(e[0], e[1]); e1 = np.array([e[0], e[1], 0]) / h; lat = np.array([-e1[1], e1[0], 0]); f = np.arctan2(e[2], h); u = np.cos(f) * e1 + [0, 0, np.sin(f)]; v = -np.sin(f) * e1 + [0, 0, np.cos(f)]; d = np.array([np.cos(yaw), np.sin(yaw), 0]); n = np.array([-d[1], d[0], 0]); k = L / np.linalg.norm(e); q = P - J
    return np.outer(q @ u * k, d) + np.outer(q @ lat, n) + np.outer(q @ v, [0, 0, 1]), np.outer(N @ u, d) + np.outer(N @ lat, n) + np.outer(N @ v, [0, 0, 1])
def maps(out, name, C, rough, metal, ao, N, mask):
    for k, v in (('c', C), ('m', np.stack([rough, metal, ao], 2)), ('n', np.stack([N[..., 0], N[..., 1], mask], 2))): Image.fromarray((np.clip(v, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/{name}{k}.png')
def surfaces(g, i): # colour, rough, metal, normal of a material
    m = g.j['materials'][i]; q = m['pbrMetallicRoughness']; C = picture(g, q['baseColorTexture']['index']); X = picture(g, q['metallicRoughnessTexture']['index']); N = picture(g, m['normalTexture']['index']) if 'normalTexture' in m else np.full((1024, 1024, 3), .5); return C, X[..., 1] * q.get('roughnessFactor', 1), X[..., 2] * q.get('metallicFactor', 1), N
yellow = lambda C: np.clip((C.max(2) - C.min(2) - .22) / .25, 0, 1)
CELL = lambda k, n=4: ((k % n + .5) / n, (k // n + .5) / n) # flat colours stand in the cells of one picture
def flats(out, name, cells):
    C = np.zeros((1024, 1024, 3)); r = np.ones((1024, 1024)); m = np.zeros((1024, 1024))
    for k, (c, ro, me) in enumerate(cells): y, x = (k // 4) * 256, (k % 4) * 256; C[y:y+256, x:x+256] = c; r[y:y+256, x:x+256] = ro; m[y:y+256, x:x+256] = me
    maps(out, name, C, r, m, np.ones_like(r), np.full((1024, 1024, 3), .5), np.zeros_like(r))

def eight(f, out, D): # "Robot Spider" by rerr_rerr02
    g = G(f); K = D['skin']['scale']; x0, y0 = D['skin']['zero']; M0 = np.array([[-1, 0, 0, x0], [0, 0, 1, 0], [0, 1, 0, -y0], [0, 0, 0, 1]], float); M0[:3] *= K; O = Out(); name = {n.get('name', ''): i for i, n in enumerate(g.j['nodes'])}; J = lambda k: (M0 @ g.world(name[next(q for q in name if q.startswith(k))]))[:3, 3]
    legs = {'l1': (23, 24, 25), 'l2': (20, 21, 22), 'l3': (17, 18, 19), 'l4': (14, 15, 16), 'r1': (2, 3, 4), 'r2': (5, 6, 7), 'r3': (8, 9, 10), 'r4': (11, 12, 13)}; own = {f'Bone.{b:03d}': (l, k) for l, t in legs.items() for k, b in enumerate(t)}; tips = {}; got = list(meshes(g, M0)); report = {}
    for n, b, m, P, N, U, I in got:
        key = b[:8] if b else ''
        if key in own and own[key][1] == 2: l = own[key][0]; q = J(key); d = P[np.linalg.norm(P - q, axis=1).argmax()]; tips[l] = d if l not in tips or np.linalg.norm(d - q) > np.linalg.norm(tips[l] - q) else tips[l]
    pts = {l: [J(f'Bone.{b:03d}') for b in t] + [tips[l]] for l, t in legs.items()}
    for l, p in pts.items(): e = p[3] - p[0]; report[l] = dict(at=p[0].round(3).tolist(), yaw=[round(float(np.degrees(np.arctan2(*(p[k+1] - p[k])[[1, 0]]))), 1) for k in range(3)], up=[round(float(np.degrees(np.arcsin((p[k+1] - p[k])[2] / np.linalg.norm(p[k+1] - p[k])))), 1) for k in range(3)], L=[round(float(np.linalg.norm(p[k+1] - p[k])), 3) for k in range(3)], foot=tips[l].round(3).tolist())
    lay = {0: 0, 1: 1, 6: 0}; cell = {2: 0, 7: 1, 8: 2, 3: 3, 5: 3}
    for n, b, m, P, N, U, I in got:
        key = b[:8] if b else ''; kind = 'light' if m in (3, 4, 5) else 'shell' if m == 1 else 'frame'; layer = lay.get(m, 2)
        if layer == 2: U = np.tile(CELL(cell.get(m, 0)), (len(P), 1))
        if key in own:
            l, k = own[key]; s = 1 if l[0] == 'l' else -1; G0 = D['legs'][int(l[1]) - 1]; yaw = np.radians(G0['yaw']) * s; L = [G0['thigh'], G0['femur'], G0['tibia']][k]; q, w = straight(P, N, pts[l][k], pts[l][k+1], yaw, L); O.add(q, w, U, I, layer, f'{l}.{["thigh", "femur", "tibia"][k]}', kind)
        elif n.startswith('Cylinder.0'): c = (P.min(0) + P.max(0)) / 2; l = min(pts, key=lambda l: np.linalg.norm((pts[l][0] - c)[:2])); O.add(P - pts[l][0], N, U, I, layer, f'{l}.coxa', kind)
        elif n.split('_')[0].endswith('.002') and P[:, 0].min() < -.35 * K / .15: at = np.array(D['limbs'][0]['at']); O.add(P - at, N, U, I, layer, 'abdomen.bulb', kind)
        else: O.add(P, N, U, I, layer, 'body', kind, **({'eye': 1} if m == 4 else {}))
    O.save(out + '/eight', body='eight', credit='"Robot Spider" by rerr_rerr02, CC-BY-4.0, https://sketchfab.com/3d-models/robot-spider-ba5dcaa14d884f3895d3054d0652a3c5')
    for k, i in enumerate((0, 1)): C, r, m, N = surfaces(g, i); maps(out, f'eight{k}', C, r, m, np.ones_like(r), N, yellow(C))
    flats(out, 'eight2', [([.03] * 3, .6, .6), ([.022] * 3, .45, .5), ([.55] * 3, .5, .8), ([.8] * 3, .5, 0)]); return report

def four(f, out, D): # "SCI FI SPIDER ROBOT" by leoxx300
    g = G(f); K = D['skin']['scale']; x0, y0 = D['skin']['zero']; M0 = np.array([[1, 0, 0, -x0], [0, 0, -1, 14.375], [0, 1, 0, -y0], [0, 0, 0, 1]], float); M0[:3] *= K; O = Out(); got = list(meshes(g, M0)); report = {}
    pack = {6: (0, 0), 7: (1, 0), 8: (0, 1), 11: (1, 1)}; lay = {0: 0, 4: 1, 5: 2, 9: 3, 6: 4, 7: 4, 8: 4, 11: 4}; cell = {2: 0, 3: 1, 1: 2, 10: 2}
    for n, b, m, P, N, U, I in got:
        layer = lay.get(m, 5); U = np.tile(CELL(cell[m]), (len(P), 1)) if layer == 5 else (np.clip(U, .002, .998) + pack[m]) / 2 if layer == 4 else U; c = (P.min(0) + P.max(0)) / 2; l = ('l' if c[1] > 0 else 'r') + ('1' if c[0] > 0 else '2'); s = 1 if l[0] == 'l' else -1; i = int(l[1]) - 1; G0 = D['legs'][i]
        if m in (5, 6, 7, 11): # a leg: r runs outwards from its axis, h up, in units of the model
            axis = np.array([(4.81 if i == 0 else -4.81) * K, s * 6.825 * K, 0]); e = np.array([(3.73 if i == 0 else -3.73), s * 8.37, 0]); e /= np.linalg.norm(e); pt = lambda r, h: axis + e * r * K + [0, 0, (h - y0) * K]; elbow, knee, tip = pt(2.2, -1.77), pt(8.3, 2.92), pt(10.0, -4.04); yaw = np.radians(G0['yaw']) * s; d = np.array([np.cos(yaw), np.sin(yaw), 0]); report[l] = dict(at=pt(0, -1.77).round(3).tolist(), yaw=round(float(np.degrees(np.arctan2(e[1], e[0]))), 1), L=[round(2.2 * K, 3), round(float(np.linalg.norm(knee - elbow)), 3), round(float(np.linalg.norm(tip - knee)), 3)], up=[round(float(np.degrees(np.arcsin((b[2] - a[2]) / np.linalg.norm(b - a)))), 1) for a, b in ((elbow, knee), (knee, tip))], foot=tip.round(3).tolist())
            if m == 7: q, w = straight(P, N, pt(0, -1.77), pt(2.2, -1.77), yaw, G0['coxa']); O.add(q, w, U, I, layer, f'{l}.coxa')
            elif m == 6: q, w = straight(P, N, elbow, knee, yaw, G0['femur']); O.add(q, w, U, I, layer, f'{l}.femur')
            elif m == 5: q, w = straight(P, N, knee, tip, yaw, G0['tibia']); O.add(q, w, U, I, layer, f'{l}.tibia', 'shell')
            else: # the hydraulic cylinder between the strut and the truss: two halves that point at each other
                A, B = pt(-.3, 2.68), pt(5.85, 2.68); a0 = straight(A[None], N[:1], pt(0, -1.77), pt(2.2, -1.77), yaw, G0['coxa'])[0][0]; b0 = straight(B[None], N[:1], elbow, knee, yaw, G0['femur'])[0][0]; z = norm(B - A); x = norm(np.cross([0, 0, 1.], z)); y = np.cross(z, x); R = np.stack([x, y, z]); lab = parts(P, I)
                for k in np.unique(lab):
                    T = I[lab == k]; v = P[np.unique(T)]; r = ((v - A) @ z) / K; rod = r.max() > 4.5; Q = (P - (B if rod else A)) @ R.T; W = N @ R.T
                    if rod: Q = Q.copy(); far = Q[:, 2] < Q[np.unique(T), 2].min() + .25 * K; Q[far, 2] -= 2.2 * K
                    O.add(Q, W, U, T, layer, f'{l}.{"femur" if rod else "coxa"}', strut=dict(a=[f'{l}.coxa', a0.tolist()], b=[f'{l}.femur', b0.tolist()], low=not rod))
        elif m in (9, 10): at = np.array(D['limbs'][0]['at']); report['jaw'] = dict(lo=np.minimum(P.min(0), report.get('jaw', {}).get('lo', [9, 9, 9])).round(3).tolist(), hi=np.maximum(P.max(0), report.get('jaw', {}).get('hi', [-9, -9, -9])).round(3).tolist(), hinge=P[P[:, 0] < P[:, 0].min() + .7 * K].mean(0).round(3).tolist() if m == 9 else report.get('jaw', {}).get('hinge')); O.add(P - at, N, U, I, layer, 'jaw.jaw', 'shell')
        else: O.add(P, N, U, I, layer, 'body', 'shell' if m in (0, 4, 8) else 'frame'); report.setdefault('hull', {})[f'{n} {l}'] = [P.min(0).round(3).tolist(), P.max(0).round(3).tolist()]
    O.save(out + '/four', body='four', credit='"SCI FI SPIDER ROBOT" by leoxx300, CC-BY-4.0, https://sketchfab.com/3d-models/sci-fi-spider-robot-b562b06a357d4588a9135eb6e82d3f78')
    for k, i in enumerate((0, 4, 5, 9)): C, r, m, N = surfaces(g, i); maps(out, f'four{k}', C, r, m, np.ones_like(r), N, yellow(C))
    big = [np.zeros((1024, 1024, 3)), np.zeros((1024, 1024)), np.zeros((1024, 1024)), np.zeros((1024, 1024, 3))]
    for i, (a, b) in pack.items():
        for B, q in zip(big, surfaces(g, i)): B[b*512:b*512+512, a*512:a*512+512] = (q[::2, ::2] + q[1::2, ::2] + q[::2, 1::2] + q[1::2, 1::2]) / 4
    maps(out, 'four4', big[0], big[1], big[2], np.ones_like(big[1]), big[3], yellow(big[0])); flats(out, 'four5', [([.04] * 3, .35, .2), ([.02] * 3, .12, 0), ([.05] * 3, .55, .6), ([.5] * 3, .5, .5)]); return report
if __name__ == '__main__':
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'creatures'); os.makedirs(sys.argv[3], exist_ok=True); D = [json.load(open(os.path.join(here, n + '.json'))) for n in ('orb', 'maw')]
    for r in (eight(sys.argv[1], sys.argv[3], D[0]), four(sys.argv[2], sys.argv[3], D[1])):
        for k, v in r.items(): print(k, json.dumps(v))
