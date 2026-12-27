// A camera moves through a space of nodes. Scrolling travels the main path,
// branches pan the camera sideways into their own cluster.

const K = 1.4; // depth travelled per pixel scrolled
const P = 820; // perspective distance in px
const FOCUS = 200; // camera distance from an image when resting on it
const LABEL_FOCUS = 150; // text rests a little closer
const SIDE_FOCUS = 600; // side screens rest further back
const SIDE_LABEL_FOCUS = 300;
const LEAD = 320; // scroll room before and after a branch, scrolling past it leaves the branch
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const root = document.documentElement;
const world = document.querySelector('.world');
const space = document.querySelector('.space');
const sky = document.querySelector('.sky');
const track = document.querySelector('.track');
const depth = document.querySelector('.depth');
const canvas = document.querySelector('.links');
const ctx = canvas.getContext('2d');
const navButtons = [...document.querySelectorAll('[data-go]')];
const hudItems = [...document.querySelectorAll('.hud__item')];
const contact = document.querySelector('[data-contact]');

const num = (el, prop) => parseFloat(el.style.getPropertyValue(prop)) || 0;

// Notes

(function buildNotes() {
  const notes = window.NOTES?.length ? window.NOTES : [{ title: 'First notes soon', blurb: '' }];
  notes.forEach((n, i) => {
    const card = document.createElement('div');
    card.className = 'n n--note';
    card.dataset.side = 'notes';
    card.dataset.id = `note-${i}`;
    if (i > 0) card.dataset.link = `note-${i - 1}`;
    card.style.cssText = `--x:${i % 2 ? 14 : -14};--y:${i % 2 ? 4 : -4};--z:${500 + i * 700}`;
    card.innerHTML = '<span class="k"></span><span class="note__title"></span><span class="note__blurb"></span>';
    card.querySelector('.k').textContent = n.date || '';
    card.querySelector('.note__title').textContent = n.title;
    card.querySelector('.note__blurb').textContent = n.blurb;
    space.appendChild(card);
  });
})();

// Nodes

