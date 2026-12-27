// Hands-on objects drawn on canvas. Each one returns { resize, draw(now, dt) }
// and main.js only draws them while they are on screen.

(function () {
  const INK = '38, 42, 82';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const rotX = (p, a) => [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)];
  const rotY = (p, a) => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
  const rotZ = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const mix = (a, b, t) => add(a, mul(add(b, mul(a, -1)), t));
  const unit = (a) => mul(a, 1 / Math.hypot(...a));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function spring(s, target, k, zeta, dt) {
    s.v += (k * (target - s.x) - 2 * zeta * Math.sqrt(k) * s.v) * dt;
    s.x += s.v * dt;
  }

  function surface(canvas) {
    const view = { ctx: canvas.getContext('2d'), w: 0, h: 0 };
    view.resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      view.w = canvas.clientWidth;
      view.h = canvas.clientHeight;
      canvas.width = Math.round(view.w * dpr);
      canvas.height = Math.round(view.h * dpr);
      view.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    return view;
  }

  // Mocap dancer, a loop of marker points you can drag to turn

  function mocap(el) {
    const canvas = el.querySelector('canvas');
    const view = surface(canvas);
    const trails = [[], [], [], []];
    let yaw = 0.5;
    let drag = null;

    canvas.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, yaw };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag) yaw = drag.yaw + (e.clientX - drag.x) * 0.012;
    });
    const release = () => (drag = null);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    // A two-step groove, arms trading waves while the hips sway and twist
    function pose(t) {
      const w = t * 2.6;
      const twist = 0.4 * Math.sin(w / 2);
      const turn = (v) => rotY(v, twist);
      const pelvis = [0.08 * Math.sin(w), 0.95 - 0.05 * Math.abs(Math.sin(w)), 0];
      const chest = add(pelvis, turn([0.04 * Math.sin(w), 0.5, 0]));
      const neck = add(chest, [0, 0.12, 0]);
      const head = add(neck, [0.03 * Math.sin(w + 1), 0.14, 0]);

      const arm = (side, phase) => {
        const shoulder = add(chest, turn([0.19 * side, -0.02, 0]));
        const raise = 0.4 + 1.3 * (0.5 + 0.5 * Math.sin(w + phase));
        const reach = 0.5 * Math.sin(w / 2 + phase);
        const elbow = add(shoulder, mul(unit(turn([side * Math.sin(raise), -Math.cos(raise), reach])), 0.28));
        const bend = raise + 0.5 + 0.5 * Math.sin(w + phase + 1.2);
        const wrist = add(elbow, mul(unit(turn([side * Math.sin(bend), -Math.cos(bend), reach + 0.3])), 0.26));
        return [shoulder, elbow, wrist];
      };

      const leg = (side, phase) => {
        const hip = add(pelvis, rotY([0.1 * side, 0, 0], twist * 0.4));
        const lift = Math.max(0, Math.sin(w + phase));
        const knee = add(hip, [0.04 * side, -0.44 + 0.14 * lift, 0.2 * lift]);
        const ankle = add(knee, [0.01 * side, -0.46 + 0.06 * lift, -0.08 * lift]);
        return [hip, knee, ankle];
      };

      const [ls, le, lw] = arm(-1, 0);
      const [rs, re, rw] = arm(1, Math.PI);
      const [lh, lk, la] = leg(-1, 0);
      const [rh, rk, ra] = leg(1, Math.PI);
      return { pelvis, chest, neck, head, ls, le, lw, rs, re, rw, lh, lk, la, rh, rk, ra };
    }

    const BONES = [
      ['pelvis', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['ls', 'rs'], ['lh', 'rh'],
      ['ls', 'le'], ['le', 'lw'], ['rs', 're'], ['re', 'rw'],
      ['lh', 'lk'], ['lk', 'la'], ['rh', 'rk'], ['rk', 'ra'], ['chest', 'ls'], ['chest', 'rs'], ['pelvis', 'lh'], ['pelvis', 'rh'],
    ];

    function draw(now) {
      const { ctx, w, h } = view;
      if (!w) return;
      if (!drag && !reduce) yaw += 0.004;
      const body = pose(reduce ? 1.1 : now / 1000);
      const s = Math.min(w, h) * 0.56;
      const project = (p) => {
        const q = rotX(rotY(add(p, [0, -0.85, 0]), yaw), 0.18);
        const k = 3 / (3 + q[2]);
        return { x: w / 2 + q[0] * s * k, y: h * 0.5 - q[1] * s * k, z: q[2], k };
      };

      ctx.clearRect(0, 0, w, h);

      // Floor ring
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const p = project([Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55]);
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      }
      ctx.strokeStyle = `rgba(${INK}, 0.12)`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Fading trails behind hands and feet
      [body.lw, body.rw, body.la, body.ra].forEach((p, i) => {
        const trail = trails[i];
        trail.push(p);
        if (trail.length > 26) trail.shift();
        for (let j = 1; j < trail.length; j++) {
          const a = project(trail[j - 1]);
          const b = project(trail[j]);
          ctx.strokeStyle = `rgba(${INK}, ${((j / trail.length) * 0.25).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      });

      // Bones, faint, then markers on joints and halfway along each bone
      const pts = {};
      for (const key in body) pts[key] = project(body[key]);
      ctx.lineWidth = 1.2;
      for (const [a, b] of BONES) {
        ctx.strokeStyle = `rgba(${INK}, ${(0.32 - (pts[a].z + pts[b].z) * 0.08).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
      const markers = Object.values(pts).concat(BONES.slice(5, 13).map(([a, b]) => project(mix(body[a], body[b], 0.5))));
      markers.sort((a, b) => b.z - a.z);
      for (const m of markers) {
        const r = 3.2 * m.k;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.beginPath();
        ctx.arc(m.x, m.y, r + 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${INK}, 0.9)`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return { resize: view.resize, draw };
  }

  // Gimbal, tilt the handle and the three rings counter-rotate to keep the platform level

  function gimbal(el) {
    const canvas = el.querySelector('canvas');
    const readout = el.querySelector('.obj__read');
    const view = surface(canvas);
    const base = { p: { x: 0, v: 0 }, r: { x: 0, v: 0 } };
    const comp = { p: { x: 0, v: 0 }, r: { x: 0, v: 0 } };
    const target = { p: 0, r: 0 };
    const MAX = 0.6;
    let lastInput = -Infinity;
    let gyro = false;
    let lastText = 0;

    window.addEventListener('pointermove', (e) => {
      if (gyro || e.pointerType !== 'mouse') return;
      target.r = clamp((e.clientX / window.innerWidth - 0.5) * 1.6, -MAX, MAX);
      target.p = clamp((e.clientY / window.innerHeight - 0.5) * 1.6, -MAX, MAX);
      lastInput = performance.now();
    });

    const onTilt = (e) => {
      if (e.beta == null) return;
      gyro = true;
      target.r = clamp((e.gamma * Math.PI) / 180, -MAX, MAX);
      target.p = clamp(((e.beta - 40) * Math.PI) / 180, -MAX, MAX);
      lastInput = performance.now();
    };
    // iPhones only share motion after a tap and a yes
    const askForMotion = () => {
      const ask = window.DeviceOrientationEvent?.requestPermission;
      if (!ask) return window.addEventListener('deviceorientation', onTilt);
      ask().then((state) => state === 'granted' && window.addEventListener('deviceorientation', onTilt)).catch(() => {});
    };
    if (!window.DeviceOrientationEvent?.requestPermission) window.addEventListener('deviceorientation', onTilt);
    canvas.addEventListener('click', askForMotion, { once: true });

    function draw(now, dt) {
      const { ctx, w, h } = view;
      if (!w) return;
      if (!gyro && !reduce && now - lastInput > 2500) {
        target.r = 0.4 * Math.sin(now / 1400);
        target.p = 0.32 * Math.sin(now / 1900 + 1);
      }
      const steps = Math.max(1, Math.ceil(dt * 240));
      for (let i = 0; i < steps; i++) {
        spring(base.p, target.p, 70, 0.8, dt / steps);
        spring(base.r, target.r, 70, 0.8, dt / steps);
        spring(comp.p, base.p.x, 48, 0.55, dt / steps);
        spring(comp.r, base.r.x, 48, 0.55, dt / steps);
      }
      const handle = (v) => rotX(rotZ(v, base.r.x), base.p.x);
      const middle = (v) => handle(rotZ(v, -comp.r.x));
      const inner = (v) => middle(rotX(v, -comp.p.x));

      const s = Math.min(w, h) * 0.36;
      const yaw = 0.7 + (reduce ? 0 : 0.15 * Math.sin(now / 4000));
      const project = (p) => {
        const q = rotX(rotY(p, yaw), 0.4);
        const k = 4 / (4 + q[2]);
        return { x: w / 2 + q[0] * s * k, y: h * 0.4 - q[1] * s * k, z: q[2] };
      };
      const line = (a, b, width, alpha) => {
        const pa = project(a);
        const pb = project(b);
        ctx.lineWidth = width;
        ctx.strokeStyle = `rgba(${INK}, ${clamp(alpha - (pa.z + pb.z) * 0.12, 0.08, 1).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      };
      const ring = (frame, shape, width) => {
        for (let i = 0; i < 64; i++) {
          line(frame(shape((i / 64) * Math.PI * 2)), frame(shape(((i + 1) / 64) * Math.PI * 2)), width, 0.75);
        }
      };

      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';

      // Handle and grip
      line(handle([0, -1, 0]), handle([0, -1.7, 0]), 6, 0.85);

      ring(handle, (a) => [0, Math.cos(a), Math.sin(a)], 2.2);
      ring(middle, (a) => [Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8], 2.2);
      ring(inner, (a) => [Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0], 2.2);

      // Motor joints between rings
      line(handle([0, 0, 1]), middle([0, 0, 0.8]), 3, 0.8);
      line(handle([0, 0, -1]), middle([0, 0, -0.8]), 3, 0.8);
      line(middle([0.8, 0, 0]), inner([0.6, 0, 0]), 3, 0.8);
      line(middle([-0.8, 0, 0]), inner([-0.6, 0, 0]), 3, 0.8);

      // Level platform with a small camera on top
      const corners = [[-0.34, 0, -0.24], [0.34, 0, -0.24], [0.34, 0, 0.24], [-0.34, 0, 0.24]].map((c) => project(inner(c)));
      ctx.beginPath();
      corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(${INK}, 0.85)`;
      ctx.stroke();
      line(inner([0, 0, 0]), inner([0, 0.16, 0]), 9, 0.9);
      line(inner([0, 0.16, 0]), inner([0, 0.16, 0.18]), 5, 0.9);

      if (readout && now - lastText > 120) {
        lastText = now;
        const deg = (v) => `${Math.round((v * 180) / Math.PI)}°`.padStart(4, ' ');
        const off = Math.hypot(base.p.x - comp.p.x, base.r.x - comp.r.x);
        readout.textContent = `tilt ${deg(base.p.x)} ${deg(base.r.x)} · level ${deg(off)}`;
      }
    }

    return { resize: view.resize, draw };
  }

  // Breathing orb, breathes on its own, hold it to breathe in and let go to breathe out

  function orb(el) {
    const canvas = el.querySelector('canvas');
    const label = el.querySelector('.obj__read');
    const view = surface(canvas);
    const IN = 4;
    const OUT = 5;
    let breath = 0.3;
    let phase = 'in';
    let held = 0;
    let holding = false;

    canvas.addEventListener('pointerdown', () => {
      holding = true;
      phase = 'in';
    });
    const release = () => {
      if (!holding) return;
      holding = false;
      phase = 'out';
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', release);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    function step(dt) {
      if (phase === 'in') {
        breath = Math.min(1, breath + dt / IN);
        if (breath === 1 && !holding) [phase, held] = ['hold', 0];
      } else if (phase === 'hold') {
        held += dt;
        if (held > 1) phase = 'out';
      } else {
        breath = Math.max(0, breath - dt / OUT);
        if (breath === 0 && !holding) phase = 'in';
      }
    }

    function draw(now, dt) {
      const { ctx, w, h } = view;
      if (!w) return;
      if (!reduce || holding || phase !== 'in') step(dt);
      const e = breath * breath * (3 - 2 * breath);
      const R = Math.min(w, h) * 0.5 * (0.5 + 0.34 * e);
      const cx = w / 2;
      const cy = h / 2;
      const t = reduce ? 0 : now / 1000;

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.shadowColor = 'rgba(182, 194, 250, 0.75)';
      ctx.shadowBlur = R * 0.5;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        const r = R * (1 + 0.025 * Math.sin(3 * a + t * 1.4) + 0.018 * Math.sin(5 * a - t * 1.1));
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      const fill = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
      fill.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      fill.addColorStop(0.35, 'rgba(225, 232, 252, 0.95)');
      fill.addColorStop(0.7, 'rgba(182, 194, 250, 0.9)');
      fill.addColorStop(1, 'rgba(250, 197, 185, 0.9)');
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();

      if (label) {
        const text = phase === 'in' ? 'breathe in' : phase === 'hold' ? 'hold' : 'breathe out';
        if (label.textContent !== text) label.textContent = text;
      }
    }

    return { resize: view.resize, draw };
  }

  window.OBJECTS = { mocap, gimbal, orb };
})();
