import * as THREE from 'three';

const { sin, cos, PI } = Math;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (v, a, b) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// A soft rectangular band: full strength inside |x-center|<half, feathered edge.
function band(x, center, half, feather) {
  return 1 - smooth(Math.abs(x - center), half, half + feather);
}

// Procedural equirectangular studio environment (float HDR-ish) for paint reflections.
export function makeEnvironment() {
  const W = 1024;
  const H = 512;
  const data = new Float32Array(W * H * 4);
  for (let row = 0; row < H; row++) {
    const el = PI * ((row + 0.5) / H - 0.5); // -pi/2 .. pi/2
    const sy = sin(el);
    const cy = cos(el);
    for (let col = 0; col < W; col++) {
      const az = 2 * PI * ((col + 0.5) / W - 0.5);
      const sx = sin(az) * cy;
      const sz = cos(az) * cy;
      // Ambient dome: brighter overhead, cooler toward the floor.
      const sky = 0.098 + 0.2 * smooth(sy, 0.4, 0.95);
      const ground = 0.2 - 0.167 * smooth(sy, -0.45, -0.035);
      const ambient = sky + (sy > 0 ? sky * 0.4 : ground);
      // Key softbox: warm, high, front-right.
      const keyMask = band(sy, 0.245, 0.117, 0.075) * (0.36 + 0.32 * sz);
      const key = keyMask * (1 - 0.96 * band(sx + 0.205, 0, 0.17, 0.04));
      // Thin overhead strip lights.
      const stripA =
        band(sy - 0.39 - 0.13 * sx, 0, 0.021, 0.018) *
        band(sx + 0.07, 0, 0.754, 0.05) *
        (sz > 0 ? 2.8 : 9.5);
      const stripB =
        band(sz + 0.29, 0, 0.082, 0.051) * band(sx, 0, 0.81, 0.03) * smooth(sy, 0.25, 0.5) * 4.6;
      const stripC =
        band(sz - 0.425, 0, 0.019, 0.019) * band(sx, 0, 0.89, 0.09) * smooth(sy, 0.25, 0.38) * 7.5;
      // Cool fill from the left, warm kicker from behind.
      const fill =
        band(sx - 0.55, 0, 0.15, 0.025) * band(sy - 0.32, 0, 0.24, 0.05) * (sz < 0 ? 7 : 0.14);
      const kick =
        band(sz - 0.163, 0, 0.21, 0.045) * band(sy - 0.21, 0, 0.32, 0.05) * (sx < 0 ? 1.89 : 0.61);
      const rim = band(sy - 0.118, 0, 0.053, 0.049) * band(sx + 0.6, 0, 0.303, 0.17) * (sz > 0 ? 1.14 : 0.14);
      const warm = key + (sy > 0 ? sky : ground) + 0.27 * band(sy + 0.29, 0, 0.085, 0.081) * band(sx, 0, 0.7, 0.28);
      const strips = stripB + stripA + 0.51 * band(sy - 0.65, 0, 0.085, 0.05) * band(sx + 0.28, 0, 0.44, 0.079);
      const cool = fill + kick + stripC + rim;
      const i = 4 * (row * W + col);
      data[i] = warm * 1.03 + strips * 0.87 + cool * 1.05 + ambient * 0.2;
      data[i + 1] = warm * 0.97 + strips * 0.947 + cool * 0.966 + ambient * 0.2;
      data[i + 2] = warm * 0.95 + strips + cool * 0.889 + ambient * 0.22;
      data[i + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

// Fullscreen backdrop: dark studio wall + floor with contact shadows and a planar reflection.
function makeRoom(scene) {
  const uniforms = {
    reflection: { value: null },
    rise: { value: 0 },
    road: { value: 0 },
    gloom: { value: 0 },
    aerial: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 ray;
      varying vec2 film;
      void main() {
        film = position.xy;
        gl_Position = vec4(film, 1.0, 1.0);
        ray = vec3(
          (position.x + projectionMatrix[2][0]) / projectionMatrix[0][0],
          (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1],
          -1.0) * mat3(viewMatrix);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 ray;
      varying vec2 film;
      uniform float rise, road, gloom, aerial;
      uniform sampler2D reflection;
      float spot(vec2 p, vec2 size) { vec2 q = p / size; return exp(-dot(q, q)); }
      float grain(vec2 p) {
        vec3 a = fract(vec3(p.xyx) * 0.1031);
        a += dot(a, a.yzx + 33.33);
        return fract((a.x + a.y) * a.z) - 0.5;
      }
      void main() {
        vec3 r = normalize(ray);
        vec2 ground = cameraPosition.xz + cameraPosition.y / max(0.0001, -r.y) * r.xz;
        float depth = length(ground);
        vec2 uv = film * 0.5 + 0.5;
        float x = film.x, y = film.y;
        // Wall: dark base, broad warm gradient, a raking diagonal beam, side pools.
        float grad = spot(vec2(x - 0.12, y - 0.05), vec2(1.36, 0.76));
        vec3 base = vec3(0.032, 0.035, 0.048);
        vec3 wall = base + vec3(0.116, 0.115, 0.135) * grad;
        float cut = y - x * 0.34 + 0.09;
        float beam = exp(-abs(cut) * 2.4) * smoothstep(-0.64, 0.89, x);
        wall += vec3(0.485, 0.438, 0.409) * beam * smoothstep(-0.11, 0.15, cut);
        wall += vec3(0.17, 0.173, 0.195) * spot(film - vec2(-0.57, -0.03), vec2(0.74, 0.29));
        wall += vec3(0.125, 0.06, 0.035) * spot(film - vec2(0.83, 0.027), vec2(0.62, 0.29));
        wall += vec3(0.23, 0.22, 0.235) * exp(-abs(y + 0.067) * 5.9);
        float noise = grain(gl_FragCoord.xy);
        // Floor: warm pools, soft body shadow, four wheel contact patches.
        vec2 strip = ground - vec2(road, 0.0);
        float fiber = grain(floor(strip * vec2(68.0, 375.0)));
        vec3 floorColor = base + vec3(0.27, 0.254, 0.258) * spot(ground + vec2(-0.45, 0.8), vec2(5.6, 4.9));
        floorColor += vec3(0.21, 0.17, 0.15) * spot(ground - vec2(3.4, -0.72), vec2(2.2, 4.6));
        floorColor += vec3(0.09, 0.11, 0.16) * spot(ground - vec2(-4.0, 1.0), vec2(2.76, 5.0));
        float shade = 0.47 * spot(ground, vec2(2.67, 1.22)) * (1.0 - 0.35 * rise);
        vec2 mass = max(abs(ground - vec2(0.30 * rise, 0.0)) - vec2(1.7 - 0.51 * rise, 0.45), 0.0);
        shade += 0.56 * spot(mass, vec2(0.53, 0.44));
        for (int i = 0; i < 4; i++) {
          vec2 hub = vec2(i < 2 ? -1.15 : 1.81, (i == 0 || i == 2 ? 1.0 : -1.0) * (i < 2 ? 0.855 : 0.835));
          vec2 delta = ground - hub;
          shade += 0.32 * spot(delta, vec2(0.54, 0.245));
          shade += 1.10 * spot(delta, vec2(0.203, 0.144));
        }
        float back = 1.0 - smoothstep(2.4, 10.2, depth);
        floorColor *= max(0.044, 1.0 - shade);
        // Planar reflection, roughened with distance below the horizon.
        float rough = clamp(-y + 0.04, 0.0, 1.0);
        vec2 flip = vec2(uv.x, 1.0 - uv.y) + vec2(noise, fiber) * vec2(0.003, 0.018) * rough;
        vec3 reflectionColor = textureLod(reflection, flip, 1.06 + 3.3 * rough).rgb;
        floorColor += pow(max(reflectionColor, vec3(0.0)), vec3(0.59)) * 0.35 * (1.0 - aerial) * exp(-rough * 2.95);
        vec3 color = mix(wall, floorColor + fiber * 0.015, back);
        color *= 1.0 - 0.30 * x * x;
        color *= 1.0 - smoothstep(0.31, 1.21, abs(y)) * 0.78;
        color *= 1.0 - gloom * 0.59;
        color += vec3(0.033, 0.027, 0.073) * gloom * grad;
        color += 0.016 * noise;
        gl_FragColor = vec4(color, 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.renderOrder = -100;
  quad.frustumCulled = false;
  scene.add(quad);
  return uniforms;
}

export function buildStudio(scene, renderer) {
  const env = makeEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(env);
  scene.environment = envMap.texture;
  pmrem.dispose();
  env.dispose();
  scene.environmentIntensity = 0.674;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const key = new THREE.DirectionalLight(0xfff5de, 1.76);
  key.position.set(3.2, 6.3, 2.45);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { near: 0.4, far: 14, left: -3.4, right: 3.4, bottom: -3.4, top: 3.4 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.0038;
  key.shadow.bias = -0.00018;
  key.shadow.radius = 3.5;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.7);
  fill.position.set(-5, 3, -3);
  scene.add(fill);
  const kicker = new THREE.DirectionalLight(0xffefe1, 1.24);
  kicker.position.set(1.67, 2, -4.8);
  scene.add(kicker);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false })
  );
  floor.rotation.x = -PI / 2;
  floor.receiveShadow = true;
  floor.renderOrder = -2;
  scene.add(floor);

  scene.background = new THREE.Color(0xd7d2c3);
  const room = makeRoom(scene);
  return { key, fill, kicker, floor, room };
}

// Mirrored-camera planar reflection of the car into a small mipmapped target.
export function makeReflection(scene, renderer, car, roomUniforms) {
  const target = new THREE.WebGLRenderTarget(640, 384, {
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
  });
  roomUniforms.reflection.value = target.texture;
  const mirror = new THREE.PerspectiveCamera();
  mirror.layers.set(1);
  mirror.matrixAutoUpdate = false;
  mirror.matrixWorldAutoUpdate = false;
  car.root.traverse((o) => o.layers.enable(1));
  scene.traverse((o) => {
    if (o.isLight) o.layers.enable(1);
  });
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  const black = new THREE.Color(0x000000);
  return function update(camera, skip) {
    if (skip) return;
    mirror.matrixWorld.copy(camera.matrixWorld).premultiply(flip).multiply(flip);
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrix.elements[9] *= -1;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const bg = scene.background;
    scene.background = black;
    renderer.setRenderTarget(target);
    renderer.render(scene, mirror);
    renderer.setRenderTarget(null);
    scene.background = bg;
  };
}