const sides = {};
document.querySelectorAll('[data-open]').forEach((el) => {
  sides[el.dataset.open] = { branch: el, ox: parseFloat(el.dataset.ox), oz: num(el, '--z'), len: 0 };
});

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function dust(count, z0, z1, side) {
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
dust(130, -200, num(contact, '--z') + 800);
Object.keys(sides).forEach((name) => dust(50, -200, 3600, name));

const items = [...document.querySelectorAll('.n, .dot')].map((el) => ({
  el,
  ux: num(el, '--x'),
  uy: num(el, '--y'),
  uz: num(el, '--z'),
  side: el.dataset.side || null,
  id: el.dataset.id || null,
  link: el.dataset.link || null,
  dot: el.classList.contains('dot'),
  label: !el.querySelector('img, video, canvas'),
  obj: el.dataset.obj ? window.OBJECTS[el.dataset.obj](el) : null,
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
const objects = items.filter((it) => it.obj);

// Where the camera rests to look at an item
const viewOf = (it) =>
  it.z - (it.side ? (it.label ? SIDE_LABEL_FOCUS : SIDE_FOCUS) : it.label ? LABEL_FOCUS : FOCUS);

items.forEach((it) => {
  if (!it.side) return (it.z = it.uz);
  it.z = sides[it.side].oz + it.uz;
  if (!it.dot) sides[it.side].len = Math.max(sides[it.side].len, viewOf(it) - sides[it.side].oz);
});
Object.values(sides).forEach((s) => (s.branchItem = itemOf(s.branch)));

const mainNodes = items.filter((it) => !it.dot && !it.side).sort((a, b) => a.z - b.z);
const sideNodes = (name) => items.filter((it) => !it.dot && it.side === name).sort((a, b) => a.z - b.z);

// Lines along the main path, from each branch into its cluster, and from each hub to its nodes
const edges = [];
for (let i = 1; i < mainNodes.length; i++) edges.push([mainNodes[i - 1], mainNodes[i]]);
Object.entries(sides).forEach(([name, s]) => {
  const nodes = sideNodes(name);
  if (nodes[0]) edges.push([s.branchItem, nodes[0]]);
  nodes.forEach((n) => {
    const parent = n.link && nodes.find((p) => p.id === n.link);
    if (parent) edges.push([parent, n]);
  });
});

// Painted far to near so closer items always sit on top
[...items].sort((a, b) => b.z - a.z).forEach((it) => space.appendChild(it.el));

// Layout

let mode = null; // the open branch, or null on the main path
let mainScroll = 0;
let starts = [];
let last = '';
let phone = false;
const maxCam = viewOf(itemOf(contact));

const sideSpan = (name) => sides[name].len;
const camTarget = () => (mode ? sides[mode].oz + (window.scrollY - LEAD) * K : window.scrollY * K);
const camXTarget = () => (mode ? (sides[mode].ox * window.innerWidth) / 100 : 0);

function sectionStarts() {
  const list = [{ sec: 'start', z: -Infinity }];
  document.querySelectorAll('[data-sec-start]').forEach((el) => {
    list.push({ sec: el.dataset.secStart, z: itemOf(el).z - 900 });
  });
  return list.sort((a, b) => a.z - b.z);
}

function layout() {
  phone = window.innerWidth <= 760;
  const vw = window.innerWidth / 100;
  const vh = window.innerHeight / 100;
  const sx = parseFloat(getComputedStyle(root).getPropertyValue('--sx')) || 1;
  // Narrow screens have little room sideways, so text on the path spreads vertically
  const sy = sx < 1 ? 2.4 : 1;
  for (const it of items) {
    const ox = it.side ? sides[it.side].ox * vw : 0;
    const alt = phone && it.el.dataset.phone;
    if (alt) {
      const [px, py] = alt.split(',').map(Number);
      it.x = ox + px * vw;
      it.y = py * vh;
    } else {
      it.x = ox + it.ux * (it.dot || it.side ? 1 : sx) * vw;
      it.y = it.uy * (it.label && !it.dot && !it.side ? sy : 1) * vh;
    }
  }
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  objects.forEach((it) => it.obj.resize());
  starts = sectionStarts();
  const span = mode ? LEAD * 2 + sideSpan(mode) / K : maxCam / K;
  track.style.height = `${span + window.innerHeight}px`;
  measureNav();
  last = '';
}

// Navigation

let settling = false; // true while the camera glides to a spot we chose, not the user
let expectY = -1;
let openedAt = 0;

function flyTo(z) {
  const top = mode ? LEAD + Math.max(0, z - sides[mode].oz) / K : Math.max(0, z) / K;
  settling = true;
  expectY = Math.round(top);
  window.scrollTo({ top, behavior: 'auto' });
}

function openBranch(name) {
  if (mode === name) return;
  if (!mode) mainScroll = window.scrollY;
  mode = name;
  openedAt = performance.now();
  layout();
  window.scrollTo({ top: LEAD, behavior: 'auto' });
}

// Leaving forward resumes just past the branch, leaving backward returns to where it was opened
function closeBranch(forward = false) {
  if (!mode) return;
  const branch = sides[mode].branchItem;
  mode = null;
  layout();
  const top = forward ? Math.max(mainScroll, (branch.z + 350) / K) : mainScroll;
  window.scrollTo({ top, behavior: 'auto' });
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
  const ahead = dir >= 0 ? list.find((v) => v > here + 1) : list.findLast((v) => v < here - 1);
  const behind = dir >= 0 ? list.findLast((v) => v <= here + 1) : list.find((v) => v >= here - 1);
  const to = behind !== undefined && (Math.abs(here - behind) < 50 || ahead === undefined) ? behind : ahead;
  if (to !== undefined && Math.abs(to - here) > 2) flyTo(to);
}

function queueSnap(ms) {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(snap, ms);
}

window.addEventListener('scroll', () => {
  if (mode && performance.now() - openedAt > 700) {
    const end = LEAD + sideSpan(mode) / K;
    if (window.scrollY < LEAD - 220) closeBranch(false);
    else if (window.scrollY > end + 220) closeBranch(true);
  }
  const y = window.scrollY;
  if (Math.abs(y - expectY) > 2) {
    settling = false;
    expectY = -1;
  }
  if (y !== lastY) dir = Math.sign(y - lastY);
  lastY = y;
  queueSnap(140);
}, { passive: true });

window.addEventListener('touchstart', () => { touching = true; }, { passive: true });
window.addEventListener('touchend', () => {
  touching = false;
  queueSnap(160);
}, { passive: true });

items.forEach((it) => {
  if (it.dot || it.label || it.obj) return;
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
    flyTo(viewOf(itemOf(document.querySelector(`[data-sec-start="${b.dataset.go}"]`))));
  })
);

// One stop forward or back, stepping past either end of a branch leaves it
function step(forward) {
  const here = camTarget();
  const list = stops();
  const next = forward ? list.find((v) => v > here + 5) : list.findLast((v) => v < here - 5);
  if (next !== undefined) flyTo(next);
  else if (mode) closeBranch(forward);
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return closeBranch(false);
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  step(e.key === 'ArrowRight');
});

// A click on empty space moves on to the next stop
window.addEventListener('click', (e) => {
  if (e.target.closest('a, button, .n--img, .n--screen') || getSelection().toString()) return;
  step(true);
});

// Camera

// On a fresh load at the top the camera starts pulled back and glides in
const landing = root.classList.contains('is-landing') && window.scrollY < 10;
let cam = camTarget() - (landing ? 700 : 0);
let camX = 0;
let vz = 0;
let vx = 0;
let cx = 0; // pointer parallax
let cy = 0;
let tcx = 0;
let tcy = 0;
let fov = P;
let currentSec = '';
let prevT = performance.now();

if (!reduce) {
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tcx = (e.clientX / window.innerWidth - 0.5) * 80;
    tcy = (e.clientY / window.innerHeight - 0.5) * 50;
  });
}

