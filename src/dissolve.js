import * as THREE from 'three';

// World-space threshold at which a point of the body lets go. Sweeping `sweep`
// past this value peels the surface; the same field drives particle birth, so
// the effect is a pure function of the slider and reverses exactly.
const peelField = /* glsl */ `
  uniform float sweep;
  float peelAt(vec3 p) {
    float ridge = sin(5.3 * p.z + 2.2 * p.x) + 0.44 * sin(12.0 * p.y - p.x * 7.0 + 3.0 * p.z);
    float detail = sin(25.0 * p.x + 12.0 * p.y) * cos(31.0 * p.z) + 0.5 * sin(91.0 * p.z + 61.0 * p.y);
    float along = clamp(0.5 - p.x * 0.206, 0.0, 1.0);
    float heightMix = mix(0.32, 1.0, smoothstep(0.34, 0.83, p.y));
    return 0.044 + 0.312 * along + 0.038 * (0.52 - p.y) + heightMix * (0.007 * ridge + 0.003 * detail);
  }
`;

// Patch a physical material so fragments peel away and glow copper at the parting line.
export function patchPeel(material, sweep, depthOnly = false) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sweep = sweep;
    shader.vertexShader =
      'varying vec3 vWorld;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader =
      peelField +
      'varying vec3 vWorld;\n' +
      shader.fragmentShader.replace(
        'void main() {',
        `void main() {
          float parting = peelAt(vWorld) - sweep;
          if (sweep > 0.0 && parting < 0.0) discard;`
      );
    if (!depthOnly) {
      const hot = material.name === 'Nacre • mica' || material.name === 'Rose copper';
      shader.uniforms.edgeGain = { value: hot ? 0.68 : 0.16 };
      shader.fragmentShader =
        'uniform float edgeGain;\n' +
        shader.fragmentShader.replace(
          '#include <colorspace_fragment>',
          `#include <colorspace_fragment>
          if (sweep > 0.0 && parting < 0.010) {
            float flare = 1.0 - smoothstep(0.0, 0.0042, parting);
            float grain = fract(sin(dot(floor(vWorld * 465.0), vec3(7.31, 13.17, 37.53))) * 3265.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.59 + 0.23 * flare, 0.38 + 0.28 * flare), flare * edgeGain * (0.48 + 0.52 * grain));
          }`
        );
    }
  };
  material.customProgramCacheKey = () => (depthOnly ? 'peelDepth' : 'peelBody');
  material.needsUpdate = true;
}

// Per-finish particle colour family and sampling density.
const FINISH = new Map([
  ['Nacre • mica', [1, 1]],
  ['Smoked glass', [0.34, 0.72]],
  ['Rose copper', [2, 1.62]],
  ['Nickel', [2, 2.3]],
  ['Daylight', [1, 10]],
  ['Satin alloy', [0.37, 0.5]],
  ['Vermilion', [2, 5]],
  ['Ruby LED', [2, 4]],
  ['Optical black', [0.35, 0.46]],
  ['Carbon', [0.28, 0.28]],
  ['Black titanium', [0.33, 0.48]],
]);

