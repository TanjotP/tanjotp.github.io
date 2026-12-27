// A camera moves through a space of nodes
// Scrolling travels the main path, branches pan the camera sideways into their own cluster
const K = 1.4; // depth travelled per pixel scrolled
const P = 820; // perspective distance in px, lower makes near and far differ more
const FOCUS = 200; // how far in front of an item the camera stops on click
const SIDE_FOCUS = 600; // side clusters are wider, so stop further back
const LEAD = 320; // scroll room before and after a branch, scrolling into it leaves the branch
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const space = document.querySelector('.space');
const track = document.querySelector('.track');
const depth = document.querySelector('.depth');
const canvas = document.querySelector('.links');
const ctx = canvas.getContext('2d');
const navButtons = [...document.querySelectorAll('[data-go]')];
const hudItems = [...document.querySelectorAll('.hud__item')];
const contact = document.querySelector('[data-contact]');

const num = (el, k) => parseFloat(el.style.getPropertyValue(k)) || 0;

// Notes become cards in the notes branch
(function buildNotes() {
  const notes = window.NOTES || [];
  const list = notes.length
    ? notes
    : [{ date: '', title: 'First notes soon', blurb: 'Thoughts on building, movement and figuring things out.', url: window.SUBSTACK || '' }];
  list.forEach((n, i) => {
    const card = document.createElement(n.url ? 'a' : 'div');
    card.className = 'n n--note';
    card.dataset.side = 'notes';
    if (i > 0) card.dataset.link = `note-${i - 1}`;
    card.dataset.id = `note-${i}`;
    card.style.cssText = `--x:${i % 2 ? 14 : -14};--y:${i % 2 ? 4 : -4};--z:${500 + i * 450}`;
    if (n.url) {
      card.href = n.url;
      card.target = '_blank';
      card.rel = 'noopener';
    }
    card.innerHTML = `${n.date ? `<span class="k">${n.date}</span>` : ''}<span class="note__title"></span><span class="note__blurb"></span>`;
    card.querySelector('.note__title').textContent = n.title;
    card.querySelector('.note__blurb').textContent = n.blurb || '';
    space.appendChild(card);
  });
  if (window.SUBSTACK) {
    const hud = document.querySelector('[data-sec="side:notes"] h2');
    const a = document.createElement('p');
    a.className = 'k';
    a.innerHTML = `<a href="${encodeURI(window.SUBSTACK)}" target="_blank" rel="noopener">Substack ↗</a>`;
    hud.after(a);
  }
})();

// Branches and where their clusters sit
const sides = {};
document.querySelectorAll('[data-open]').forEach((el) => {
  sides[el.dataset.open] = { branch: el, ox: parseFloat(el.dataset.ox), oz: num(el, '--z'), len: 0 };
});

// Dust in the void, along the path and around each cluster
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function dust(count, ox, z0, z1, side) {
  for (let i = 0; i < count; i++) {
    const d = document.createElement('span');
    d.className = 'dot';
    if (side) d.dataset.side = side;
    d.style.setProperty('--x', (rand() * 140 - 70).toFixed(1));
    d.style.setProperty('--y', (rand() * 110 - 55).toFixed(1));
    d.style.setProperty('--z', (z0 + rand() * (z1 - z0)).toFixed(0));
    space.appendChild(d);
  }
}
dust(130, 0, -200, num(contact, '--z') + 800);
Object.entries(sides).forEach(([name]) => dust(50, 0, -200, 3600, name));

const items = [...document.querySelectorAll('.n, .dot')].map((el) => ({
  el,
  ux: num(el, '--x'),
  uy: num(el, '--y'),
  uz: num(el, '--z'),
  side: el.dataset.side || null,
  id: el.dataset.id || null,
  link: el.dataset.link || null,
  dot: el.classList.contains('dot'),
  label: !el.querySelector('img, video'),
  near: el.hasAttribute('data-near'),
  video: el.querySelector('video'),
  cap: el.querySelector('.cap'),
  x: 0,
  y: 0,
  z: 0,
  o: 0,
  px: 0,
  py: 0,
  front: false,
}));
const itemOf = (el) => items.find((it) => it.el === el);
items.forEach((it) => {
  it.z = it.side ? sides[it.side].oz + it.uz : it.uz;
  // Branch length runs to where the camera rests on its last node
  if (it.side && !it.dot) sides[it.side].len = Math.max(sides[it.side].len, it.uz - (it.label ? 300 : SIDE_FOCUS));
});
Object.values(sides).forEach((s) => (s.branchItem = itemOf(s.branch)));
const contactItem = itemOf(contact);

