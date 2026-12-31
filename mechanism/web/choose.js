// Before the fight: every robot of the arena, for the red corner and for the blue one. To choose one is to look at it (visit.js); Fight begins, at once. The same file serves every battle of the site.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const tiles = (list) =>
  list
    .map(
      (r) =>
        `<button data-pick="${esc(r.id)}" aria-label="${esc(r.name)}">${r.picture ? `<img src="${esc(r.picture)}" alt="" width="320" height="240" draggable="false">` : '<i></i>'}<span>${esc(r.name)}</span></button>`
    )
    .join(''); // list: [{ id, name, picture }]
export class Choose {
  constructor(box, { pick, fight }) {
    // pick(side, id) may take a while: a model is fetched
    this.box = box;
    this.pick = pick;
    this.soon = [null, null];
    this.turn = 0;
    box.innerHTML =
      '<div class="pick a" role="group" aria-label="Red robot"></div><button class="main go">Fight</button><div class="pick b" role="group" aria-label="Blue robot"></div>';
    const [a, go, b] = box.children;
    this.rows = [a, b];
    this.go = go;
    this.queue = Promise.resolve();
    go.onclick = () => {
      const n = this.turn;
      this.queue.then(() => n === this.turn && fight());
    };
    /* pressed while a robot is still on its way: as soon as it stands there */ this.rows.forEach((row, side) => {
      row.onclick = (e) => {
        const id = e.target.closest('button')?.dataset.pick;
        if (id !== undefined) this.take(side, id);
      };
    });
  }
  get busy() {
    return this.soon.some((x) => x !== null);
  }
  take(side, id) {
    // the last choice counts when somebody is quick
    const n = ++this.turn;
    this.soon = this.soon.map((x, i) => (i === side ? id : x));
    this.mark();
    return (this.queue = this.queue
      .then(() => (n === this.turn ? this.pick(side, id) : null))
      .catch((x) => console.warn(x))
      .then(() => {
        if (n === this.turn) {
          this.soon = [null, null];
          this.mark();
        }
      }));
  }
  draw(list, now) {
    // now: the robots that stand in the arena
    const key = JSON.stringify(list.map((r) => [r.id, r.name, r.picture?.length]));
    this.now = now;
    if (key !== this.key) {
      this.key = key;
      for (const row of this.rows) row.innerHTML = tiles(list);
    }
    this.mark();
  }
  mark() {
    this.rows.forEach((row, side) => {
      const now = this.soon[side] ?? this.now?.[side];
      for (const b of row.children) {
        const on = b.dataset.pick === now;
        if (b.getAttribute('aria-pressed') !== String(on)) {
          b.setAttribute('aria-pressed', on);
          const x = b.offsetLeft - row.offsetLeft;
          if (on && (x < row.scrollLeft || x + b.offsetWidth > row.scrollLeft + row.clientWidth))
            row.scrollLeft = x - (row.clientWidth - b.offsetWidth) / 2;
        }
        b.classList.toggle('busy', b.dataset.pick === this.soon[side]);
      }
    });
  }
}
// Slow motion at the big moments and at the end: off until the viewer turns it on; the choice holds in every battle.
const KEEP = 'mech-arena.slowmo';
let on = false;
try {
  on = localStorage.getItem(KEEP) === '1';
} catch {
  /* a private window: it is off again next time */
}
export const slow = {
  get on() {
    return on;
  },
  button(b, then) {
    const show = () => b.setAttribute('aria-pressed', on);
    show();
    b.onclick = () => {
      on = !on;
      try {
        localStorage.setItem(KEEP, on ? '1' : '0');
      } catch {
        /* see above */
      }
      show();
      then?.(on);
    };
  },
};
