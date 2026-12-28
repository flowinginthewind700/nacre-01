import * as THREE from 'three';
import { buildCar } from './car.js';
import { buildStudio, makeReflection } from './studio.js';
import { makeDissolve } from './dissolve.js';
import { buildAirflow } from './airflow.js';

const { sin, cos, abs, min, max, hypot, atan, atan2, PI } = Math;
const clamp = (v, a, b) => min(b, max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (v, a, b) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const SPEC = {
  mass: 1800,
  front: 300,
  rearLeft: 400,
  system: 1100,
  perTonne: 611,
  zero100: 2.4,
  top: 350,
  share: {
    left_turn: { L: 35, R: 65 },
    straight: { L: 50, R: 50 },
    right_turn: { L: 65, R: 35 },
  },
  flaps: { cruise: 2, corner: 14, braking: 32 },
};
const fmt = (n) => n.toLocaleString('en-US');

const HOME = { az: -0.735, el: 0.039, zoom: 1, tx: 0, ty: 0, tz: 0, macro: 0, fx: 0, fy: 0, fz: 0, span: 0 };
const VIEWS = {
  side: { ...HOME, az: 0, el: 0 },
  rear: { ...HOME, az: 0.987, el: 0.098 },
  duct: { ...HOME, az: -0.255, el: 0.077, zoom: 1.63, tx: 0.21, tz: 0.39, ty: -0.075 },
};

// Camera choreography while the body scatters.
function scatterPath(p, base = HOME) {
  const e = smooth(p, 0, 0.32);
  const n = smooth(p, 0.56, 1);
  return {
    ...HOME,
    az: lerp(base.az, -0.412, e) + 1.065 * smooth(p, 0.507, 1),
    el: lerp(base.el, 0.096, e) + 0.417 * n + 0.127 * smooth(p, 0.49, 0.646) * (1 - smooth(p, 0.65, 0.91)),
    zoom: 1 - 0.075 * sin(PI * p),
  };
}

const PARTS = {
  rear: ['Rear motors', `<b>2 × ${SPEC.rearLeft} <small>kW</small></b>Each motor drives one rear wheel.`, [1.727, 0.475, 0.046], 1.09, 0.92, 1.065],
  front: ['Front drive', `<b>${SPEC.front} <small>kW</small></b>A single electric drive for the front axle.`, [-1.126, 0.421, 0.088], -1.31, 0.87, 0.92],
  tub: ['Monocoque', 'A carbon fibre cell wraps both seats and carries the suspension loads.', [0.098, 0.562, 0.049], -0.97, 0.78, 1.58],
  battery: ['Battery', 'A low-mounted pack supplies all three electric motors.', [0.21, 0.232, 0.61], 0.45, 0.211, 0.73],
  suspension: ['Suspension', 'Twin wishbones locate each wheel through its travel.', [-1.15, 0.451, 0.449], -1.07, 0.85, 0.557],
  seats: ['Seats', 'Perforated leather with twin harness guides.', [0.25, 0.719, 0.303], -1.12, 0.48, 0.848],
  cockpit: ['Cockpit', 'Twin dials flank the central hub.', [-0.239, 0.61, 0.301], 1.82, 0.827, 0.481],
  tyres: ['Tyres', 'Swept grooves curve over the shoulder.', [-1.19, 0.772, 0.962], -0.54, 0.51, 0.336],
  coupling: ['Power links', 'Twin leads link each inverter to its motor.', [1.533, 0.432, 0.217], -0.49, 0.735, 0.233],
  blade: ['Air channel', 'A sculpted copper vane guides air through the open side bridge.', [0.45, 0.43, 0.86], -0.37, 0.152, 1.56],
};
const PART_ORDER = Object.keys(PARTS);

const $ = (id) => document.getElementById(id);
const setText = (id, text) => {
  $(id).textContent = text;
};
const show = (id, on) => {
  $(id).hidden = !on;
};
const pressed = (id, key, value) => {
  for (const b of $(id).querySelectorAll('button')) {
    if (key in b.dataset) b.setAttribute('aria-pressed', b.dataset[key] === value);
  }
};

// Sample world-space points used to auto-frame the car.
function samplePoints(group) {
  group.updateWorldMatrix(true, true);
  const pts = [];
  const v = new THREE.Vector3();
  group.traverse((node) => {
    if (!node.isMesh) return;
    const pos = node.geometry.attributes.position;
    const n = min(pos.count, node.material.name === 'Nacre • mica' ? 520 : 44);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, Math.floor((i * pos.count) / n)).applyMatrix4(node.matrixWorld);
      pts.push(v.x, v.y, v.z);
    }
  });
  return pts;
}