const mainNodes = items.filter((it) => !it.dot && !it.side).sort((a, b) => a.z - b.z);
const sideNodes = (name) => items.filter((it) => !it.dot && it.side === name).sort((a, b) => a.z - b.z);

// Lines between nodes: the main path in order, each branch to its cluster, and each cluster to its hubs
const edges = [];
for (let i = 1; i < mainNodes.length; i++) edges.push([mainNodes[i - 1], mainNodes[i]]);
Object.entries(sides).forEach(([name, s]) => {
  const nodes = sideNodes(name);
  const first = nodes[0];
  if (first) edges.push([s.branchItem, first]);
  nodes.forEach((n) => {
    if (!n.link) return;
    const parent = nodes.find((p) => p.id === n.link);
    if (parent) edges.push([parent, n]);
  });
});

// Paint order is fixed far to near, so closer items always sit on top
[...items].sort((a, b) => b.z - a.z).forEach((it) => space.appendChild(it.el));

let mode = null; // null on the main path, or the open branch's name
let mainScroll = 0;
let maxCam = contactItem.z - 150;
let starts = [];
let last = '';

const viewOf = (it) => it.z - (it.side ? (it.label ? 300 : SIDE_FOCUS) : it.label ? 150 : FOCUS);

function sectionStarts() {
  const list = [{ sec: 'start', z: -Infinity }];
  document.querySelectorAll('[data-sec-start]').forEach((el) => {
    list.push({ sec: el.dataset.secStart, z: itemOf(el).z - 900 });
  });
  return list.sort((a, b) => a.z - b.z);
}

let phone = false;

function layout() {
  phone = window.innerWidth <= 760;
  const vw = window.innerWidth / 100;
  const vh = window.innerHeight / 100;
  const sx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sx')) || 1;
  // Narrow screens have little room sideways, so text on the path spreads vertically instead
  const sy = sx < 1 ? 2.4 : 1;
  for (const it of items) {
    const ox = it.side ? sides[it.side].ox * vw : 0;
    const scaleX = it.dot || it.side ? 1 : sx;
    it.x = ox + it.ux * scaleX * vw;
    it.y = it.uy * (it.label && !it.dot && !it.side ? sy : 1) * vh;
    // Side by side text that would collide on a phone gets its own spot
    const alt = phone && it.el.dataset.phone;
    if (alt) {
      const [px, py] = alt.split(',').map(Number);
      it.x = ox + px * vw;
      it.y = py * vh;
    }
  }
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  starts = sectionStarts();
  const span = mode ? LEAD * 2 + sideSpan(mode) / K : maxCam / K;
  track.style.height = `${span + window.innerHeight}px`;
  last = '';
}

const sideSpan = (name) => Math.max(0, sides[name].len);
const camTarget = () => (mode ? sides[mode].oz + (window.scrollY - LEAD) * K : window.scrollY * K);
const camXTarget = () => (mode ? (sides[mode].ox * window.innerWidth) / 100 : 0);

// Jumps the scroll position and lets the camera glide there with a soft settle
let settling = false;
let expectY = -1;

function flyTo(z) {
  const top = mode ? LEAD + Math.max(0, z - sides[mode].oz) / K : Math.max(0, z) / K;
  settling = true;
  expectY = Math.round(top);
  window.scrollTo({ top, behavior: 'auto' });
}

let openedAt = 0;

function openBranch(name) {
  if (mode === name) return;
  if (!mode) mainScroll = window.scrollY;
  mode = name;
  openedAt = performance.now();
  layout();
  window.scrollTo({ top: LEAD, behavior: 'auto' });
}

// Leaving forward resumes the path just past the branch, leaving backward returns to where it was opened
function closeBranch(forward = false) {
  if (!mode) return;
  const branch = sides[mode].branchItem;
  mode = null;
  layout();
  const top = forward ? Math.max(mainScroll, (branch.z + 350) / K) : mainScroll;
  window.scrollTo({ top, behavior: 'auto' });
}

window.addEventListener('scroll', () => {
  if (!mode || performance.now() - openedAt < 700) return;
  const end = LEAD + sideSpan(mode) / K;
  if (window.scrollY < LEAD - 220) closeBranch(false);
  else if (window.scrollY > end + 220) closeBranch(true);
}, { passive: true });