// Damped spring so motion keeps its speed between scrolling and snapping
function spring(pos, vel, target, stiffness, damping, dt) {
  vel += (stiffness * (target - pos) - 2 * damping * Math.sqrt(stiffness) * vel) * dt;
  return [pos + vel * dt, vel];
}

function moveCamera(dt) {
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
  if (Math.abs(tz - cam) < 0.05 && Math.abs(vz) < 0.5) [cam, vz] = [tz, 0];
  if (Math.abs(tx - camX) < 0.05 && Math.abs(vx) < 0.5) [camX, vx] = [tx, 0];
  const ease = 1 - Math.exp(-dt * 4);
  cx += (tcx - cx) * ease;
  cy += (tcy - cy) * ease;
  // Perspective widens a little with speed so moving feels like flying
  fov = reduce ? P : P * (1 - Math.min(0.16, Math.abs(vz) / 16000));
  sky.style.setProperty('--p', Math.min(1, Math.max(0, cam / maxCam)).toFixed(4));
}

// Opacity before depth of field, text shows up later than images so words never pile up in the distance
function farFade(it, eff) {
  if (it.near) return (eff + 700) / 300;
  if (it.label && !it.dot) return phone ? (eff + 950) / 400 : (eff + 1300) / 500;
  return phone ? (eff + 1250) / 500 : (eff + 1900) / 800;
}

function drawItems() {
  const W = window.innerWidth;
  // Depth of field is sharp where the camera rests, the title sits at z 0
  const focal = mode ? 360 : Math.min((FOCUS + LABEL_FOCUS) / 2, Math.max(0, cam));
  const dead = mode ? 170 : 90;

  for (const it of items) {
    const eff = cam - it.z; // 0 is the screen plane, negative is ahead
    const sc = fov / (fov - eff);
    it.front = eff < fov - 40;
    it.px = (it.x - camX - cx) * sc;
    it.py = (it.y - cy) * sc;

    let o = Math.max(0, Math.min(1, 1 - eff / 240, farFade(it, eff)));
    if (Math.abs(it.px) > W * 1.6) o = 0;
    if (it.dot) o *= 0.45;
    const clickable = o > 0.5;
    if (!it.dot && !reduce) {
      const d = Math.max(0, Math.abs(eff + focal) - dead);
      o *= 1 - Math.min(0.35, d / 1600);
      const b = Math.min(3.5, d / 200);
      const filter = b < 0.3 ? '' : `blur(${b.toFixed(1)}px)`;
      if (filter !== it.blur) it.el.style.filter = it.blur = filter;
    }
    it.o = o;

    const hidden = o < 0.01;
    it.el.style.opacity = o.toFixed(3);
    it.el.classList.toggle('is-hidden', hidden);
    it.el.style.pointerEvents = clickable ? '' : 'none';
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

function updateHud() {
  depth.textContent = `${mode ? 'x' : 'z'} ${String(Math.max(0, Math.round(mode ? camX : cam))).padStart(5, '0')}`;
  let sec = 'start';
  if (mode) sec = `side:${mode}`;
  else for (const s of starts) if (cam >= s.z) sec = s.sec;
  if (sec === currentSec) return;
  currentSec = sec;
  hudItems.forEach((h) => {
    const on = h.dataset.sec === sec;
    h.classList.toggle('is-on', on);
    h.inert = !on;
  });
  const navSec = mode === 'internships' ? 'mobile' : mode || sec;
  navButtons.forEach((b, i) => {
    const on = b.dataset.go === navSec;
    b.classList.toggle('is-active', on);
    dots[i].classList.toggle('is-on', on);
  });
}

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - prevT) / 1000);
  prevT = now;
  moveCamera(dt);
  moveBubble(dt, now);
  const key = `${cam.toFixed(1)}|${camX.toFixed(1)}|${cx.toFixed(2)}|${cy.toFixed(2)}|${fov.toFixed(1)}`;
  if (key !== last) {
    last = key;
    drawItems();
    drawEdges();
    updateHud();
  }
  for (const it of objects) if (it.o > 0.02) it.obj.draw(now, dt);
  requestAnimationFrame(frame);
}

