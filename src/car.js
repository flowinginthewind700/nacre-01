import * as THREE from 'three';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v, a, b) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// Build a closed lofted surface. profile(x, t) -> [y, z], t in [0,1) around the section.
function loft(x0, x1, nx, nt, profile, material, name) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= nx; i++) {
    const x = lerp(x0, x1, i / nx);
    for (let j = 0; j < nt; j++) {
      const [y, z] = profile(x, j / nt);
      pos.push(x, y, z);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nt; j++) {
      const a = i * nt + j;
      const b = i * nt + ((j + 1) % nt);
      const c = (i + 1) * nt + j;
      const d = (i + 1) * nt + ((j + 1) % nt);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name || '';
  return mesh;
}

// Superellipse section: squarish sides, domed top, flat floor.
function section(cy, hy, hz, nSide, nTop) {
  return (t) => {
    const a = t * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const z = hz * Math.sign(c) * Math.pow(Math.abs(c), nSide);
    const y = cy + hy * Math.sign(s) * Math.pow(Math.abs(s), s > 0 ? nTop : 0.62);
    return [y, z];
  };
}

function materials() {
  const pearl = new THREE.MeshPhysicalMaterial({
    name: 'Nacre • mica',
    color: 0xf3efe6,
    metalness: 0.32,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.3,
    iridescence: 0.28,
    iridescenceIOR: 1.3,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xfff2df),
  });
  const copper = new THREE.MeshPhysicalMaterial({
    name: 'Rose copper',
    color: 0xc07a3e,
    metalness: 1,
    roughness: 0.28,
    envMapIntensity: 1.5,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'Smoked glass',
    color: 0x07090e,
    metalness: 0.2,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.1,
  });
  const carbon = new THREE.MeshPhysicalMaterial({
    name: 'Carbon',
    color: 0x101318,
    metalness: 0.5,
    roughness: 0.48,
    envMapIntensity: 0.7,
  });
  const tunnel = new THREE.MeshPhysicalMaterial({
    name: 'Optical black',
    color: 0x0a0c12,
    metalness: 0.4,
    roughness: 0.34,
    envMapIntensity: 0.6,
    emissive: new THREE.Color(0x020204),
  });
  const alloy = new THREE.MeshPhysicalMaterial({
    name: 'Satin alloy',
    color: 0x3a3e46,
    metalness: 0.95,
    roughness: 0.32,
    envMapIntensity: 1.6,
  });
  const graphite = new THREE.MeshPhysicalMaterial({
    name: 'Turbine • graphite',
    color: 0x1c1f26,
    metalness: 0.9,
    roughness: 0.3,
    envMapIntensity: 2.0,
  });
  const tyre = new THREE.MeshPhysicalMaterial({
    name: 'Tyre • satin',
    color: 0x0b0c0e,
    metalness: 0.05,
    roughness: 0.82,
    envMapIntensity: 1.4,
  });
  const nickel = new THREE.MeshPhysicalMaterial({
    name: 'Nickel',
    color: 0xd9dade,
    metalness: 1,
    roughness: 0.22,
    envMapIntensity: 2.0,
  });
  const biscuit = new THREE.MeshPhysicalMaterial({
    name: 'Biscuit',
    color: 0xd9c4a2,
    metalness: 0.05,
    roughness: 0.62,
    emissive: new THREE.Color(0x161006),
    envMapIntensity: 0.6,
  });
  const tail = new THREE.MeshPhysicalMaterial({
    name: 'Vermilion',
    color: 0x30060a,
    emissive: new THREE.Color(0xff2438),
    emissiveIntensity: 2.2,
    roughness: 0.3,
    metalness: 0.2,
  });
  const drl = new THREE.MeshPhysicalMaterial({
    name: 'Daylight',
    color: 0x20242c,
    emissive: new THREE.Color(0xf4f7ff),
    emissiveIntensity: 2.4,
    roughness: 0.2,
  });
  const ruby = new THREE.MeshPhysicalMaterial({
    name: 'Ruby LED',
    color: 0x2a0508,
    emissive: new THREE.Color(0xff3b2e),
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });
  const titanium = new THREE.MeshPhysicalMaterial({
    name: 'Black titanium',
    color: 0x23262c,
    metalness: 0.9,
    roughness: 0.4,
    envMapIntensity: 1.2,
  });
  return { pearl, copper, glass, carbon, tunnel, alloy, graphite, tyre, nickel, biscuit, tail, drl, ruby, titanium };
}