const sky = document.querySelector('.sky');
// On a fresh load at the top the camera starts pulled back and glides in
const landing = document.documentElement.classList.contains('is-landing') && window.scrollY < 10;
let cam = camTarget() - (landing ? 700 : 0);
let camX = 0;
let cx = 0;
let cy = 0;
let tcx = 0;
let tcy = 0;
let currentSec = '';
let vz = 0;
let vx = 0;
let fov = P;
let prevT = performance.now();

// Damped spring, stiffness k and damping ratio zeta, so motion keeps its speed between scroll and snap
function spring(pos, vel, target, k, zeta, dt) {
  vel += (k * (target - pos) - 2 * zeta * Math.sqrt(k) * vel) * dt;
  return [pos + vel * dt, vel];
}

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - prevT) / 1000);
  prevT = now;
  const tz = camTarget();
  const tx = camXTarget();
  if (reduce) {
    cam = tz;
    camX = tx;
  } else {
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      [cam, vz] = settling ? spring(cam, vz, tz, 42, 0.8, h) : spring(cam, vz, tz, 55, 1, h);
      [camX, vx] = spring(camX, vx, tx, 26, 0.95, h);
    }
  }
  if (Math.abs(tz - cam) < 0.05 && Math.abs(vz) < 0.5) { cam = tz; vz = 0; }
  if (Math.abs(tx - camX) < 0.05 && Math.abs(vx) < 0.5) { camX = tx; vx = 0; }
  const k = 1 - Math.exp(-dt * 4);
  cx += (tcx - cx) * k;
  cy += (tcy - cy) * k;
  // Perspective widens a little with speed so moving feels like flying
  fov = reduce ? P : P * (1 - Math.min(0.16, Math.abs(vz) / 16000));
  // Sky drifts from blue to peach as you go deeper
  sky.style.setProperty('--p', Math.min(1, Math.max(0, cam / maxCam)).toFixed(4));

  const key = `${cam.toFixed(1)}|${camX.toFixed(1)}|${cx.toFixed(2)}|${cy.toFixed(2)}|${fov.toFixed(1)}`;
  if (key !== last) {
    last = key;
    const W = window.innerWidth;
    // Images rest at FOCUS and labels a little closer, side clusters further back
    const focal = mode ? 360 : Math.min((FOCUS + 150) / 2, Math.max(0, cam)); // the title sits at z 0
    const dead = mode ? 170 : 90;

    for (const it of items) {
      const eff = cam - it.z; // 0 is the screen plane, negative is ahead
      const sc = fov / (fov - eff);
      it.front = eff < fov - 40;
      it.px = (it.x - camX - cx) * sc;
      it.py = (it.y - cy) * sc;
      // Text appears later than images so words never stack up in the distance
      // On phones the next thing stays dim until you reach it
      // Long text only shows up close so it never sits over the title
      const far = it.near ? (eff + 700) / 300 : it.label && !it.dot
        ? (phone ? (eff + 950) / 400 : (eff + 1300) / 500)
        : (phone ? (eff + 1250) / 500 : (eff + 1900) / 800);
      let o = Math.max(0, Math.min(1, 1 - eff / 240, far));
      if (Math.abs(it.px) > W * 1.6) o = 0;
      if (it.dot) o *= 0.45;
      const vis = o;
      // Depth of field, sharp where the camera rests and softer and dimmer away from it
      if (!it.dot && !reduce) {
        const d = Math.max(0, Math.abs(eff + focal) - dead);
        o *= 1 - Math.min(0.35, d / 1600);
        const b = Math.min(3.5, d / 200);
        const f = b < 0.3 ? '' : `blur(${b.toFixed(1)}px)`;
        if (f !== it.blur) { it.el.style.filter = f; it.blur = f; }
      }
      it.o = o;
      const hidden = o < 0.01;
      it.el.style.opacity = o.toFixed(3);
      it.el.classList.toggle('is-hidden', hidden);
      it.el.style.pointerEvents = vis > 0.5 ? '' : 'none';
      // Captions only show on the image in front of you
      if (it.cap) it.cap.style.opacity = Math.max(0, 1 - Math.abs(eff + FOCUS) / 380).toFixed(3);
      if (!hidden) {
        it.el.style.transform = `translate(${it.px.toFixed(1)}px, ${it.py.toFixed(1)}px) scale(${sc.toFixed(4)}) translate(-50%, -50%)`;
      }
      if (it.video) {
        const run = !hidden && eff > -1900;
        if (run && it.video.paused) it.video.play().catch(() => {});
        if (!run && !it.video.paused) it.video.pause();
      }
    }

    drawEdges();
    depth.textContent = `${mode ? 'x' : 'z'} ${String(Math.max(0, Math.round(mode ? camX : cam))).padStart(5, '0')}`;

    let sec = 'start';
    if (mode) sec = `side:${mode}`;
    else for (const s of starts) if (cam >= s.z) sec = s.sec;
    if (sec !== currentSec) {
      currentSec = sec;
      hudItems.forEach((h) => {
        const on = h.dataset.sec === sec;
        h.classList.toggle('is-on', on);
        h.inert = !on;
      });
      const navSec = mode === 'internships' ? 'mobile' : mode === 'notes' ? 'notes' : sec;
      navButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.go === navSec));
    }
  }
  requestAnimationFrame(frame);
}