// Perspective camera whose fov and projection centre are solved each frame to fit the car.
function makeCamera(car) {
  const camera = new THREE.PerspectiveCamera(19, 1, 0.1, 85);
  const shellPts = samplePoints(car.shell);
  const rollPts = samplePoints(car.rolling);
  const aimPoint = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const m3 = new THREE.Matrix3();

  function aim(o, width, height, portrait, short) {
    const aspect = width / height;
    const f = o.top;
    const lift = car.shell.position.y;
    aimPoint.set(0, 0.565 + lift * 0.5 * (1 - f), 0);
    const dist = 9.6 + 2 * f;
    camera.position
      .set(sin(o.az) * cos(o.el), sin(o.el), cos(o.az) * cos(o.el))
      .multiplyScalar(dist)
      .add(aimPoint);
    camera.lookAt(aimPoint);
    camera.updateMatrixWorld();
    const b = camera.matrixWorldInverse.elements;
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
    const project = (pts, dy) => {
      for (let i = 0; i < pts.length; i += 3) {
        const px = pts[i], py = pts[i + 1] + dy, pz = pts[i + 2];
        const inv = -1 / (px * b[2] + py * b[6] + pz * b[10] + b[14]);
        const nx = (px * b[0] + py * b[4] + pz * b[8] + b[12]) * inv;
        const ny = (px * b[1] + py * b[5] + pz * b[9] + b[13]) * inv;
        x0 = min(x0, nx); x1 = max(x1, nx);
        y0 = min(y0, ny); y1 = max(y1, ny);
      }
    };
    project(rollPts, 0);
    const roll = [x0, x1, y0, y1];
    project(shellPts, lift);
    const blend = max(f, smooth(o.p, 0.42, 0.86) * (1 - o.layers));
    if (blend > 0) {
      x0 = lerp(x0, roll[0], blend); x1 = lerp(x1, roll[1], blend);
      y0 = lerp(y0, roll[2], blend); y1 = lerp(y1, roll[3], blend);
    }
    const exploded = portrait ? smooth(o.layers, 0.05, 0.62) * (1 - f) : 0;
    const lo = max(0.35, 286 / height);
    const hi = min(0.76, 1 - 153 / height);
    const span = clamp(hi - lo, 0.2, 0.405);
    const vFrac = portrait ? lerp(0.405, span, exploded) : short ? 0.583 : 0.632;
    const hFrac = portrait ? 0.929 : lerp(0.84, 0.735, o.run);
    let k = max((x1 - x0) / (aspect * hFrac), (y1 - y0) / vFrac);
    k = max(k, lerp(0.369, 0.005, f) / aspect);
    k = lerp(
      k,
      max((roll[1] - roll[0]) / (aspect * (portrait ? 0.48 : 0.45)), (roll[3] - roll[2]) / (portrait ? 0.345 : short ? 0.58 : 0.635)),
      f
    );
    if (o.macro > 0) {
      const et = o.macro * (1 - smooth(f, 0, 0.72));
      focus.set(o.fx, o.fy, o.fz).divideScalar(o.macro).applyMatrix4(camera.matrixWorldInverse);
      const fx = focus.x / -focus.z;
      const fy = focus.y / -focus.z;
      k = lerp(k, o.span / o.macro / max(0.5, -focus.z) / (portrait ? aspect * 0.92 : 1), et);
      const cx = fx - k * aspect * (portrait ? 0 : short ? 0.186 : 0.16);
      const cy = fy + k * (portrait ? 0.138 : 0);
      x0 = lerp(x0, cx, et); x1 = lerp(x1, cx, et);
      y0 = lerp(y0, cy, et); y1 = lerp(y1, cy, et);
    }
    camera.aspect = aspect;
    camera.fov = (360 / PI) * atan((0.5 * k) / o.zoom);
    camera.updateProjectionMatrix();
    const centre =
      lerp(portrait ? 0.502 : short ? 0.472 : 0.488, portrait ? 0.557 : short ? 0.492 : 0.494, f) +
      0.069 * o.run -
      (portrait ? 0.056 : 0) * o.run;
    const vertical = lerp(centre, (lo + hi) * 0.5, exploded);
    offset.set(o.tx, o.ty, o.tz).applyMatrix3(m3.setFromMatrix4(camera.matrixWorldInverse)).divideScalar(dist);
    const pm = camera.projectionMatrix.elements;
    pm[8] = ((x1 + x0) * 0.5 + offset.x) * pm[0];
    pm[9] = ((y1 + y0) * 0.5 + offset.y) * pm[5] + 2 * vertical - 1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return camera;
  }
  return { camera, aim };
}