// Body half-width / height envelope along the length.
function envelope(x) {
  // fender bulges near the axles
  const frontBulge = Math.exp(-Math.pow((x + 1.15) / 0.62, 2));
  const rearBulge = Math.exp(-Math.pow((x - 1.81) / 0.66, 2));
  const nose = smooth(x, -2.05, -1.55);
  const tail = 1 - smooth(x, 2.2, 2.63);
  let hz = 0.62 + 0.36 * frontBulge + 0.4 * rearBulge;
  hz *= 0.55 + 0.45 * nose;
  hz *= 0.62 + 0.38 * tail;
  // pull the middle sides in (the open side bridge)
  const bridge = Math.exp(-Math.pow((x - 0.35) / 0.95, 2));
  hz *= 1 - 0.16 * bridge;
  let top = 0.5 + 0.26 * frontBulge + 0.3 * rearBulge;
  top += 0.5 * Math.exp(-Math.pow((x - 0.05) / 0.85, 2)); // cockpit hump
  top *= 0.4 + 0.6 * nose;
  top = Math.min(top, 1.16);
  const bottom = 0.14 + 0.05 * bridge;
  return { hz, top, bottom };
}

function buildWheel(m, radius, width) {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);
  // tyre
  const tyreGeo = new THREE.TorusGeometry(radius - 0.05, 0.075, 20, 48);
  const tyreMesh = new THREE.Mesh(tyreGeo, m.tyre);
  tyreMesh.scale.set(1, 1, width / 0.15);
  spin.add(tyreMesh);
  // rim barrel
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius - 0.07, radius - 0.07, width * 0.82, 40, 1, true),
    m.graphite
  );
  rim.rotation.x = Math.PI / 2;
  spin.add(rim);
  // turbine spokes
  const spokes = 11;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, radius - 0.12, width * 0.5), m.alloy);
    blade.position.set(Math.cos(a) * (radius * 0.5), Math.sin(a) * (radius * 0.5), 0);
    blade.rotation.z = a + 0.5;
    spin.add(blade);
  }
  // hub + copper caliper
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, width * 0.9, 20), m.nickel);
  hub.rotation.x = Math.PI / 2;
  spin.add(hub);
  const caliper = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 12, 24, Math.PI * 1.2), m.copper);
  caliper.position.z = width * 0.32;
  root.add(caliper);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.12, radius - 0.12, 0.02, 36), m.titanium);
  disc.rotation.x = Math.PI / 2;
  spin.add(disc);
  return { root, spin, radius };
}