function drawEdges() {
  const d = devicePixelRatio;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const ox = window.innerWidth / 2;
  const oy = window.innerHeight / 2;
  ctx.lineWidth = 1;
  for (const [a, b] of edges) {
    if (!a.front || !b.front) continue;
    const alpha = 0.22 * Math.max(Math.min(a.o, b.o), 0.35 * Math.max(a.o, b.o));
    if (alpha < 0.01) continue;
    ctx.strokeStyle = `rgba(38, 42, 82, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(ox + a.px, oy + a.py);
    ctx.lineTo(ox + b.px, oy + b.py);
    ctx.stroke();
  }
}

// Resting spots, one per node, with close ones merged
function stops() {
  const pool = mode ? sideNodes(mode) : mainNodes;
  const lo = mode ? sides[mode].oz : 0;
  const hi = mode ? sides[mode].oz + sideSpan(mode) : maxCam;
  const raw = pool.map((it) => Math.min(hi, Math.max(lo, viewOf(it)))).sort((a, b) => a - b);
  const out = [];
  for (const v of raw) {
    if (out.length && v - out[out.length - 1] < 250) out[out.length - 1] = v;
    else out.push(v);
  }
  return out;
}

// Once scrolling settles, glide on to the next stop in the direction you were going
let snapTimer = 0;
let snapLock = 0;
let lastY = window.scrollY;
let dir = 0;
let touching = false;

function snap() {
  if (touching || performance.now() < snapLock) return;
  const here = camTarget();
  const list = stops();
  const ahead = dir >= 0 ? list.find((v) => v > here + 1) : [...list].reverse().find((v) => v < here - 1);
  const behind = dir >= 0 ? [...list].reverse().find((v) => v <= here + 1) : list.find((v) => v >= here - 1);
  const to = behind !== undefined && (Math.abs(here - behind) < 50 || ahead === undefined) ? behind : ahead;
  if (to !== undefined && Math.abs(to - here) > 2) flyTo(to);
}

window.addEventListener('scroll', () => {
  const y = window.scrollY;
  // Any scroll that we did not start hands the camera back to the user
  if (Math.abs(y - expectY) > 2) { settling = false; expectY = -1; }
  if (y !== lastY) dir = Math.sign(y - lastY);
  lastY = y;
  clearTimeout(snapTimer);
  snapTimer = setTimeout(snap, 140);
}, { passive: true });

window.addEventListener('touchstart', () => { touching = true; }, { passive: true });
window.addEventListener('touchend', () => {
  touching = false;
  clearTimeout(snapTimer);
  snapTimer = setTimeout(snap, 160);
}, { passive: true });

// Click an image or screen to fly up to it
items.forEach((it) => {
  if (it.dot || it.label) return;
  it.el.addEventListener('click', () => {
    if (it.side && it.side !== mode) return;
    flyTo(viewOf(it));
    snapLock = performance.now() + 400;
  });
});

Object.entries(sides).forEach(([name, s]) => {
  s.branch.querySelector('button').addEventListener('click', () => openBranch(name));
});

navButtons.forEach((b) =>
  b.addEventListener('click', () => {
    closeBranch(false);
    const el = document.querySelector(`[data-sec-start="${b.dataset.go}"]`);
    flyTo(viewOf(itemOf(el)));
  })
);

// Arrow keys step from node to node, Escape leaves a branch
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return closeBranch(false);
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const here = camTarget();
  const views = stops();
  const next = e.key === 'ArrowRight'
    ? views.find((v) => v > here + 5)
    : [...views].reverse().find((v) => v < here - 5);
  if (next !== undefined) flyTo(next);
});

// Camera drifts with the pointer so near and far layers separate
if (!reduce) {
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tcx = (e.clientX / window.innerWidth - 0.5) * 80;
    tcy = (e.clientY / window.innerHeight - 0.5) * 50;
  });
}

// On load the name flicks through typefaces, each scaled to the same width, then settles
const title = document.querySelector('.n--title h1');
const FACES = [
  { f: 'Fraunces', w: 350, v: '"SOFT" 50, "opsz" 144' },
  { f: 'Newsreader', w: 400 },
  { f: 'Bricolage Grotesque', w: 500 },
  { f: 'Bodoni Moda', w: 500 },
  { f: 'Space Grotesk', w: 500 },
  { f: 'Young Serif', w: 400 },
  { f: 'Unbounded', w: 400 },
  { f: 'EB Garamond', w: 500 },
  { f: 'Familjen Grotesk', w: 500 },
  { f: 'Syne', w: 600 },
  { f: 'Archivo', w: 400, s: '125%' },
  { f: 'Inter Tight', w: 500 },
];

function styleFace(el, face) {
  el.style.fontFamily = `"${face.f}", var(--serif)`;
  el.style.fontWeight = face.w;
  el.style.fontVariationSettings = face.v || 'normal';
  el.style.fontStretch = face.s || 'normal';
}

async function cycleTitle() {
  if (reduce) return;
  await Promise.all(FACES.map((face) => document.fonts.load(`${face.w} 100px "${face.f}"`, title.textContent).catch(() => [])));
  // Measure each face at one size so they can all be drawn the same width
  const probe = document.createElement('span');
  probe.textContent = title.textContent;
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:nowrap;font-size:100px;letter-spacing:-0.035em';
  document.body.appendChild(probe);
  const widthOf = (face) => {
    styleFace(probe, face);
    return probe.getBoundingClientRect().width;
  };
  const base = widthOf(FACES[0]);
  FACES.forEach((face) => { face.fit = base / widthOf(face); });
  probe.remove();
  // Run through every face once, slowing down, and land on the first one
  const order = [...FACES.slice(1), FACES[0]];
  const delay = (i) => 35 + 5 * i;
  // A sideways motion blur that eases off as the cycle slows, sharp by the time it lands
  const blur = document.getElementById('streak-blur');
  const total = order.reduce((sum, _, i) => sum + delay(i), 0) + 150;
  const start = performance.now();
  title.style.filter = 'url(#streak)';
  const streak = () => {
    const t = Math.min(1, (performance.now() - start) / total);
    blur.setAttribute('stdDeviation', `${(32 * (1 - t) ** 1.8).toFixed(2)} 0`);
    if (t < 1 && cam <= 400) requestAnimationFrame(streak);
    else title.style.filter = '';
  };
  requestAnimationFrame(streak);
  for (let i = 0; i < order.length; i++) {
    if (cam > 400) break;
    styleFace(title, order[i]);
    title.style.setProperty('--fit', order[i].fit.toFixed(4));
    await new Promise((r) => setTimeout(r, delay(i)));
  }
  styleFace(title, FACES[0]);
  title.style.setProperty('--fit', '1');
  // Clear the blur even if animation frames were paused in a hidden tab
  setTimeout(() => { title.style.filter = ''; }, 200);
}
cycleTitle();

// The sideways blur on the whole page eases off as the camera arrives
function land() {
  const root = document.documentElement;
  if (reduce) return root.classList.remove('is-landing');
  const blur = document.getElementById('landing-blur');
  const world = document.querySelector('.world');
  const start = performance.now();
  const D = 1100;
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / D);
    blur.setAttribute('stdDeviation', `${(24 * (1 - t) ** 1.8).toFixed(2)} 0`);
    world.style.opacity = Math.min(1, t * 3).toFixed(3);
    if (t < 1) requestAnimationFrame(step);
    else root.classList.remove('is-landing');
  };
  requestAnimationFrame(step);
  setTimeout(() => { root.classList.remove('is-landing'); world.style.opacity = ''; }, D + 300);
}
land();

window.addEventListener('resize', layout);
layout();
requestAnimationFrame(frame);
