import * as THREE from 'three';

const { sin, PI, max, min, floor } = Math;

function tube(parent, points, radius, color) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 82, radius, 5, false),
    new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false, depthWrite: false })
  );
  parent.add(mesh);
  return mesh;
}

// Streamline tubes + rear torque half-shafts.
function buildTubes(car, scene) {
  const air = new THREE.Group();
  air.name = 'Air paths';
  car.root.add(air);
  const tubes = [];
  const bendable = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const lift = k * 0.037;
      const path = [
        [-2.56, 0.29 + lift, 1.09],
        [-1.22, 0.38 + lift, 1.105],
        [-0.6, 0.324 + lift, 1.016],
        [-0.21, 0.384 + lift, 0.927],
        [0.62, 0.447 + lift, 0.945],
        [0.99, 0.536 + lift, 0.974],
        [1.45, 0.63 + lift, 1.082],
        [2.59, 0.705 + lift, 1.116],
      ];
      tubes.push(tube(air, path.map(([x, y, z]) => [x, y, z * side]), 0.0036, k === 0 ? 0xfcb37c : 0xfffaf1));
    }
    const floorPath = [
      [-2.44, 0.05],
      [-1.52, 0.045],
      [1.7, 0.045],
      [2.25, 0.17],
      [2.7, 0.23],
    ];
    tubes.push(tube(air, floorPath.map(([x, y]) => [x, y, 0.52 * side]), 0.004, 0xfff4d6));
    for (const z of [0.182, 0.365, 0.502]) {
      const deck = tube(
        air,
        [
          [0.31, 1.245, z * side],
          [1.17, 0.963, z * side],
          [1.75, 0.828, z * side],
          [2.45, 0.787, z * side],
          [2.83, 0.81, z * side],
        ],
        0.0042,
        0xfff8e4
      );
      bendable.push([deck, deck.geometry.attributes.position.clone()]);
      tubes.push(deck);
    }
  }

  const torque = new THREE.Group();
  torque.name = 'Rear torque';
  car.root.add(torque);
  const shafts = [1, -1].map((side) => {
    const holder = new THREE.Group();
    holder.name = 'Half shaft';
    holder.position.set(1.81, 0.631, 0.255 * side);
    const geo = new THREE.PlaneGeometry(0.09, 0.52);
    geo.rotateX(-PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
          varying float vAcross;
          void main() {
            vAcross = uv.x * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vAcross;
          void main() {
            float d = abs(vAcross);
            vec3 copper = vec3(0.99, 0.34, 0.11);
            vec3 highlight = vec3(1.0, 0.88, 0.69);
            vec3 color = mix(highlight, copper, smoothstep(0.08, 0.36, d));
            float opacity = 1.0 - smoothstep(0.43, 1.0, d);
            gl_FragColor = vec4(color, opacity);
          }`,
      })
    );
    mesh.position.z = side * 0.26;
    holder.add(mesh);
    torque.add(holder);
    return mesh;
  });

  let lastAngle = -1;
  return function update(state, time, reduced) {
    const f = state.air;
    air.visible = f > 0.002;
    torque.visible = state.top > 0.87;
    if (torque.visible) {
      shafts[0].scale.z = state.share / 65;
      shafts[1].scale.z = (100 - state.share) / 65;
    }
    if (!air.visible) return;
    if (lastAngle !== state.angle) {
      for (const [mesh, orig] of bendable) {
        const pos = mesh.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = orig.getX(i);
          pos.setY(i, orig.getY(i) + max(x - 1.75, 0) * sin((state.angle * PI) / 180) * 1.19);
        }
        pos.needsUpdate = true;
        mesh.frustumCulled = false;
      }
      lastAngle = state.angle;
    }
    tubes.forEach((mesh, i) => {
      mesh.material.opacity = f * 0.27;
      const phase = reduced ? 0.54 : (time * 0.56 + i * 0.035) % 1.42;
      const start = reduced ? 0 : max(0, floor(82 * (phase - 0.42)));
      const count = reduced ? 82 : min(82, floor(82 * phase));
      mesh.geometry.setDrawRange(start * 30, max(0, count - start) * 30);
    });
  };
}

const dustVertex = /* glsl */ `
  uniform float clockTime, progress, lift, vane, wing, strength, dpr, push, spread;
  attribute vec4 pattern;
  varying vec4 vTint;
  const float TAU = 6.2831853;
  float hill(float x, float center, float w) {
    float d = (x - center) / w;
    return exp(-d * d);
  }
  void main() {
    float side = position.y;
    float key = position.z;
    float phase = pattern.x;
    float seed = pattern.y;
    float ribbon = pattern.z;
    float option = pattern.w;
    // Three streamline families share one draw, split at the nose.
    float speed = 0.121 + 0.021 * seed + 0.026 * ribbon;
    float advect = fract(position.x + clockTime * speed + progress * 0.405);
    float x = mix(-4.42, 4.42, advect);
    float turn = smoothstep(0.60, 2.7, x);
    float wide = smoothstep(0.9, 3.84, abs(x));
    float gap = 1.0 - smoothstep(0.51, 1.36, abs(x - 0.18));
    float front = hill(x, -1.19, 0.70);
    float back = hill(x, 1.74, 0.6);
    float rise = smoothstep(0.46, 1.46, x);
    float t = clockTime * 1.15;
    float angle = phase * TAU + x * (1.82 + 0.6 * ribbon) - t * 0.73 + 0.4 * sin(x * 3.0 - t);
    float curl = sin(angle + 3.6 * turn + ribbon * TAU);
    float breakUp = sin(1.51 * x - t + ribbon * TAU);
    float stream = sin(4.2 * x - t * 1.47 + phase * TAU);
    float scatter = (key - 0.5) * 2.0 * smoothstep(0.14, 0.74, seed);
    float mist = option > 0.80 ? 1.0 : 0.0;
    float filament = 1.0 - smoothstep(0.20, 0.27, seed);
    float width = (0.024 + 0.037 * wide + 0.043 * turn) * (1.0 + 3.7 * mist) * (1.0 - 0.85 * filament);
    float drift = width * (0.48 * scatter + 0.57 * sin(angle + seed * 3.0));
    float turbulence = spread * (0.65 + 0.8 * wing) * turn;
    float y, z;
    float tintKey = ribbon;
    float alpha = 1.0;
    if (option < 0.54 || (option > 0.80 && ribbon < 0.59)) {
      // Side sheet: converges on the copper vane, then braids into the wake.
      y = 0.405 + 0.065 * x + 0.133 * front + 0.254 * rise + 0.101 * back;
      y += 0.22 * hill(x, -3.1, 1.12) + 0.12 * turn;
      y += (0.048 + 0.104 * wide + 0.095 * turn) * curl + drift;
      y += 0.071 * sin(2.15 * x - 0.54 * t) * (1.0 - gap);
      y += vane * (0.54 + 0.34 * gap) + 0.20 * lift * (1.0 - gap) * turn;
      y += breakUp * (0.036 + 0.28 * turbulence) + 0.036 * stream * wide;
      z = 1.095 + 0.106 * front + 0.11 * back - 0.165 * gap + 0.212 * vane;
      z += (0.101 + 0.138 * wide) * cos(angle) + 0.127 * scatter + 0.235 * turn * breakUp;
      z += 0.19 * mist * sin(phase * TAU + 5.0 * x);
      alpha *= 1.0 - 0.75 * front;
    } else if (option < 0.755 || option > 0.80) {
      // Canopy sheet: wraps the glass; both tail flaps deflect its wake.
      float roof = hill(x, -0.09, 1.59);
      y = 0.426 + 0.89 * roof + 0.208 * front + 0.197 * back + 0.159 * rise;
      y += 0.061 + 0.041 * curl + drift + 0.07 * wide * sin(x * 2.0 + t + ribbon * 4.0);
      y += lift * (0.96 + 0.083 * breakUp);
      y += max(0.0, x - 1.71) * (0.064 + wing * 0.65) + 0.18 * turbulence * stream;
      z = 0.084 + 0.664 * phase + 0.256 * scatter + 0.08 * sin(2.0 * x - t) + 0.13 * turn * curl;
      alpha *= 0.85;
      tintKey = 1.0 - ribbon;
    } else {
      // Underfloor sheet.
      y = 0.065 + 0.028 * curl + 0.13 * wide + 0.231 * turn + 0.18 * drift;
      z = 0.22 + 0.706 * phase + 0.18 * scatter;
      alpha *= 0.58;
    }
    y += push * hill(x, 0.16, 1.36) * (0.067 + 0.11 * phase);
    float entrance = smoothstep(-4.4, -2.08, x);
    float exitFade = 1.0 - smoothstep(2.22, 4.32, x);
    float glint = pow(max(0.0, sin(clockTime * 4.7 + seed * 56.0 + key * 12.0)), 14.0);
    float edge = smoothstep(0.0, 0.09, advect) * (1.0 - smoothstep(0.87, 1.0, advect));
    float frontEdge = 9.9 * strength - 4.4;
    alpha *= entrance * exitFade * edge * strength * (1.0 - smoothstep(frontEdge - 2.0, frontEdge, x));
    alpha *= mix(0.62, 0.91, seed) * mix(1.0, 0.50, mist);
    alpha *= 0.72 + 0.28 * sin(x * 4.1 - 3.8 * t + phase * TAU);
    alpha *= 0.69 + 0.48 * filament;
    vec3 pearl = mix(vec3(1.0, 0.848, 0.681), vec3(1.0, 0.99, 0.954), seed);
    vec3 copper = mix(vec3(0.323, 0.104, 0.062), vec3(0.91, 0.495, 0.246), key);
    vec3 color = mix(copper, pearl, smoothstep(0.18, 0.56, tintKey));
    color = mix(color, vec3(1.0, 0.978, 0.931), glint * 0.89);
    vTint = vec4(color, alpha);
    vec4 view = modelViewMatrix * vec4(x, max(0.032, y), z * side, 1.0);
    gl_Position = projectionMatrix * view;
    vTint.a *= 1.0 - smoothstep(0.42, 0.65, abs(gl_Position.y / gl_Position.w));
    float diameter = 0.95 + 1.23 * key * key + 1.19 * glint + 0.48 * mist * seed;
    gl_PointSize = clamp(dpr * diameter * 10.0 / max(1.0, -view.z), 1.0, 7.5);
  }
`;

const dustFragment = /* glsl */ `
  varying vec4 vTint;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float coverage = 1.0 - smoothstep(0.21, 1.0, dot(uv, uv));
    gl_FragColor = vec4(vTint.rgb, vTint.a * coverage);
  }
`;

function buildDust(scene) {
  const COUNT = 180000;
  let seed = 30315;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const positions = new Float32Array(COUNT * 3);
  const pattern = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = rand();
    positions[i * 3 + 1] = i % 2 === 0 ? 1 : -1;
    positions[i * 3 + 2] = rand();
    const lane = floor(rand() * 13);
    pattern[i * 4] = (lane + rand() * 0.048) / 13;
    pattern[i * 4 + 1] = rand();
    pattern[i * 4 + 2] = ((lane * 7) % 13) / 13;
    pattern[i * 4 + 3] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('pattern', new THREE.BufferAttribute(pattern, 4));
  const uniforms = {};
  for (const name of ['clockTime', 'progress', 'lift', 'vane', 'wing', 'strength', 'dpr', 'push', 'spread']) {
    uniforms[name] = { value: 0 };
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: dustVertex,
    fragmentShader: dustFragment,
    depthWrite: false,
    transparent: true,
    depthTest: true,
    toneMapped: false,
  });
  const points = new THREE.Points(geo, material);
  points.name = 'Pearl slipstream';
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.visible = false;
  scene.add(points);

  let level = 0;
  let clock = 0;
  return function update(state, dt, target, dpr, reduced, mobile, quality) {
    const rate = 1 - Math.exp(-dt * (target > level ? 8.3 : 6.1));
    level = reduced ? target : level + (target - level) * rate;
    if (Math.abs(target - level) < 0.002) level = target;
    points.visible = level > 0.002 && state.top < 0.1 && state.layers < 0.055;
    if (!points.visible) return false;
    if (!reduced) clock += dt;
    geo.setDrawRange(0, floor((mobile ? 84000 : COUNT) * quality));
    uniforms.clockTime.value = reduced ? 0 : clock;
    uniforms.progress.value = state.p;
    uniforms.lift.value = state.shellLift;
    uniforms.vane.value = state.vaneLift;
    uniforms.wing.value = state.angle / 32;
    uniforms.strength.value = level * (mobile ? 0.66 : 1);
    uniforms.dpr.value = dpr * (mobile ? 0.71 : 1);
    uniforms.push.value = 4 * state.p * (1 - state.p);
    uniforms.spread.value = 0.64 + 0.58 * state.air;
    return !reduced;
  };
}

export function buildAirflow(car, scene) {
  return { tubes: buildTubes(car, scene), dust: buildDust(scene) };
}