export function buildCar(scene) {
  const m = materials();
  const root = new THREE.Group();
  root.name = 'NACRE 01';
  scene.add(root);

  const rolling = new THREE.Group();
  rolling.name = 'Rolling assembly';
  root.add(rolling);

  // ---- dark tub / floor (stays grounded) ----
  const tub = new THREE.Group();
  tub.name = 'Monocoque';
  const tubMesh = loft(-1.9, 2.5, 40, 24, (x, t) => {
    const e = envelope(x);
    const cy = 0.3;
    return section(cy, 0.17, e.hz * 0.82, 0.7, 0.9)(t);
  }, m.carbon, 'Carbon tub');
  tub.add(tubMesh);
  rolling.add(tub);

  // battery pack
  const battery = new THREE.Group();
  battery.name = 'Battery';
  const pack = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 1.15), m.titanium);
  pack.position.set(0.25, 0.2, 0);
  battery.add(pack);
  rolling.add(battery);

  // motors + suspension links (anatomy targets)
  const rear = new THREE.Group(); rear.name = 'Rear motors';
  for (const s of [-1, 1]) {
    const mot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 24), m.alloy);
    mot.rotation.x = Math.PI / 2;
    mot.position.set(1.72, 0.45, s * 0.42);
    rear.add(mot);
  }
  rolling.add(rear);
  const front = new THREE.Group(); front.name = 'Front drive';
  const fmot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 24), m.alloy);
  fmot.rotation.x = Math.PI / 2;
  fmot.position.set(-1.12, 0.42, 0.05);
  front.add(fmot);
  rolling.add(front);
  const suspension = new THREE.Group(); suspension.name = 'Suspension';
  for (const [hx, hz] of [[-1.15, 0.855], [1.81, 0.835]]) {
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.05), m.nickel);
      arm.position.set(hx, 0.4, s * (hz - 0.2));
      arm.rotation.y = s * 0.3;
      suspension.add(arm);
    }
  }
  rolling.add(suspension);
  const links = [];
  for (const s of [-1, 1]) {
    const link = new THREE.Group(); link.name = 'Power links';
    const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 12), m.copper);
    lead.position.set(1.53, 0.43, s * 0.22);
    lead.rotation.z = 0.9;
    link.add(lead);
    rolling.add(link);
    links.push(link);
  }

  // ---- wheels ----
  const wheels = [];
  const wheelPos = [
    [-1.15, 0.855, 0.36, 0.24],
    [-1.15, -0.855, 0.36, 0.24],
    [1.81, 0.835, 0.38, 0.28],
    [1.81, -0.835, 0.38, 0.28],
  ];
  for (const [x, z, r, w] of wheelPos) {
    const wheel = buildWheel(m, r, w);
    wheel.root.position.set(x, r, z);
    rolling.add(wheel.root);
    wheels.push(wheel);
  }

  // ---- white upper body shell (lifts during scatter) ----
  const shell = new THREE.Group();
  shell.name = 'Coachwork';
  root.add(shell);

  const body = loft(-2.05, 2.63, 96, 40, (x, t) => {
    const e = envelope(x);
    const cy = (e.top + e.bottom) / 2;
    const hy = (e.top - e.bottom) / 2;
    return section(cy, hy, e.hz, 0.62, 0.78)(t);
  }, m.pearl, 'Nacre body');
  shell.add(body);

  // glass canopy over the cockpit
  const canopy = loft(-0.85, 1.0, 48, 32, (x, t) => {
    const h = 0.34 * Math.exp(-Math.pow((x - 0.05) / 0.72, 2));
    const w = 0.55 * Math.exp(-Math.pow((x - 0.05) / 0.8, 2)) + 0.12;
    const base = 0.72 + 0.1 * Math.exp(-Math.pow((x - 0.0) / 0.9, 2));
    return section(base + h * 0.4, h * 0.6 + 0.04, w, 0.8, 0.7)(t);
  }, m.glass, 'Canopy');
  shell.add(canopy);

  // dark side tunnels between the wheels
  for (const s of [-1, 1]) {
    const pod = loft(-0.55, 1.55, 40, 20, (x, t) => {
      const h = 0.3 * Math.exp(-Math.pow((x - 0.4) / 0.9, 2)) + 0.1;
      const base = 0.28;
      const w = 0.16;
      const zc = s * (0.86 - 0.1 * Math.exp(-Math.pow((x - 0.4) / 0.9, 2)));
      const [yy, zz] = section(base + h * 0.4, h * 0.5 + 0.03, w, 0.7, 0.8)(t);
      return [yy, zz + zc];
    }, m.tunnel, 'Side tunnel');
    shell.add(pod);
  }

  // copper blades sweeping up toward the rear on each side
  const blades = [];
  for (const s of [-1, 1]) {
    const blade = new THREE.Group();
    blade.name = 'Air channel';
    const ribbon = loft(-0.6, 1.3, 48, 12, (x, t) => {
      const rise = smooth(x, -0.6, 1.3);
      const y = 0.24 + 0.42 * rise;
      const zc = s * (0.9 - 0.06 * rise);
      const th = 0.05;
      const [yy, zz] = section(y, th, 0.05, 0.6, 0.6)(t);
      return [yy, zz + zc];
    }, m.copper, 'Copper vane');
    blade.add(ribbon);
    root.add(blade);
    blades.push(blade);
  }

  // rear flaps + covers
  const flaps = [];
  const covers = [];
  const flapMat = m.pearl.clone();
  for (const s of [-1, 1]) {
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.5), flapMat);
    flap.position.set(2.35, 0.72, s * 0.5);
    root.add(flap);
    flaps.push(flap);
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.3), m.carbon);
    cover.position.set(1.9, 0.62, s * 0.55);
    cover.userData.baseY = 0.62;
    root.add(cover);
    covers.push(cover);
  }

  // tail light bar + front DRLs
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.5), m.tail);
  tailBar.position.set(2.6, 0.6, 0);
  shell.add(tailBar);
  for (const s of [-1, 1]) {
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.02), m.drl);
    drl.position.set(-1.95, 0.42, s * 0.62);
    drl.rotation.x = s * 0.2;
    shell.add(drl);
  }

  // seats + cockpit (interior, visible in anatomy)
  const seatsGroup = new THREE.Group(); seatsGroup.name = 'Seats';
  for (const s of [-1, 1]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.3), m.biscuit);
    seat.position.set(0.25, 0.62, s * 0.3);
    seat.rotation.z = -0.15;
    seatsGroup.add(seat);
  }
  rolling.add(seatsGroup);
  const cockpit = new THREE.Group(); cockpit.name = 'Cockpit';
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 24), m.graphite);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(-0.24, 0.62, 0.3);
  cockpit.add(hub);
  rolling.add(cockpit);

  // shadows
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !o.material.transparent;
      o.receiveShadow = !o.material.transparent;
    }
  });

  const [, l, c, h] = [0, 0.18, 0.62, 0.86, 1];
  function pose(p, angle, speed, layers) {
    const g = smooth(p, l, c);
    const mm = smooth(p, 0, l);
    shell.position.y = g * 1.745;
    for (let b = 0; b < 2; b++) {
      const s = b === 0 ? 1 : -1;
      blades[b].position.set(0, g * 1.1, s * 0.184 * mm);
      flaps[b].rotation.z = THREE.MathUtils.degToRad(angle);
      covers[b].position.z = s * (0.55 + 0.193 * smooth(p, c, h));
    }
    for (const w of wheels) w.spin.rotation.z = speed / w.radius;
  }

  return {
    root, rolling, shell, blades, flaps, covers, wheels,
    tub, battery, rear, front, suspension, links,
    seats: seatsGroup, cockpit,
    bronze: m.copper,
    biscuitMat: m.biscuit,
    pose,
    materials: m,
  };
}
