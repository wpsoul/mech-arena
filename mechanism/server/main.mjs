// The league on a web server: node server/main.mjs. The page itself is plain files (home/tools/site.mjs); the web server in front passes /mechanism/api/ here.
// ARENA_DATA folder for robots and results · ARENA_SOCKET a socket file to answer on (then the service needs no network at all), else ARENA_PORT 8791 · ARENA_THREADS fights at a time · ARENA_IP name of the header that holds the visitor's address
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { League } from './league.mjs';
import { api, listen } from './http.mjs';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  E = process.env,
  log = (s) => console.log(new Date().toISOString().slice(0, 19), s);
const league = await new League({
    root,
    data: path.resolve(E.ARENA_DATA ?? path.join(root, 'data')),
    threads: +(E.ARENA_THREADS ?? 2),
    log,
  }).start(),
  port = E.ARENA_SOCKET ?? +(E.ARENA_PORT ?? 8791),
  answer = api(league, { header: E.ARENA_IP?.toLowerCase() ?? null });
if (E.ARENA_SOCKET) fs.rmSync(E.ARENA_SOCKET, { force: true });
const s = await listen(async (q, r) => {
  if (!(await answer(q, r))) {
    r.writeHead(404);
    r.end();
  }
}, port);
log(`listening on ${port}, ${league.active.length} robots, ${league.fights.length} fights`);
for (const k of ['SIGTERM', 'SIGINT'])
  process.on(k, async () => {
    s.close();
    await league.close();
    process.exit(0);
  });