// Progress rail

const rail = document.querySelector('.nav__rail');
const dots = [...rail.querySelectorAll('.nav__dot')];
const bubble = rail.querySelector('.nav__bubble');
const railLine = rail.querySelector('.nav__line');
const railFill = rail.querySelector('.nav__fill');
const GOO = 10; // matches the padding on .nav__goo
const secZ = navButtons.map((b) => viewOf(itemOf(document.querySelector(`[data-sec-start="${b.dataset.go}"]`))));
let points = [];
const bub = { x: 0, y: 0, vx: 0, vy: 0 };

// Dots sit beside each label on desktop and become the buttons themselves on phones
function measureNav() {
  points = navButtons.map((b) => ({
    x: phone ? b.offsetLeft + b.offsetWidth / 2 : 7,
    y: b.offsetTop + b.offsetHeight / 2,
  }));
  dots.forEach((d, i) => {
    d.style.left = `${points[i].x + GOO}px`;
    d.style.top = `${points[i].y + GOO}px`;
  });
  const [a, z] = [points[0], points[points.length - 1]];
  Object.assign(railLine.style, {
    left: `${a.x}px`,
    top: `${a.y}px`,
    width: phone ? `${z.x - a.x}px` : '1px',
    height: phone ? '1px' : `${z.y - a.y}px`,
  });
  Object.assign(railFill.style, { left: `${a.x}px`, top: `${a.y}px` });
  if (!bub.x && !bub.y) [bub.x, bub.y] = [a.x, a.y];
}

// Sections passed so far as a fraction, a branch counts as where it leaves the path
function progress() {
  const z = mode ? viewOf(sides[mode].branchItem) : cam;
  for (let i = 1; i < secZ.length; i++) {
    if (z < secZ[i]) return Math.max(0, i - 1 + (z - secZ[i - 1]) / (secZ[i] - secZ[i - 1]));
  }
  return secZ.length - 1;
}

// The bubble chases its spot on a bouncy spring, stretches with speed and breathes at rest
function moveBubble(dt, now) {
  const t = progress();
  const i = Math.min(points.length - 2, Math.floor(t));
  const f = t - i;
  const tx = points[i].x + (points[i + 1].x - points[i].x) * f;
  const ty = points[i].y + (points[i + 1].y - points[i].y) * f;
  if (reduce) {
    [bub.x, bub.y] = [tx, ty];
  } else {
    const steps = Math.max(1, Math.ceil(dt * 240));
    for (let s = 0; s < steps; s++) {
      [bub.x, bub.vx] = spring(bub.x, bub.vx, tx, 170, 0.42, dt / steps);
      [bub.y, bub.vy] = spring(bub.y, bub.vy, ty, 170, 0.42, dt / steps);
    }
  }
  const grow = Math.min(1, Math.max(0.35, cam / secZ[0])); // starts small and swells to full size by the first section
  const stretch = Math.min(0.7, Math.abs(phone ? bub.vx : bub.vy) / 450);
  const breathe = reduce ? 1 : 1 + 0.07 * Math.sin(now / 480);
  const along = (1 + stretch) * breathe * grow;
  const across = (1 - stretch * 0.4) * breathe * grow;
  bubble.style.transform = `translate(${(bub.x + GOO).toFixed(1)}px, ${(bub.y + GOO).toFixed(1)}px) translate(-50%, -50%) scale(${(phone ? along : across).toFixed(3)}, ${(phone ? across : along).toFixed(3)})`;
  const a = points[0];
  railFill.style.width = phone ? `${Math.max(0, bub.x - a.x).toFixed(1)}px` : '1px';
  railFill.style.height = phone ? '1px' : `${Math.max(0, bub.y - a.y).toFixed(1)}px`;
}

