// Runs before everything else: shows how far the arena has come while the program is fetched, then starts it.
const box = document.querySelector('#load'),
  files = JSON.parse(document.documentElement.dataset.files ?? '[]'),
  all = files.reduce((s, f) => s + f[1], 0) || 1;
let got = 0;
window.loading = (k) => {
  box.style.setProperty('--k', k);
  box.setAttribute('aria-valuenow', Math.round(k * 100));
  if (k >= 1) {
    box.classList.add('done');
    setTimeout(() => box.remove(), 900);
  }
};
let held = '';
window.loadingFailed = (text) => {
  held = text;
  const p = document.querySelector('#fail');
  if (p) {
    p.textContent = text;
    p.hidden = !text;
  }
};
if (new URLSearchParams(location.search).has('job')) {
  const beat = () => {
    if (!window.jobBegun)
      fetch(`alive?t=${encodeURIComponent(held)}`).then(
        () => setTimeout(beat, 4000),
        () => {}
      );
  };
  beat();
} // opened by the kit: it hears that the page is alive until the job begins
try {
  // a connection that breaks off (a phone between two networks) is tried again, three times at most
  const load = async (f, n = 0) => {
    let mine = 0;
    try {
      const r = await fetch(f);
      if (!r.ok) throw new Error(`${f}: ${r.status}`);
      const read = r.body.getReader();
      for (;;) {
        const { done, value } = await read.read();
        if (done) return;
        got += value.length;
        mine += value.length;
        window.loading(0.55 * Math.min(1, got / all));
      }
    } catch (e) {
      got -= mine;
      if (n > 2) throw e;
      await new Promise((k) => setTimeout(k, 500 * 2 ** n));
      return load(f, n + 1);
    }
  };
  await Promise.all(files.map(([f]) => load(f)));
  await import(new URL('app.js', import.meta.url));
} catch (e) {
  console.warn(e);
  window.loadingFailed('The arena could not be loaded. Check the connection and open the page again.');
}
