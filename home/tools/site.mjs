// node tools/site.mjs <folder> <https://address> : the whole site as plain files for any web server: / the choice of battle, /animality/ and /mechanism/ the two arenas, each with SKILL.md and its command line for agents.
// The files of a page lie in a folder named after their content, so a cache in front never mixes two versions. Mechanism expects its league (server/main.mjs) behind /mechanism/api/.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.join(import.meta.dirname, '..'),
  ALL = path.join(ROOT, '..');
export const DIR = Object.fromEntries(
  [
    ['mechanism', 'mech-arena'],
    ['animality', 'mech-creatures'],
  ].map(([name, old]) => [name, path.join(ALL, fs.existsSync(path.join(ALL, name)) ? name : old)])
);
const files = (d, at = '') =>
  fs
    .readdirSync(path.join(d, at), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((f) => (f.isDirectory() ? files(d, path.join(at, f.name)) : [path.join(at, f.name)]));
function settle(from, out, up) {
  // the files of one page move into their own folder; index.html above it points there. up: links that leave the folder
  const h = createHash('sha256');
  for (const f of files(from)) h.update(f.split(path.sep).join('/')).update(fs.readFileSync(path.join(from, f)));
  const v = h.digest('hex').slice(0, 10),
    page = up
      .reduce((s, a) => s.replaceAll(`href="${a}`, `href="../${a}`), fs.readFileSync(path.join(from, 'index.html'), 'utf8'))
      .replace('<head>', `<head>\n<base href="${v}/">`);
  fs.mkdirSync(out, { recursive: true });
  fs.rmSync(path.join(out, v), { recursive: true, force: true });
  if (!fs.existsSync(path.join(from, 'files.json'))) fs.rmSync(path.join(from, 'index.html'));
  /* a page with files.json is also fetched whole by the command line of its arena */ fs.renameSync(from, path.join(out, v));
  fs.writeFileSync(path.join(out, 'index.html'), page);
  return v;
}
export async function build(out, site) {
  const load = (name, f) => import(pathToFileURL(path.join(DIR[name], 'tools', f))),
    tmp = path.join(out, '.new'),
    was = process.cwd();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const V = {};
  fs.cpSync(path.join(ROOT, 'web'), tmp, { recursive: true });
  V.home = settle(tmp, out, ['animality/', 'mechanism/']);
  process.chdir(DIR.mechanism);
  await (await load('mechanism', 'serve.mjs')).make(DIR.mechanism, tmp, { live: true });
  V.mechanism = settle(tmp, path.join(out, 'mechanism'), ['../']);
  await (await load('mechanism', 'kit.mjs')).kit(DIR.mechanism, path.join(out, 'mechanism'), `${site}/mechanism`);
  process.chdir(DIR.animality);
  await (await load('animality', 'serve.mjs')).make(DIR.animality, tmp, `${site}/animality`, { tools: false });
  V.animality = settle(tmp, path.join(out, 'animality'), ['../']);
  await (
    await load('animality', 'kit.mjs')
  ).kit(DIR.animality, path.join(out, 'animality'), `${site}/animality`, `${site}/animality/${V.animality}`);
  const g = path.join(DIR.animality, 'forge', 'animality-arena.glforge');
  if (fs.existsSync(g)) fs.copyFileSync(g, path.join(out, 'animality', 'animality-arena.glforge'));
  fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /mechanism/api/\n');
  process.chdir(was);
  return V;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out, site] = process.argv.slice(2);
  if (!site) {
    console.error('node tools/site.mjs <folder> <https://address>');
    process.exit(1);
  }
  console.log(JSON.stringify(await build(path.resolve(out), site.replace(/\/$/, ''))));
}