// Intro

// Safari ignores live changes to SVG filters, so it gets a plain blur with a sideways stretch
const svgFilters = !(/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(navigator.userAgent));

// Eases a sideways blur from max to zero, dropping fast then lingering
function clearStreak(max, ms, apply) {
  const start = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / ms);
    apply(max * (1 - t) ** 1.8, t);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Draws a streak of v px on el, through the SVG filter where it works
function streakOn(el, blurNode, v) {
  if (svgFilters) return blurNode.setAttribute('stdDeviation', `${v.toFixed(2)} 0`);
  el.style.filter = v > 0.3 ? `blur(${(v * 0.3).toFixed(1)}px)` : '';
  el.style.transform = v > 0.3 ? `scaleX(${(1 + v / 300).toFixed(3)})` : '';
}

// The whole page starts streaked and clears as the camera arrives
function land() {
  if (reduce) return root.classList.remove('is-landing');
  const ms = 1100;
  const blur = document.getElementById('landing-blur');
  if (!svgFilters) root.classList.remove('is-landing');
  clearStreak(24, ms, (v, t) => {
    streakOn(world, blur, v);
    world.style.opacity = Math.min(1, t * 3).toFixed(3);
  });
  setTimeout(() => {
    root.classList.remove('is-landing');
    Object.assign(world.style, { opacity: '', filter: '', transform: '' });
  }, ms + 50);
}

// The name flicks through typefaces, each drawn the same width, and lands on the first
const title = document.querySelector('.n--title h1');
const FACES = [
  { family: 'Fraunces', weight: 350, axes: '"SOFT" 50, "opsz" 144' },
  { family: 'Newsreader', weight: 400 },
  { family: 'Bricolage Grotesque', weight: 500 },
  { family: 'Bodoni Moda', weight: 500 },
  { family: 'Space Grotesk', weight: 500 },
  { family: 'Young Serif', weight: 400 },
  { family: 'Unbounded', weight: 400 },
  { family: 'EB Garamond', weight: 500 },
  { family: 'Familjen Grotesk', weight: 500 },
  { family: 'Syne', weight: 600 },
  { family: 'Archivo', weight: 400, stretch: '125%' },
  { family: 'Inter Tight', weight: 500 },
];

function setFace(el, face) {
  el.style.fontFamily = `"${face.family}", var(--serif)`;
  el.style.fontWeight = face.weight;
  el.style.fontVariationSettings = face.axes || 'normal';
  el.style.fontStretch = face.stretch || 'normal';
}

function measureFaces() {
  const probe = document.createElement('span');
  probe.textContent = title.textContent;
  probe.style.cssText = 'position:absolute;left:-9999px;white-space:nowrap;font-size:100px;letter-spacing:-0.035em';
  document.body.appendChild(probe);
  const widthOf = (face) => {
    setFace(probe, face);
    return probe.getBoundingClientRect().width;
  };
  const base = widthOf(FACES[0]);
  FACES.forEach((face) => (face.fit = base / widthOf(face)));
  probe.remove();
}

async function cycleTitle() {
  if (reduce) return;
  await Promise.all(
    FACES.map((f) => document.fonts.load(`${f.weight} 100px "${f.family}"`, title.textContent).catch(() => []))
  );
  measureFaces();
  const order = [...FACES.slice(1), FACES[0]];
  const delay = (i) => 35 + 5 * i;
  const total = order.reduce((sum, _, i) => sum + delay(i), 0);
  const blur = document.getElementById('streak-blur');
  if (svgFilters) title.style.filter = 'url(#streak)';
  clearStreak(32, total + 150, (v) => streakOn(title, blur, v));
  for (let i = 0; i < order.length && cam <= 400; i++) {
    setFace(title, order[i]);
    title.style.setProperty('--fit', order[i].fit.toFixed(4));
    await new Promise((r) => setTimeout(r, delay(i)));
  }
  setFace(title, FACES[0]);
  title.style.setProperty('--fit', '1');
  setTimeout(() => Object.assign(title.style, { filter: '', transform: '' }), 200);
}

// Start

window.addEventListener('resize', layout);
layout();
land();
cycleTitle();
requestAnimationFrame(frame);