// Area-weighted surface sampling of the shell + copper blades into point attributes.
export function sampleSurface(car, count) {
  const chunks = [];
  let total = 0;
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  for (const group of [car.shell, ...car.blades]) {
    group.updateWorldMatrix(true, true);
    group.traverse((mesh) => {
      const finish = FINISH.get(mesh.material?.name);
      if (!mesh.isMesh || !finish) return;
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      const cum = new Float64Array(pos.count / 3);
      for (let i = 0; i < pos.count; i += 3) {
        va.fromBufferAttribute(pos, i);
        vb.fromBufferAttribute(pos, i + 1).sub(va);
        vc.fromBufferAttribute(pos, i + 2).sub(va);
        total += vb.cross(vc).length() * finish[1];
        cum[i / 3] = total;
      }
      chunks.push({ position: pos.array, normal: nor.array, cum, finish: finish[0], area: total });
      geo.dispose();
    });
  }

  const positions = new Float32Array(count * 3);
  const normals = new Int8Array(count * 3);
  const variation = new Uint8Array(count * 4);
  let seed = 16333;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let ci = 0;
  let ti = 0;
  for (let g = 0; g < count; g++) {
    const target = ((g + rand()) * total) / count;
    while (target > chunks[ci].area) {
      ci++;
      ti = 0;
    }
    const { position, normal, cum, finish } = chunks[ci];
    while (target > cum[ti]) ti++;
    // Spread the draw order so any prefix of the buffer covers the whole car.
    const slot = (g * 104729) % count;
    const r1 = Math.sqrt(rand());
    const u = r1 * rand();
    const v = r1 - u;
    const w = 1 - r1;
    for (let k = 0; k < 3; k++) {
      const o = ti * 9 + k;
      positions[slot * 3 + k] = w * position[o] + u * position[o + 3] + v * position[o + 6];
      normals[slot * 3 + k] = Math.round(127 * (w * normal[o] + u * normal[o + 3] + v * normal[o + 6]));
    }
    variation[slot * 4] = rand() * 256;
    variation[slot * 4 + 1] = rand() * 256;
    variation[slot * 4 + 2] = rand() * 256;
    variation[slot * 4 + 3] = finish * 125;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geo.setAttribute('variation', new THREE.BufferAttribute(variation, 4, true));
  return geo;
}

const particleVertex =
  peelField +
  /* glsl */ `
  attribute vec4 variation;
  uniform float time, scale;
  varying vec4 vCrystal;
  const float TAU = 6.2831853;
  void main() {
    vec3 p = position;
    float birth = peelAt(p);
    float age = sweep - birth;
    if (age < -0.016 || sweep > 0.999) {
      gl_Position = vec4(-3.0, 0.0, 1.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    float a = variation.x, b = variation.y, c = variation.z;
    float family = variation.w;
    float gleam = pow(max(0.0, cos(time * (TAU / 3.0) + a * 315.0 + position.x * 11.0)), 16.0);
    float side = sign(p.z);
    float stream = step(0.67, c);
    float fine = step(0.976, b);
    float turn = (p.x + 0.9 * p.y) * 1.68 + 2.35 * p.z;
    // When this grain joins the broad release (streams leave almost immediately).
    float maturity = 0.378 + 0.155 * birth + 0.092 * b + 0.048 * sin(turn) + 0.113 * a;
    maturity = mix(maturity, birth + 0.015, stream);
    float t = clamp((sweep - maturity) / (0.99 - maturity), 0.0, 1.0);
    float skim = smoothstep(0.0, 0.22, age);
    float release = t * t * (3.0 - 2.0 * t);
    float loft = sqrt(release);
    float wind = time * (TAU / 12.0);
    float phase = TAU * floor(9.0 * a) / 9.0 + wind + turn * 0.39;
    float radius = (0.04 + 0.21 * b + 0.098 * sin(phase + p.y * 2.0)) * loft;
    float spray = 0.06 + 0.72 * pow(c, 6.0) + 0.27 * a;
    float plume = smoothstep(0.34, 0.97, c);
    float fold = phase + 4.1 * loft + 1.5 * sin(2.0 * t + turn * 0.28);
    vec3 drift = vec3(a - 0.5, b - 0.5, fract(a * 11.0 + b * 31.0) - 0.5);
    // First contact: a shallow skim along the paint, then the skin unspools.
    p += drift * (0.015 + 0.05 * pow(c, 3.0)) * skim;
    p += normal * (0.008 + 0.036 * b + 0.015 * sin(phase + wind)) * skim;
    p += normal * (0.31 + 0.44 * spray) * loft;
    p.x += loft * (0.18 + 0.68 * spray + sin(fold) * 0.31) + release * (2.2 + 2.6 * a);
    p.y += loft * (0.22 + 0.72 * spray + 0.42 * sin(fold) + 0.34 * cos(turn - 0.5 * wind));
    p.z += side * (loft * 0.22 + release * (0.75 + cos(fold))) + loft * 0.54 * cos(phase + turn);
    p += drift * loft * (0.12 + 0.82 * plume + 0.54 * fine);
    p.y += release * (0.61 + 0.42 * cos(p.x * 2.1 + fold)) + radius * sin(5.0 * loft + phase);
    p.z += radius * cos(5.0 * loft + phase);
    // A share of each panel winds into fine helical filaments along the body axis.
    float line = step(0.788, c);
    float jet = smoothstep(0.024, 0.252, age) * line;
    float lane = floor(b * 7.0);
    float strand = fract(b * 7.0) - 0.5;
    float group = floor(lane / 3.0);
    float theta = 0.25 * lane + 2.2 * group + wind;
    float hx = position.x + 0.9 * (a - 0.5) + 0.46 * sweep + 1.61 * release;
    float curl = theta + 1.92 * hx + 0.74 * cos(1.52 * hx + wind) + strand * 0.15;
    float hr = (0.127 + 0.31 * release + 0.072 * sin(1.45 * hx - 1.5 * wind)) * smoothstep(-2.56, -0.4, hx);
    float ridge = 0.77 + 0.41 * exp(-pow(abs(hx * 0.81), 2.0)) + 0.28 * sweep + 0.32 * release;
    float width = 0.018 + 0.49 * strand * strand;
    vec3 tube = vec3(hx,
      ridge + hr * sin(curl) + 0.058 * lane / 7.0 + 0.102 * sin(2.06 * hx - 0.5 * wind),
      0.36 + 0.37 * cos(curl) + 0.13 * sin(hx * 1.7 + wind) + 0.55 * strand * strand);
    tube += drift * width;
    float crest = smoothstep(0.44, 0.61, sweep) * (1.0 - smoothstep(0.69, 0.88, sweep));
    tube.y -= crest * 0.09;
    tube.z += crest * 0.23 * cos(phase + hx * 1.2);
    p = mix(p, tube, jet);
    float carry = smoothstep(0.42, 0.72, sweep) * (1.0 - smoothstep(0.73, 0.97, sweep));
    p.y += carry * (1.0 - jet) * (0.16 + 0.32 * plume) * smoothstep(0.09, 0.77, loft);
    p.y = max(0.012, p.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec3 N = normalize(normalMatrix * normal);
    float rim = pow(1.0 - abs(dot(N, normalize(-mv.xyz))), 2.3);
    float lit = 0.4 + 0.60 * abs(N.y);
    float champagne = smoothstep(0.78, 0.81, family);
    float glass = 1.0 - smoothstep(0.21, 0.42, family);
    vec3 pearl = mix(vec3(0.46, 0.60, 0.89), vec3(1.0, 0.97, 0.91), 0.48 + 0.50 * sin(turn + 4.0 * N.y));
    vec3 embers = mix(vec3(1.0, 0.20, 0.055), vec3(1.0, 0.79, 0.46), 0.92 * a);
    vec3 ink = vec3(0.24, 0.32, 0.54);
    vec3 color = mix(pearl, ink, 0.71 * glass);
    color = mix(color, embers, max(champagne, step(0.97, c)));
    color = mix(color, vec3(1.0, 0.38, 0.13), 0.9 * (1.0 - smoothstep(0.0, 0.015, age)));
    color = mix(color, vec3(1.0, 0.98, 0.89), gleam * 0.65);
    float alpha = (0.24 + 0.61 * rim + 0.22 * lit) * (1.0 - 0.52 * glass) * (1.0 - 0.55 * loft);
    alpha *= smoothstep(-0.016, 0.009, age) * (1.0 - smoothstep(0.72 + 0.12 * b, 0.993, sweep));
    alpha *= 0.44 + 0.43 * a + 0.57 * gleam;
    float tail = smoothstep(0.9, 1.9, position.x);
    alpha *= mix(1.0, 0.66, tail * (1.0 - loft));
    alpha *= (1.0 + 0.31 * champagne) * (1.0 - 0.53 * jet);
    alpha *= 1.0 + crest * (0.13 + jet * 1.48);
    color = mix(color, mix(vec3(0.40, 0.55, 0.95), vec3(1.0, 0.41, 0.19), step(5.0, lane)), jet * 0.91);
    float size = 0.77 + 0.65 * b + 0.59 * loft + 0.78 * gleam + 1.5 * fine * (gleam + 0.21);
    size += 0.21 * champagne;
    float spark = step(0.984, b) * step(0.83, a) * pow(gleam, 2.0);
    size += spark * 3.0;
    alpha += spark * alpha;
    gl_PointSize = clamp(size * scale * 9.3 / (-mv.z), 1.0, 7.0);
    gl_Position = projectionMatrix * mv;
    float frame = abs(gl_Position.y / gl_Position.w);
    alpha *= 1.0 - smoothstep(0.45, 0.81, frame) * max(loft, jet);
    alpha *= 1.0 - smoothstep(0.67, 0.9, frame);
    vCrystal = vec4(color, alpha);
  }
`;

const particleFragment = /* glsl */ `
  uniform sampler2D chassis;
  uniform vec2 pixel;
  uniform float reveal;
  varying vec4 vCrystal;
  void main() {
    vec2 q = 2.0 * gl_PointCoord - 1.0;
    float d = dot(q, q);
    float falloff = (1.0 - smoothstep(0.04, 1.0, d)) * (1.0 - 0.64 * d);
    float opacity = clamp(vCrystal.a * falloff, 0.0, 0.95);
    if (reveal > 0.0) {
      vec2 uv = gl_FragCoord.xy * pixel;
      float body = texture2D(chassis, uv).r;
      float surround = textureLod(chassis, uv, 2.0).r;
      opacity *= 1.0 - reveal * (body * 0.66 + surround * 0.34);
    }
    gl_FragColor = vec4(vCrystal.rgb * opacity, opacity);
  }
`;

// White silhouette of the grounded chassis, used to occlude grains behind the body.
function makeChassis(scene, car, renderer, camera) {
  car.rolling.traverse((o) => o.layers.enable(2));
  const target = new THREE.WebGLRenderTarget(512, 288, {
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
  });
  const white = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  const black = new THREE.Color(0x000000);
  let lastKey = '';
  function update(key) {
    if (lastKey === key) return;
    const bg = scene.background;
    const override = scene.overrideMaterial;
    const mask = camera.layers.mask;
    const shadowFlag = renderer.shadowMap.needsUpdate;
    const prevTarget = renderer.getRenderTarget();
    camera.layers.set(2);
    scene.background = black;
    scene.overrideMaterial = white;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(target);
    try {
      renderer.render(scene, camera);
      lastKey = key;
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.needsUpdate = shadowFlag;
      scene.background = bg;
      scene.overrideMaterial = override;
      camera.layers.mask = mask;
    }
  }
  return { texture: target.texture, update };
}

export function makeDissolve(scene, car, renderer, camera) {
  const sweep = { value: 0 };
  const patched = new Set();
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  patchPeel(depthMat, sweep, true);
  for (const group of [car.shell, ...car.blades]) {
    group.traverse((o) => {
      if (o.isMesh) {
        o.customDepthMaterial = depthMat;
        patched.add(o.material);
      }
    });
  }
  for (const mat of patched) patchPeel(mat, sweep);

  const FULL = 720000;
  const geo = sampleSurface(car, FULL);
  const chassis = makeChassis(scene, car, renderer, camera);
  const uniforms = {
    sweep,
    time: { value: 0 },
    scale: { value: 1 },
    chassis: { value: chassis.texture },
    pixel: { value: new THREE.Vector2() },
    reveal: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    uniforms,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.name = 'Dissolving coachwork';
  scene.add(points);

  const smooth = (v, a, b) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  // Returns true while the particle field still needs animating.
  return function update(value, time, scale, mobile, quality, cacheKey) {
    sweep.value = value;
    points.visible = value > 0.001 && value < 0.995;
    if (!points.visible) return false;
    uniforms.reveal.value = 0.9 * smooth(value, 0.265, 0.596) * (1 - smooth(value, 0.84, 0.98));
    if (uniforms.reveal.value > 0) {
      chassis.update(cacheKey);
      uniforms.pixel.value.set(1 / renderer.domElement.width, 1 / renderer.domElement.height);
    }
    geo.setDrawRange(0, Math.round((mobile ? 240000 : FULL) * quality));
    uniforms.time.value = time;
    uniforms.scale.value = scale * (mobile ? 0.61 : 1);
    return true;
  };
}