export function start(canvas, gl, fallback) {
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
  const scene = new THREE.Scene();
  const car = buildCar(scene);
  const { camera, aim } = makeCamera(car);
  const { key, fill, kicker, floor, room } = buildStudio(scene, renderer);
  const reflect = makeReflection(scene, renderer, car, room);
  const dissolve = makeDissolve(scene, car, renderer, camera);
  const { tubes, dust } = buildAirflow(car, scene);
  const raycaster = new THREE.Raycaster();

  const serviceLight = new THREE.PointLight(0xffeadb, 0, 2.3, 1.65);
  const serviceTarget = new THREE.Vector3(-1.53, 1.22, 1.62);
  scene.add(serviceLight);
  const linkMats = car.links.map((g) => {
    const mesh = g.children.find((c) => c.isMesh);
    mesh.material = mesh.material.clone();
    return mesh.material;
  });
  const biscuitMat = car.biscuitMat;
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const portraitQuery = matchMedia('(max-aspect-ratio:9/10), (max-width:650px) and (orientation:portrait)');

  // ---- state ----
  const x = { ...HOME, tyreLight: 0, p: 0, top: 0, layers: 0, angle: 0, air: 0, run: 0, share: 50, service: 0 };
  const parallax = { x: 0, y: 0, az: 0, el: 0 };
  const REST = { tyreLight: 0, run: 0, air: 0, angle: 0, top: 0, layers: 0, service: 0 };
  let width = 0, height = 0, portrait = false, short = false;
  let quality = 1;
  let wind = false;
  let mode = 'show', page = 'split';
  let detail = '', savedView = null;
  let tween = null, drag = null;
  let idle = true, hoverBlade = false;
  let launchRunning = false, launchTime = 0, launchEpoch = 0;
  let turn = 'straight', flap = 'cruise';
  let raf = 0, lastFrame = 0, clock = 0, firstFrame = 0;
  let shadowKey = '', reflectKey = '';
  let rangeHeld = false, hiddenAt = null;
  let perfActive = false;
  const perfSamples = [];
  const pointers = new Map();

  const idleView = () => (portrait ? { ...HOME, az: HOME.az - 0.097, el: HOME.el + 0.103 } : HOME);

  // ---- static UI ----
  for (let i = 0; i < 19; i++) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    const r = Math.sqrt(i) * 2.2;
    c.setAttribute('cx', 12 + r * cos(i * 2.4));
    c.setAttribute('cy', 12 + r * sin(i * 2.4));
    c.setAttribute('r', 1.4 - i * 0.032);
    $('constellation').append(c);
  }
  for (const [name, [title]] of Object.entries(PARTS)) {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = () => openPart(name);
    $('parts').append(b);
  }
  $('powerData').innerHTML =
    `<div>Peak power<b>${fmt(SPEC.system)} kW</b></div><div class="info">Front ${SPEC.front} kW · Rear 2 × ${SPEC.rearLeft} kW<br>${fmt(SPEC.mass)} kg · ${SPEC.perTonne} kW/t</div>`;
  $('vmax').innerHTML = `Top speed<b>${SPEC.top} km/h</b>`;
  $('time').max = SPEC.zero100;
  setText('duration', SPEC.zero100 + ' s');
  $('full').hidden = !document.fullscreenEnabled;

  function schedule() {
    if (!document.hidden && !raf) raf = requestAnimationFrame(frame);
  }
  function resize() {
    width = $('stage').clientWidth;
    height = $('stage').clientHeight;
    portrait = portraitQuery.matches;
    if (idle && mode === 'show') Object.assign(x, idleView());
    short = height < 590 && width > height;
    const budget = Math.sqrt(4800000 / (width * height));
    renderer.setPixelRatio(min(devicePixelRatio, portrait ? 2 : 3.75, max(1, budget)) * quality);
    renderer.setSize(width, height, false);
    schedule();
  }

  function setMode(next) {
    mode = next;
    setWind(false);
    document.body.dataset.mode = next;
    const groups = { show: ['outside', 'finish'], cut: ['cutUI', 'percent', 'variants'], power: ['performance', 'dynamics'] };
    for (const [m, ids] of Object.entries(groups)) ids.forEach((id) => show(id, mode === m));
    pressed('modes', 'mode', mode);
    pressed('outside', 'view', '');
    setText('announce', { show: 'Exterior', cut: 'Anatomy', power: 'Dynamics. Figures are concept targets.' }[mode]);
    show('morph', mode !== 'power');
    show('zoom', mode !== 'power');
    clearHover();
    setPartsOpen(false);
    if (detail) closeNote();
    hoverBlade = false;
    idle = false;
    parallax.az = parallax.el = parallax.x = parallax.y = 0;
    schedule();
  }

  function tweenTo(goal, seconds = 0.84, onEnd = null) {
    const start = { ...x };
    if ('az' in goal) goal = { ...goal, az: start.az + atan2(sin(goal.az - start.az), cos(goal.az - start.az)) };
    if (reduced || seconds === 0) {
      Object.assign(x, goal);
      tween = null;
      onEnd?.();
    } else {
      tween = { start, goal, seconds, onEnd, at: performance.now() };
    }
    schedule();
  }

  function resetView() {
    const scattered = x.p > 0.001 || x.top > 0.01;
    setMode(scattered ? 'cut' : 'show');
    const finish = () =>
      tweenTo({ ...idleView(), p: 0, ...REST }, scattered ? 1.91 : 0.91, () => {
        if (mode !== 'show') setMode('show');
        idle = true;
      });
    if (x.top > 0.01) tweenTo({ ...scatterPath(1), ...REST, p: 1 }, 0.8, finish);
    else finish();
  }

  function setWind(on) {
    wind = on;
    $('wind').setAttribute('aria-pressed', on);
    schedule();
  }
  $('wind').onclick = () => {
    setWind(!wind);
    setText('announce', wind ? 'Showing airflow' : 'Airflow hidden');
  };

  function setView(name) {
    idle = false;
    if (name === 'duct') setWind(true);
    pressed('outside', 'view', name);
    tweenTo({ ...VIEWS[name], ...REST, p: 0 }, 0.99);
  }

  function setProgress(p, layers = 0) {
    if (!p) {
      resetView();
      return;
    }
    setMode('cut');
    const view = layers ? { ...HOME, az: -0.56, el: 0.157 } : scatterPath(p, idleView());
    tweenTo({ ...view, p, ...REST, layers }, 1.24 + abs(p - x.p) * 0.88);
  }
  function toggleSuspend() {
    if (mode !== 'cut' || detail || tween?.goal.p === 0) setProgress(x.p > 0.85 ? 1 : 0.49);
  }

  function setPage(next) {
    setMode('power');
    page = next;
    document.body.dataset.page = next;
    pressed('tabs', 'page', page);
    for (const [p, control] of [['launch', 'run'], ['split', 'turn'], ['aero', 'flaps']]) {
      show(p, p === page);
      show(control, p === page);
    }
    if (next === 'split') {
      setTurn('straight');
      $('driveLabel').innerHTML = 'Rear torque <i>split</i>';
      const go = () => tweenTo({ ...HOME, ...REST, az: PI / 2, el: 1.43, p: 1, top: 1, share: 50, service: 0 }, 1.36);
      if (x.p < 0.79 || x.layers > 0.1) tweenTo({ ...scatterPath(1), ...REST, p: 1 }, 1.39, go);
      else go();
    } else {
      const aero = next === 'aero';
      $('driveLabel').innerHTML = aero ? 'Air<i>flow</i>' : 'Standing <i>start</i>';
      const view = aero ? { ...HOME, az: 0.71, el: 0.224 } : { ...HOME, az: 0, el: 0.053 };
      if (aero) setFlap('cruise');
      const go = () =>
        tweenTo({ ...REST, ...view, p: 0, run: 1, air: +aero, angle: aero ? SPEC.flaps[flap] : 0 }, 1.36);
      if (x.top > 0.2) tweenTo({ ...scatterPath(1), ...REST, p: 1 }, 0.65, go);
      else go();
    }
  }

  function setTurn(t) {
    turn = t;
    const { L, R } = SPEC.share[t];
    pressed('turn', 'turn', t);
    setText('announce', `Rear left ${L}%, rear right ${R}%`);
    schedule();
  }
  function setFlap(f) {
    flap = f;
    const deg = SPEC.flaps[f];
    pressed('flaps', 'flap', f);
    $('angle').querySelector('strong').textContent = deg;
    setText('airInfo', { cruise: 'Lower drag', corner: 'Increased downforce', braking: 'Aerodynamic braking' }[f]);
    if (tween?.goal.air === 1) tween.goal.angle = deg;
    schedule();
  }

  function setPartsOpen(open) {
    $('partToggle').setAttribute('aria-expanded', open);
    show('parts', open);
    show('hotspot', false);
    schedule();
  }
  function closeNote() {
    detail = '';
    $('note').inert = true;
    if (reduced) show('note', false);
    document.body.classList.remove('detail');
    schedule();
  }
  function openPart(name) {
    setPartsOpen(false);
    clearHover();
    if (!detail) savedView = { ...x };
    detail = name;
    const [title, html, [fx, fy, fz], az, el, span] = PARTS[name];
    const goal = {
      ...HOME, ...REST,
      p: name === 'blade' ? 0 : 1,
      az, el, fx, fy, fz, span, macro: 1,
      service: +(name === 'battery'),
      tyreLight: +(name === 'tyres'),
    };
    const dolly = { seats: 0.108, cockpit: -0.14, tyres: 0.165, coupling: -0.216 }[name];
    tweenTo(goal, dolly ? 1.94 : 1.16);
    if (tween && dolly) tween.dolly = dolly;
    setText('partTitle', title);
    $('partData').innerHTML = html;
    show('inspect', name === 'rear' || name === 'coupling');
    document.body.classList.add('detail');
    $('note').inert = false;
    show('note', true);
    show('hotspot', false);
    schedule();
  }
  function backAction() {
    if (!$('parts').hidden) {
      setPartsOpen(false);
    } else if (detail) {
      closeNote();
      if (savedView) tweenTo(savedView, 0.92);
    } else if (mode === 'power' && page === 'split') {
      toggleSuspend();
    } else {
      resetView();
    }
  }

  function scrubTo(p) {
    if (mode !== 'cut') setMode('cut');
    if (detail) closeNote();
    setPartsOpen(false);
    tween = null;
    const value = clamp(p, 0, 1);
    Object.assign(x, scatterPath(value, idleView()), REST, { p: value });
    if (value === 0 && !drag) {
      setMode('show');
      idle = true;
      Object.assign(x, idleView());
    }
    schedule();
  }

  function zoomBy(factor) {
    if (tween?.dolly && x.macro === 1 && performance.now() - tween.at >= 925) tween = null;
    if (detail && x.macro === 1 && !tween) {
      x.zoom = clamp(x.zoom * factor, 0.8, 1.62);
      schedule();
      return;
    }
    if (mode === 'power' || x.top > 0.001 || x.macro > 0 || detail) return;
    if (mode === 'show' && x.p > 0) setMode('cut');
    idle = false;
    const z = clamp((tween?.goal.zoom || x.zoom) * factor, 0.82, 2.4);
    tweenTo({ zoom: z }, 0.25);
  }

  const project = (v) => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2 };
  };
  function partAnchor(name, side = 1) {
    if (name === 'rear') return new THREE.Vector3(1.747, 0.605, 0.273 * side);
    const [fx, fy, fz] = PARTS[name][2];
    const v = new THREE.Vector3(fx, fy, fz * side);
    if (name === 'blade') v.add(car.blades[side > 0 ? 0 : 1].position);
    return v;
  }
  const occluders = [...car.wheels.map((w) => w.spin), car.tub];
  let hotspotCache = null, hotspotKey = '';
  function hotspotPos() {
    const key = [x.az, x.el, x.p, x.layers, x.zoom, width, height].join('/');
    if (hotspotKey !== key) {
      hotspotKey = key;
      hotspotCache = null;
      const side = cos(x.az) >= 0 ? 1 : -1;
      const candidates = [
        partAnchor('rear', side),
        new THREE.Vector3(1.74, 0.606, 0.15 * side),
        new THREE.Vector3(1.62, 0.586, -0.24 * side),
        new THREE.Vector3(1.99, 0.508, side * 0.32),
      ];
      for (const target of candidates) {
        raycaster.set(camera.position, target.clone().sub(camera.position).normalize());
        raycaster.far = camera.position.distanceTo(target) - 0.015;
        const hits = raycaster.intersectObjects(x.layers > 0.95 ? [...occluders, car.shell, ...car.blades] : occluders, true);
        if (!hits.length) {
          hotspotCache = project(target);
          break;
        }
      }
      raycaster.far = Infinity;
    }
    return hotspotCache;
  }
  const place = (el, pos) => {
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
  };
  function updateHotspot() {
    if (mode !== 'cut') return;
    const el = $('hotspot');
    el.hidden = true;
    if (!detail && x.p > 0.94 && $('parts').hidden && !drag && !tween) {
      const pos = hotspotPos();
      if (pos && pos.x > 24 && pos.x < width - 28 && pos.y > (portrait ? 164 : 78) && pos.y < height - (portrait ? 160 : 89)) {
        const lead = clamp(pos.y - 0.225 * height, 48, x.layers > 0.95 ? 62 : height * 0.428);
        el.style.setProperty('--lead', lead + 'px');
        el.classList.toggle('tight', pos.y - lead < 84 || pos.x > width - 69 || pos.x < 69 || x.layers > 0.95);
        place(el, pos);
        el.hidden = false;
      }
    }
  }

  function syncUI() {
    const pct = Math.round(x.p * 100);
    const bs = document.body.style;
    const macroShown = x.macro > 0 && !detail;
    const detailFade = macroShown ? smooth(x.macro, 0.79, 1) : smooth(x.macro, 0.01, 0.16);
    if (!detail && !detailFade) show('note', false);
    bs.setProperty('--detail', detailFade);
    const ink = tween?.dolly ? smooth((performance.now() - tween.at) * 0.001, 0.405, 0.715) : 1;
    bs.setProperty('--ink', ink);
    bs.setProperty('--caption', macroShown ? smooth(x.macro, 0.9, 1) : smooth(x.macro, 0.025, 0.22));
    const controls = mode === 'power' && page === 'split' && macroShown ? smooth(x.top, 0.32, 0.56) : 1 - smooth(x.macro, 0.57, 0.92);
    bs.setProperty('--controls', macroShown ? controls : 1);
    bs.setProperty('--shield', max(detailFade, smooth(x.top, 0, 0.16) * (1 - smooth(x.top, 0.82, 1)), x.air * 0.75));
    if (mode === 'power' && page === 'split') {
      const s = Math.round(x.share);
      $('torqueL').querySelector('strong').textContent = s;
      $('torqueR').querySelector('strong').textContent = 100 - s;
    }
    if (mode !== 'power') {
      show('zoom', x.top < 0.001 && !macroShown);
      show('partToggle', x.top < 0.001 && !macroShown);
      $('range').value = x.p * 100;
      $('range').style.setProperty('--p', pct + '%');
      if ($('percent').dataset.value !== String(pct)) {
        $('percent').innerHTML = pct + '<em>%</em>';
        $('percent').dataset.value = pct;
      }
      $('layers').setAttribute('aria-pressed', x.layers > 0.97);
      $('suspend').setAttribute('aria-pressed', abs(x.p - 0.49) < 0.01 && x.layers === 0);
      $('scrub').style.setProperty('--p', x.p * 100 + '%');
      $('unpack').disabled = pct === 100;
      $('pack').disabled = pct === 0;
      setText('slideHint', pct === 0 ? 'Drag to dissolve' : pct >= 90 || mode === 'show' ? 'Drag to reassemble' : 'Drag to transform');
    }
    if (mode === 'power') {
      const reading = page === 'split' ? smooth(x.top, 0.83, 0.975) : smooth(x.run, 0.68, 0.97);
      bs.setProperty('--reading', reading);
    }
    if (mode === 'power' && page === 'launch') {
      $('speed').querySelector('strong').textContent = Math.round((launchTime / SPEC.zero100) * 100);
      $('time').value = launchTime;
      $('time').style.setProperty('--p', (launchTime / SPEC.zero100) * 100 + '%');
      setText('timer', launchTime.toFixed(2) + ' s');
      setText('go', launchRunning ? 'Pause' : launchTime === SPEC.zero100 ? 'Replay' : launchTime ? 'Resume' : 'Start');
    }
    $('out').disabled = x.zoom <= 0.8201;
    $('in').disabled = x.zoom >= 2.3999;
    updateHotspot();
  }

  // Is the pointer near the copper vane (the dissolve handle)?
  function vaneHit(px, py) {
    if (mode === 'power' || x.p > 0.32 || x.layers > 0.01 || detail) return false;
    const side = cos(x.az) >= 0 ? 1 : -1;
    if (abs(cos(x.az)) < 0.24) return false;
    const reach = max(14, width * 0.016);
    const lift = car.blades[side === 1 ? 0 : 1].position;
    let nearest = Infinity;
    for (const [bx, by] of [[-0.56, 0.239], [-0.38, 0.297], [-0.11, 0.342], [0.15, 0.365], [0.41, 0.379], [0.65, 0.413], [0.81, 0.45], [0.99, 0.517], [1.135, 0.634]]) {
      const s = project(new THREE.Vector3(bx, by, side * 0.923).add(lift));
      nearest = min(nearest, hypot(s.x - px, s.y - py));
    }
    if (nearest > max(reach * 2, width * 0.077)) return false;
    raycaster.setFromCamera({ x: (px / width) * 2 - 1, y: 1 - (py / height) * 2 }, camera);
    const bladeHits = raycaster.intersectObjects(car.blades, true);
    if (!bladeHits.length && nearest > reach * 1.43) return false;
    const bodyHit = raycaster.intersectObjects([car.shell, ...car.wheels.map((w) => w.spin)], true)[0];
    return !bodyHit || bodyHit.distance > (bladeHits[0]?.distance ?? camera.position.distanceTo(new THREE.Vector3(0.2, 0.375, 0.9 * side))) - 0.05;
  }

  function clearHover() {
    hoverBlade = false;
    car.bronze.emissive.setHex(0);
    $('bladeHint').hidden = true;
    $('partHint').hidden = true;
    canvas.style.cursor = 'grab';
  }
  const partGroups = { rear: car.rear, front: car.front, suspension: car.suspension, tub: car.tub, battery: car.battery };
  function partAt(px, py) {
    raycaster.setFromCamera({ x: (px / width) * 2 - 1, y: 1 - (py / height) * 2 }, camera);
    const hit = raycaster.intersectObject(x.layers > 0.01 ? car.root : car.rolling, true)[0];
    if (!hit) return;
    const parent = hit.object.parent;
    if (car.wheels.some((w) => w.spin === parent)) return 'tyres';
    if (car.links.includes(parent)) return 'coupling';
    if (car.blades.includes(parent)) return 'blade';
    if (parent === car.tub) {
      const p = hit.point;
      if (p.x < -0.11 && p.z > 0.12 && p.y > 0.45) return 'cockpit';
      if (p.x > -0.35 && p.x < 0.48 && abs(p.z) < 0.52 && p.y > 0.336) return 'seats';
    }
    return Object.keys(partGroups).find((name) => parent === partGroups[name]);
  }
  function orbit(dx, dy) {
    if (x.top > 0.001 || x.macro > 0 || detail) return;
    if (mode === 'show' && x.p > 0) setMode('cut');
    idle = false;
    tween = null;
    x.az += dx * (portrait ? 0.007 : 0.00425 * max(1, 1280 / width));
    x.el = clamp(x.el + dy * 0.004, -0.019, 1.48);
    pressed('outside', 'view', '');
    schedule();
  }
  function applyParallax() {
    if (mode === 'show' && x.p > 0) setMode('cut');
    x.az += parallax.az;
    x.el += parallax.el;
    parallax.x = parallax.y = parallax.az = parallax.el = 0;
    idle = false;
    tween = null;
    clearHover();
    schedule();
  }
  const pinchDist = () => {
    const [a, b] = [...pointers.values()];
    return hypot(a.x - b.x, a.y - b.y);
  };

  canvas.onpointerdown = (e) => {
    if (mode === 'power' || e.button !== 0 || x.top > 0.001) return;
    if (tween?.dolly && x.macro === 1 && performance.now() - tween.at >= 925) tween = null;
    if ((detail && tween) || (!detail && x.macro > 0)) return;
    const { clientX: px, clientY: py } = e;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: px, y: py });
    if (pointers.size === 2) {
      drag = { type: 'pinch', start: pinchDist(), zoom: x.zoom };
      return;
    }
    if (pointers.size > 1) return;
    if (detail) {
      drag = { type: 'detail', x: px, y: py, az: x.az, el: x.el };
      return;
    }
    const onVane = vaneHit(px, py);
    applyParallax();
    if (onVane && mode === 'show') setMode('cut');
    if (!$('parts').hidden) setPartsOpen(false);
    const side = cos(x.az) > 0 ? 1 : -1;
    const travel = max(40, min(width * (portrait ? 0.35 : 0.265), side > 0 ? width - px - 8 : px - 8));
    drag = {
      type: onVane ? 'vane' : 'orbit',
      x: px, y: py, px, py,
      start: x.p, travel, direction: side, moved: false, initial: { ...x },
    };
    canvas.style.cursor = onVane ? 'ew-resize' : 'grabbing';
  };
  canvas.onpointermove = (e) => {
    const { clientX: px, clientY: py } = e;
    if (drag) {
      pointers.set(e.pointerId, { x: px, y: py });
      const d = drag;
      if (d.type === 'detail') {
        if (!detail) return;
        const [, , , az, el] = PARTS[detail];
        const rel = atan2(sin(d.az - az), cos(d.az - az));
        x.az = az + clamp(rel + (px - d.x) * 0.0023, -0.39, 0.39);
        const lo = detail === 'cockpit' ? 0.76 : max(0.07, el - 0.22);
        x.el = clamp(d.el + (py - d.y) * 0.002, lo, min(el + 0.24, 1.48));
        schedule();
        return;
      }
      if (d.type === 'pinch') {
        if (pointers.size === 2) x.zoom = clamp((d.zoom * pinchDist()) / max(d.start, 1), detail ? 0.8 : 0.82, detail ? 1.62 : 2.4);
        schedule();
        return;
      }
      if (!d.moved && hypot(px - d.x, py - d.y) < 6) return;
      d.moved = true;
      if (detail) closeNote();
      if (d.type === 'vane') {
        scrubTo(d.start + ((px - d.x) * d.direction) / d.travel);
        const keep = smooth(abs(px - d.x) / d.travel, 0, 0.31);
        for (const k of Object.keys(HOME)) x[k] = lerp(d.initial[k], x[k], keep);
      } else {
        orbit(px - d.px, portrait && e.pointerType === 'touch' ? 0 : py - d.py);
      }
      d.px = px;
      d.py = py;
      return;
    }
    if (e.pointerType === 'touch' || mode === 'power') return;
    if (idle && !reduced) {
      parallax.x = (px / width - 0.5) * 0.207;
      parallax.y = (py / height - 0.5) * 0.069;
      schedule();
    }
    if (mode === 'cut' && x.p > 0.94 && !detail && !tween && $('parts').hidden) {
      const part = partAt(px, py);
      if (part) {
        setText('partHint', PARTS[part][0]);
        show('partHint', true);
        place($('partHint'), { x: clamp(px, 85, width - 85), y: max(py, 100) });
        canvas.style.cursor = 'pointer';
        return;
      }
    }
    show('partHint', false);
    if (vaneHit(px, py)) {
      $('bladeHint').hidden = false;
      place($('bladeHint'), { x: clamp(px, 80, width - 120), y: py });
      car.bronze.emissive.setHex(0x562209);
      canvas.style.cursor = 'ew-resize';
      hoverBlade = true;
      schedule();
    } else if (hoverBlade) {
      clearHover();
      schedule();
    }
  };
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (!drag || (drag.type === 'pinch' && pointers.size)) return;
    if (!drag.moved && e.type === 'pointerup') {
      if (drag.type === 'vane') setProgress(0.49);
      else if (drag.type === 'orbit' && mode === 'cut' && x.p > 0.94) {
        const part = partAt(e.clientX, e.clientY);
        if (part) openPart(part);
      }
    }
    if (drag.type === 'vane' && drag.moved && x.p === 0) resetView();
    drag = null;
    clearHover();
    schedule();
  }
  canvas.onpointerup = endPointer;
  canvas.onpointercancel = endPointer;
  canvas.onpointerleave = () => {
    if (!drag) {
      clearHover();
      schedule();
    }
  };
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'power') {
      e.preventDefault();
      zoomBy(Math.exp(-clamp(e.deltaY, -90, 90) * 0.0025));
    }
  }, { passive: false });

  $('modes').onclick = (e) => {
    const m = e.target.dataset.mode;
    if (m === 'show') resetView();
    if (m === 'cut') toggleSuspend();
    if (m === 'power') setPage('split');
  };
  $('reset').onclick = resetView;
  $('layers').onclick = () => setProgress(1, x.layers > 0.5 ? 0 : 1);
  $('suspend').onclick = () => setProgress(0.49);
  $('full').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  };
  document.addEventListener('fullscreenchange', () => {
    $('full').setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen');
  });
  $('range').onpointerdown = () => {
    rangeHeld = true;
    if (tween && (x.top > 0 || x.macro > 0)) scrubTo(x.p);
    tween = null;
    if (mode === 'show' && x.p > 0) setMode('cut');
    schedule();
  };
  for (const evt of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(evt, () => {
    rangeHeld = false;
  });
  $('range').onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (step) {
      e.preventDefault();
      scrubTo((Math.round(x.p * 100) + step) / 100);
    }
  };
  $('outside').onclick = (e) => {
    if (e.target.dataset.view) setView(e.target.dataset.view);
  };
  $('out').onclick = () => zoomBy(0.83);
  $('in').onclick = () => zoomBy(1.19);
  $('range').oninput = (e) => scrubTo(+e.target.value / 100);
  $('unpack').onclick = () => setProgress(1);
  $('pack').onclick = () => setProgress(0);
  $('partToggle').onclick = () => {
    if (detail) backAction();
    setPartsOpen($('parts').hidden);
  };
  $('hotspot').onclick = () => openPart('rear');
  const browse = (dir) => {
    const i = PART_ORDER.indexOf(detail) + dir;
    openPart(PART_ORDER[(i + PART_ORDER.length) % PART_ORDER.length]);
  };
  $('previous').onclick = () => browse(-1);
  $('next').onclick = () => browse(1);
  $('dismiss').onclick = backAction;
  $('inspect').onclick = () => setPage('split');
  $('tabs').onclick = (e) => {
    if (e.target.dataset.page) setPage(e.target.dataset.page);
  };
  $('turn').onclick = (e) => {
    if (e.target.dataset.turn) setTurn(e.target.dataset.turn);
  };
  $('flaps').onclick = (e) => {
    if (e.target.dataset.flap) setFlap(e.target.dataset.flap);
  };
  $('time').oninput = (e) => {
    launchTime = +e.target.value;
    launchRunning = false;
    schedule();
  };
  $('go').onclick = () => {
    if (launchTime >= SPEC.zero100) launchTime = 0;
    launchRunning = !launchRunning;
    launchEpoch = performance.now() - launchTime * 1000;
    schedule();
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      backAction();
      return;
    }
    if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey || mode === 'power') return;
    if (e.key === '+' || e.key === '=') zoomBy(1.18);
    if (e.key === '-') zoomBy(0.845);
    const move = { ArrowLeft: [-36, 0], ArrowRight: [36, 0], ArrowUp: [0, 19], ArrowDown: [0, -19] }[e.key];
    if (move) {
      e.preventDefault();
      orbit(...move);
    }
  });
  window.addEventListener('resize', resize);
  window.addEventListener('blur', () => {
    pointers.clear();
    drag = null;
    clearHover();
    schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      cancelAnimationFrame(raf);
      raf = 0;
    } else {
      const gap = performance.now() - (hiddenAt ?? performance.now());
      launchEpoch += gap;
      firstFrame += gap;
      if (tween) tween.at += gap;
      lastFrame = 0;
      schedule();
    }
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    fallback();
  });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  // ---- render loop ----
  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    const rawDt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
    lastFrame = now;
    const dt = clamp(rawDt, 0, 0.064);
    clock += dt;
    if (!firstFrame) firstFrame = now;

    if (tween) {
      const { start, goal, at, seconds, onEnd, dolly } = tween;
      const raw = clamp((now - at) / 1000 / seconds, 0, 1);
      const ne = dolly ? min(1, (raw * seconds) / 0.925) : raw;
      const hi = ne * ne * (3 - 2 * ne);
      const fn = goal.macro === 1 || ('top' in goal && start.top !== goal.top) ? hi : ne * ne * ne * (10 + ne * (-15 + 6 * ne));
      for (const k of Object.keys(goal)) x[k] = lerp(start[k], goal[k], k === 'p' ? hi : fn);
      if (goal.macro === 1 && start.macro < 1) x.el += 0.27 * sin(ne * PI) ** 2;
      if (start.macro === 1 && goal.macro === 1) {
        const dist = hypot(start.fx - goal.fx, start.fy - goal.fy, start.fz - goal.fz);
        const bump = sin(PI * ne) ** 2;
        const daz = abs(goal.az - start.az);
        x.span += min(0.95, dist * 0.39 + daz * 0.118) * bump;
        x.el += min(0.325, daz * 0.11 + dist * 0.063) * bump;
      }
      if (dolly) {
        const on = smooth(raw, 0.125, 0.465) * (1 - smooth(raw, 0.31, 1));
        x.az += dolly * on;
        x.zoom *= 1 - 0.104 * on;
      }
      if (raw === 1) {
        tween = null;
        onEnd?.();
      }
    }

    const ease = 1 - Math.exp(-dt * 8.6);
    const parallaxActive = idle && abs(parallax.az - parallax.x) + abs(parallax.el - parallax.y) > 4e-5;
    if (parallaxActive) {
      parallax.az = lerp(parallax.az, parallax.x, ease);
      parallax.el = lerp(parallax.el, parallax.y, ease);
    }
    let powerAnimating = false;
    if (mode === 'power') {
      const target = page === 'split' ? SPEC.share[turn].L : SPEC.flaps[flap];
      const k = page === 'split' ? 'share' : 'angle';
      if (page !== 'launch' && !tween && x[k] !== target) {
        powerAnimating = abs(x[k] - target) > 0.03 && !reduced;
        const rate = k === 'share' ? 1 - Math.exp(-dt * 12.8) : ease;
        x[k] = powerAnimating ? lerp(x[k], target, rate) : target;
      }
    }
    if (launchRunning) {
      launchTime = clamp((now - launchEpoch) / 1000, 0, SPEC.zero100);
      if (launchTime === SPEC.zero100) launchRunning = false;
    }
    const distance = ((100 / 3.6) * launchTime * launchTime) / (2 * SPEC.zero100);
    const layersN = smooth(x.layers, 0.34, 1);
    car.pose(x.p, x.angle, distance, layersN);

    const wn = x.tyreLight / max(x.service + x.tyreLight, 1e-4);
    serviceLight.position.set(0.17, 0.48, 1.49).lerp(serviceTarget, wn);
    serviceLight.intensity = 1.82 * x.service + 0.61 * x.tyreLight;
    for (const cover of car.covers) cover.position.y = cover.userData.baseY - 0.065 * x.service;

    const ei = x.p * (1 - smooth(x.layers, 0, 0.34));
    const shellVisible = ei < 0.47 || !shadowKey;
    car.shell.visible = shellVisible;
    for (const blade of car.blades) blade.visible = shellVisible;
    linkMats.forEach((mat, i) => {
      const u = (x.p - 0.62 - i * 0.073) / 0.116;
      const k = sin(PI * clamp(u, 0, 1));
      mat.emissive.setRGB(0.98 * k, 0.29 * k, 0.059 * k);
    });
    const gloom = smooth(ei, 0, 0.35) * (1 - smooth(ei, 0.59, 0.97));
    const q = smooth(ei, 0.367, 0.675);
    const seatGlow = 1 - 0.96 * gloom * (1 - 0.68 * q);
    const dim = gloom * (1 - 0.72 * q);
    biscuitMat.emissive.setRGB(0.085 * seatGlow, 0.064 * seatGlow, 0.041 * seatGlow);
    biscuitMat.color.setHex(0xffecd4).multiplyScalar(seatGlow);
    room.rise.value = smooth(x.p, 0.18, 0.62);
    room.gloom.value = gloom;
    room.road.value = distance;
    room.aerial.value = x.top;
    floor.material.opacity = 0.165 - 0.092 * gloom - 0.122 * layersN;
    scene.environmentIntensity = 0.68 - 0.45 * dim + 0.28 * x.macro;
    key.intensity = 1.76 - 1.29 * dim;
    fill.intensity = 0.7 - 0.37 * dim;
    kicker.intensity = 1.09 - 0.69 * dim;

    const sk = [x.p, x.layers, x.angle, x.service].join('/');
    if (sk !== shadowKey) {
      renderer.shadowMap.needsUpdate = true;
      shadowKey = sk;
    }
    const view = { ...x, layers: layersN, az: x.az + parallax.az, el: x.el + parallax.el };
    if (reduced && tween) Object.assign(view, tween.goal);
    aim(view, width, height, portrait, short);
    tubes(x, clock, reduced);
    let airStrength = 0;
    if (mode === 'show' && wind) airStrength = 1;
    if (mode === 'power' && page === 'aero') airStrength = x.air;
    const dustActive = dust(
      { ...x, shellLift: car.shell.position.y, vaneLift: car.blades[0].position.y },
      dt, airStrength, renderer.getPixelRatio(), reduced, portrait || short, quality
    );
    const rk = [sk, view.az, view.el, x.zoom, x.tx, x.ty, x.tz, x.macro, x.run, x.top, width, height, distance, hoverBlade].join('/');
    const pointScale = renderer.getPixelRatio() * (portrait ? 1 : clamp(width / 1280, 0.48, 1));
    const time = reduced ? 0 : ((now - firstFrame) / 1000) % 24;
    const dissolveActive = dissolve(ei, time, pointScale, portrait, quality, rk);
    if (rk !== reflectKey) {
      reflect(camera, x.top > 0.98);
      reflectKey = rk;
    }
    renderer.render(scene, camera);
    syncUI();
    if (!document.body.classList.contains('ready')) {
      document.body.classList.add('ready');
      if (tween) tween.at = performance.now() + 930;
    }

    const airAnimating = x.air > 0.001 && !reduced;
    if (drag || tween || rangeHeld) {
      if (perfActive && rawDt > 0 && rawDt < 0.18) perfSamples.push(rawDt);
      if (perfSamples.length >= 78) {
        if (perfSamples.reduce((a, b) => a + b, 0) / perfSamples.length > 0.029 && quality > 0.72) {
          quality *= 0.84;
          resize();
        }
        perfSamples.length = 0;
      }
    }
    perfActive = !!(tween || launchRunning || powerAnimating || parallaxActive || airAnimating || drag || rangeHeld || dustActive || (dissolveActive && !reduced));
    if (perfActive) schedule();
  }

  resize();
  if (!reduced) {
    idle = false;
    setMode('cut');
    Object.assign(x, scatterPath(0.49), { p: 0.49 });
    tweenTo({ ...idleView(), p: 0 }, 2.48, () => {
      setMode('show');
      idle = true;
    });
    tween.at = Infinity;
  }
}
