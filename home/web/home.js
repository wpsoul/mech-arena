// The films play while they can be seen; a visitor who asked for less motion keeps the still pictures.
const films = [...document.querySelectorAll('main video')],
  still = matchMedia('(prefers-reduced-motion: reduce)');
// upright panels on a computer, low and wide ones on a phone held upright: a film for each
const wide = matchMedia('(max-width: 860px) and (orientation: portrait)'),
  pick = () => {
    for (const v of films) {
      const n = `media/${v.dataset.name}${wide.matches ? '-wide' : ''}`;
      if (v.dataset.src === n) continue;
      v.dataset.src = n;
      v.poster = `${n}.webp`;
      v.src = `${n}.mp4`;
    }
    run();
  };
const run = () => {
  for (const v of films)
    if (document.hidden || still.matches) v.pause();
    else v.play().catch(() => {});
};
addEventListener('load', pick);
wide.addEventListener('change', pick);
addEventListener('pageshow', run);
document.addEventListener('visibilitychange', run);
still.addEventListener('change', run);
const b = document.querySelector('#upload'),
  k = document.querySelector('#kinds'),
  show = (on) => {
    k.hidden = !on;
    b.setAttribute('aria-expanded', on);
    if (on) k.querySelector('a').focus({ preventScroll: true });
  };
b.onclick = () => show(k.hidden);
addEventListener('pointerdown', (e) => {
  if (!k.hidden && !e.target.closest('#send')) show(false);
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !k.hidden) {
    show(false);
    b.focus();
  }
});
