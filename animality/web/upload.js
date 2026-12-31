// "Upload your robot": what to send to the agent, the place to drop the finished robot, how a picture becomes its body, and the rules at a glance.
import { LIMIT } from '../sim/design.mjs';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
  site = () => new URL('.', location.href).href.replace(/\/$/, ''),
  CLOUD = 'https://greenlightdash.pro/greenlight-cloud/';
export const words =
  () => `Build a new fighting robot for the Animality arena. It can be any animal, real or imagined, with legs or without. Surprise me.

First ask me how to make its 3D model, and wait for my answer:
1. You model and texture it yourself.
2. You use a model from my computer.
3. GreenLight Cloud makes a picture, I approve it, then the picture becomes a 3D model.

Then read ${site()}/SKILL.md. It holds the rules and the tools; the body, the moves and the tactics are up to you. Let the robot fight Orb and Maw, make it better, and measure its speed. Show it to me before you pack it.`;
const STEPS = [
  ['step1', 'A picture of a robot', 'Your agent makes a picture'],
  ['step2', 'Its 3D model', 'You approve it, then it becomes a 3D model'],
  ['step3', 'The model cut at its joints', 'The agent puts it on its joints'],
];
export function uploadView({ el, pick }) {
  let told = null;
  const show = (o = {}) => {
    const box = el();
    box.classList.add('entry');
    const row = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`;
    if (o.busy) {
      if (!box.querySelector('.busy')) box.innerHTML = '<div class="busy" role="status"><h2></h2><div class="work"><i></i></div></div>';
      box.querySelector('h2').textContent = o.busy;
      box.querySelector('.work i').style.transform = `scaleX(${(o.k ?? 0).toFixed(3)})`;
      return;
    }
    box.innerHTML = `${o.bad ? `<div class="refused"><h2>${esc(o.name || 'This file')} may not enter yet</h2><ul class="errors">${o.bad.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><button data-copy="bad">Copy for your agent</button></div>` : ''}
<section class="ask"><h2><i>1</i>Send this to your AI agent</h2><p class="prompt">${esc(words())}</p><div class="row"><button class="main" data-copy="ask">Copy for your agent</button><a class="link" href="${site()}/SKILL.md" target="_blank" rel="noopener">Rules and guide</a></div></section>
<section class="enter"><h2><i>2</i>Bring the finished robot</h2><div class="drop"><button data-pick>Choose the robot</button><span class="mouse">or drop it here</span></div></section>
<section class="cloud"><h2>Picture to 3D model with GreenLight Cloud</h2><ol class="steps">${STEPS.map(([f, alt, t]) => `<li><img src="img/${f}.webp" alt="${alt}" width="320" height="240"><span>${t}</span></li>`).join('')}</ol><div class="row"><a class="main" href="${CLOUD}" target="_blank" rel="noopener">Connect GreenLight Cloud</a></div></section>
<section class="rules"><h2>Rules</h2><dl>${row('Animal', 'Any, real or imagined')}${row('Weight', `Up to ${LIMIT.mass} kg`)}${row('Body', 'Could be built for real')}${row('Speed', 'Runs in real time, also on phones')}${row('Weapons', 'Cold, part of the body')}</dl><div class="row"><a class="link" href="CREDITS.md" target="_blank" rel="noopener">Credits for the models</a></div></section>`;
    told = o.bad
      ? `${o.name || 'The robot'} may not enter the Animality arena yet:\n${o.bad.map((x) => `- ${x}`).join('\n')}\nThe rules: ${site()}/SKILL.md`
      : null;
    if (o.bad) box.scrollTop = 0;
    box.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.pick !== undefined) pick();
      if (b.dataset.copy) {
        const t = b.dataset.copy === 'bad' ? told : words();
        try {
          await navigator.clipboard.writeText(t);
        } catch {
          const a = Object.assign(document.createElement('textarea'), { value: t });
          document.body.append(a);
          a.select();
          document.execCommand('copy');
          a.remove();
        }
        b.textContent = 'Copied';
        setTimeout(() => {
          b.textContent = 'Copy for your agent';
        }, 1600);
      }
    };
  };
  return show;
}
