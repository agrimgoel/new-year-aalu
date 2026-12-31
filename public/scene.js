import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = s => document.querySelector(s);

// ── App state ───────────────────────────────────────────────────────────────
let S = {}, photos = [];
let playerX = 2.0, dir = 0, mode = null, museumYaw = 0, targetMuseumYaw = 0;
let audio = null, bgAudio = null, synth = null, muted = false;
let ambientStarted = false, ambientGain = null, birdTimer = null;
let show = null;
const clock = new THREE.Clock();

fetch('/api/content')
  .then(r => r.ok ? r.json() : Promise.reject())
  .then(d => {
    S = d.settings || {};
    photos = d.photos || [];
    if (S.title) {
      document.title = S.title;
      $('#hello').textContent = S.title;
    }
    if ($('#start').hidden) startBgSong();
  })
  .catch(() => {
    $('#start p').textContent = 'Could not load photos and letter. Refresh the page.';
  });

// ── Renderer & Post-Processing ──────────────────────────────────────────────
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x130926, 0.0105);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 260);
camera.position.set(playerX, 3.1, 10.5);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.62, // strength
  0.55, // radius
  0.74  // threshold
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ── Romantic Sky Dome & Moon ────────────────────────────────────────────────
const skyGeo = new THREE.SphereGeometry(180, 40, 24);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { uTime: { value: 0 } },
  vertexShader: `
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    varying vec3 vWorldPos;
    uniform float uTime;
    void main() {
      vec3 d = normalize(vWorldPos);
      float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 zenith = vec3(0.025, 0.015, 0.08);
      vec3 mid = vec3(0.11, 0.045, 0.22);
      vec3 horizon = vec3(0.32, 0.11, 0.26);
      vec3 col = mix(horizon, mid, smoothstep(0.42, 0.65, h));
      col = mix(col, zenith, smoothstep(0.62, 0.95, h));
      // subtle romantic twilight glow near horizon
      float glow = exp(-abs(d.y - 0.03) * 8.0) * 0.22;
      col += vec3(0.45, 0.16, 0.28) * glow;
      gl_FragColor = vec4(col, 1.0);
    }
  `
});
scene.add(new THREE.Mesh(skyGeo, skyMat));

// Starfield
const starCount = 1500;
const starPos = new Float32Array(starCount * 3);
const starCol = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(0.08 + Math.random() * 0.92);
  const r = 145 + Math.random() * 15;
  starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
  starPos[i * 3 + 1] = r * Math.cos(phi);
  starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  const tint = Math.random();
  const c = tint < 0.3 ? new THREE.Color(0xffd7b5) : tint < 0.6 ? new THREE.Color(0xcfe4ff) : new THREE.Color(0xffffff);
  const b = 0.65 + Math.random() * 0.55;
  starCol[i * 3] = c.r * b;
  starCol[i * 3 + 1] = c.g * b;
  starCol[i * 3 + 2] = c.b * b;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
const starMat = new THREE.PointsMaterial({ size: 0.55, vertexColors: true, transparent: true, opacity: 0.92, fog: false });
const stars = new THREE.Points(starGeo, starMat);
scene.add(stars);

// Moon + Halo
const moonGroup = new THREE.Group();
moonGroup.position.set(55, 42, -95);
const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(5.2, 32, 32),
  new THREE.MeshBasicMaterial({ color: 0xffe9b8, fog: false })
);
moonGroup.add(moonMesh);

// Soft radial halo sprite
const haloCanvas = document.createElement('canvas');
haloCanvas.width = haloCanvas.height = 128;
const hctx = haloCanvas.getContext('2d');
const hgrad = hctx.createRadialGradient(64, 64, 8, 64, 64, 64);
hgrad.addColorStop(0, 'rgba(255, 232, 180, 0.7)');
hgrad.addColorStop(0.35, 'rgba(255, 196, 150, 0.25)');
hgrad.addColorStop(1, 'rgba(255, 160, 140, 0)');
hctx.fillStyle = hgrad;
hctx.fillRect(0, 0, 128, 128);
const haloTex = new THREE.CanvasTexture(haloCanvas);
const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: haloTex,
  blending: THREE.AdditiveBlending,
  transparent: true,
  depthWrite: false,
  fog: false
}));
moonHalo.scale.set(34, 34, 1);
moonGroup.add(moonHalo);
scene.add(moonGroup);

// ── Global Realistic Lighting ───────────────────────────────────────────────
const hemiLight = new THREE.HemisphereLight(0x4b3b7a, 0x1a1026, 0.75);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight(0xcddcff, 1.05);
moonLight.position.set(55, 48, -45);
moonLight.target.position.set(50, 0, 0);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
moonLight.shadow.camera.near = 5;
moonLight.shadow.camera.far = 160;
moonLight.shadow.camera.left = -75;
moonLight.shadow.camera.right = 75;
moonLight.shadow.camera.top = 35;
moonLight.shadow.camera.bottom = -35;
moonLight.shadow.bias = -0.0005;
scene.add(moonLight);
scene.add(moonLight.target);

// Warm romantic rim light following the couple
const coupleGlow = new THREE.PointLight(0xffb599, 1.4, 16, 1.6);
coupleGlow.position.set(playerX, 2.8, 2.2);
scene.add(coupleGlow);

// ── Ground, Cobblestone Path & Moonlit Reflective Lake ──────────────────────
const grassGeo = new THREE.PlaneGeometry(180, 32);
const grassMat = new THREE.MeshStandardMaterial({ color: 0x172b24, roughness: 0.92, metalness: 0.04 });
const grass = new THREE.Mesh(grassGeo, grassMat);
grass.rotation.x = -Math.PI / 2;
grass.position.set(52, 0, 6);
grass.receiveShadow = true;
scene.add(grass);

// Stone Path
const pathMat = new THREE.MeshStandardMaterial({ color: 0x3b2c3d, roughness: 0.78, metalness: 0.08 });
const pathMesh = new THREE.Mesh(new THREE.BoxGeometry(130, 0.08, 3.8), pathMat);
pathMesh.position.set(52, 0.02, 0);
pathMesh.receiveShadow = true;
scene.add(pathMesh);

// Decorative Stepping Stones along the path
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x524054, roughness: 0.72, metalness: 0.1 });
const stoneGeo = new THREE.CylinderGeometry(0.45, 0.5, 0.07, 8);
for (let sx = -8; sx <= 112; sx += 1.6) {
  const s1 = new THREE.Mesh(stoneGeo, stoneMat);
  s1.position.set(sx + (Math.sin(sx * 3.1) * 0.2), 0.05, (Math.cos(sx * 2.3) * 0.65));
  s1.scale.set(1.1 + (sx % 3) * 0.1, 1, 0.85);
  s1.receiveShadow = true;
  scene.add(s1);
}

// Reflective Moonlit Lake behind the garden path
const lakeGeo = new THREE.PlaneGeometry(220, 75, 48, 24);
const lakeMat = new THREE.MeshStandardMaterial({
  color: 0x0b1224,
  roughness: 0.14,
  metalness: 0.88,
});
const lake = new THREE.Mesh(lakeGeo, lakeMat);
lake.rotation.x = -Math.PI / 2;
lake.position.set(52, -0.08, -46);
lake.receiveShadow = true;
scene.add(lake);

// Soft shoreline bank
const bank = new THREE.Mesh(
  new THREE.BoxGeometry(180, 0.35, 3),
  new THREE.MeshStandardMaterial({ color: 0x1e2c26, roughness: 0.9 })
);
bank.position.set(52, -0.08, -9.2);
scene.add(bank);

// ── Lampposts & Draped Fairy Lights ─────────────────────────────────────────
const poleMat = new THREE.MeshStandardMaterial({ color: 0x221a2e, metalness: 0.7, roughness: 0.35 });
const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd79a });
const fairyBulbMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });

const lampXs = [4, 20, 28, 42, 48, 64, 72, 84, 92, 106];
const lampTops = [];

lampXs.forEach((lx, idx) => {
  const lamp = new THREE.Group();
  lamp.position.set(lx, 0, -2.5);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.2, 10), poleMat);
  post.position.y = 2.1;
  post.castShadow = true;
  lamp.add(post);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.25, 8), poleMat);
  cap.position.y = 4.45;
  lamp.add(cap);

  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), bulbMat);
  globe.position.y = 4.22;
  lamp.add(globe);

  // Add real warm point light on alternating lamps for performance + realism
  if (idx % 2 === 0) {
    const pl = new THREE.PointLight(0xffbe78, 3.6, 15, 1.7);
    pl.position.set(0, 4.15, 0.2);
    lamp.add(pl);
  }

  scene.add(lamp);
  lampTops.push(new THREE.Vector3(lx, 4.1, -2.5));
});

// Catenary fairy light garlands between lampposts
const fairyGeo = new THREE.SphereGeometry(0.065, 6, 6);
for (let i = 0; i < lampTops.length - 1; i++) {
  const a = lampTops[i], b = lampTops[i + 1];
  const steps = 10;
  const pts = [];
  for (let j = 0; j <= steps; j++) {
    const t = j / steps;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= Math.sin(t * Math.PI) * 0.75;
    pts.push(p);
    if (j > 0 && j < steps) {
      const fb = new THREE.Mesh(fairyGeo, fairyBulbMat);
      fb.position.copy(p);
      scene.add(fb);
    }
  }
  const wire = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0x3b2a42 })
  );
  scene.add(wire);
}

// ── Stylized Romantic Trees & Rose Bushes ───────────────────────────────────
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2d1e22, roughness: 0.9 });
const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x1d3b32, roughness: 0.85 });
const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x2a483a, roughness: 0.85 });
const roseMat = new THREE.MeshBasicMaterial({ color: 0xff5e8a });

function addTree(tx, tz, scale = 1) {
  const g = new THREE.Group();
  g.position.set(tx, 0, tz);
  g.scale.setScalar(scale);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 2.5, 8), trunkMat);
  trunk.position.y = 1.25;
  trunk.castShadow = true;
  g.add(trunk);

  const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4, 1), leafMat1);
  c1.position.set(0, 3.1, 0);
  c1.castShadow = true;
  g.add(c1);

  const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 1), leafMat2);
  c2.position.set(0.7, 2.6, 0.3);
  c2.castShadow = true;
  g.add(c2);

  scene.add(g);
}

for (let tx = -4; tx <= 110; tx += 7.5) {
  if (Math.abs(tx - 12) < 4 || Math.abs(tx - 34) < 5 || Math.abs(tx - 56) < 4 || Math.abs(tx - 78) < 4) continue;
  addTree(tx, -5.2 - (tx % 3), 0.85 + (tx % 4) * 0.14);
}

// Rose bushes along foreground edge
for (let bx = 0; bx <= 108; bx += 5.5) {
  if (Math.abs(bx - 34) < 4.5) continue;
  const bush = new THREE.Group();
  bush.position.set(bx, 0, 3.2 + (bx % 2) * 0.7);
  const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 1), leafMat1);
  foliage.position.y = 0.4;
  foliage.scale.set(1.3, 0.85, 1.1);
  bush.add(foliage);
  for (let r = 0; r < 4; r++) {
    const rose = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), roseMat);
    rose.position.set((r - 1.5) * 0.25, 0.55 + (r % 2) * 0.12, 0.45);
    bush.add(rose);
  }
  scene.add(bush);
}

// ── Floating Golden Fireflies ───────────────────────────────────────────────
const fireflyCount = 180;
const ffPos = new Float32Array(fireflyCount * 3);
const ffBase = [];
for (let i = 0; i < fireflyCount; i++) {
  const fx = -8 + Math.random() * 124;
  const fy = 0.4 + Math.random() * 4.2;
  const fz = -7 + Math.random() * 13;
  ffPos[i * 3] = fx; ffPos[i * 3 + 1] = fy; ffPos[i * 3 + 2] = fz;
  ffBase.push({ x: fx, y: fy, z: fz, ph: Math.random() * 6.28, sp: 0.6 + Math.random() * 1.1 });
}
const ffGeo = new THREE.BufferGeometry();
ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
const ffMat = new THREE.PointsMaterial({
  color: 0xffdf8e,
  size: 0.16,
  transparent: true,
  opacity: 0.85,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});
scene.add(new THREE.Points(ffGeo, ffMat));

// ── 5 Romantic Spots ────────────────────────────────────────────────────────
// 1. Aarohi's Museum (x = 12)
const museumGroup = new THREE.Group();
museumGroup.position.set(12, 0, -4.5);
const wallMat = new THREE.MeshStandardMaterial({ color: 0xf7cbb4, roughness: 0.65 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x7a3b64, roughness: 0.5, metalness: 0.2 });
const musBase = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.6, 3.4), wallMat);
musBase.position.y = 1.8;
musBase.castShadow = true;
musBase.receiveShadow = true;
museumGroup.add(musBase);

const musRoof = new THREE.Mesh(new THREE.ConeGeometry(4.3, 1.8, 4), trimMat);
musRoof.position.y = 4.5;
musRoof.rotation.y = Math.PI / 4;
musRoof.castShadow = true;
museumGroup.add(musRoof);

const winMat = new THREE.MeshBasicMaterial({ color: 0xffdfa8 });
[-1.6, 1.6].forEach(wx => {
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.5), winMat);
  win.position.set(wx, 2.0, 1.72);
  museumGroup.add(win);
});
const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.15), trimMat);
door.position.set(0, 1.05, 1.7);
museumGroup.add(door);

const musLight = new THREE.PointLight(0xffca8a, 5.5, 14, 1.5);
musLight.position.set(0, 2.6, 2.4);
museumGroup.add(musLight);
scene.add(museumGroup);

// 2. Dance Floor + Rotating 3D Disco Ball & Spotlights (x = 34)
const danceFloorGroup = new THREE.Group();
danceFloorGroup.position.set(34, 0, 0);

const stageBase = new THREE.Mesh(
  new THREE.CylinderGeometry(4.2, 4.5, 0.18, 48),
  new THREE.MeshStandardMaterial({ color: 0x261238, roughness: 0.18, metalness: 0.75 })
);
stageBase.position.y = 0.09;
stageBase.receiveShadow = true;
danceFloorGroup.add(stageBase);

const stageRim = new THREE.Mesh(
  new THREE.TorusGeometry(4.25, 0.08, 12, 64),
  new THREE.MeshBasicMaterial({ color: 0xff7aa8 })
);
stageRim.rotation.x = Math.PI / 2;
stageRim.position.y = 0.17;
danceFloorGroup.add(stageRim);

// Inner glowing dance rings
const ringMat1 = new THREE.MeshBasicMaterial({ color: 0xffd27d, transparent: true, opacity: 0.75 });
const innerRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.34, 48), ringMat1);
innerRing.rotation.x = -Math.PI / 2;
innerRing.position.y = 0.19;
danceFloorGroup.add(innerRing);

// Arch holding the Disco Ball
const rigArch = new THREE.Mesh(
  new THREE.TorusGeometry(4.3, 0.09, 10, 48, Math.PI),
  poleMat
);
rigArch.position.y = 1.6;
danceFloorGroup.add(rigArch);

const discoBall = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.55, 2),
  new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.96, roughness: 0.08, flatShading: true })
);
discoBall.position.set(0, 5.4, 0);
danceFloorGroup.add(discoBall);

// Rotating Volumetric-Style Spotlights from Disco Ball
const discoRig = new THREE.Group();
discoRig.position.set(0, 5.4, 0);
danceFloorGroup.add(discoRig);

const beamColors = [0xff6f91, 0xffd98a, 0x80d8ff];
const discoLights = [];
beamColors.forEach((col, i) => {
  const angle = (i * Math.PI * 2) / 3;
  const spot = new THREE.SpotLight(col, 14, 14, Math.PI / 6.5, 0.65, 1.3);
  spot.position.set(0, 0, 0);
  const target = new THREE.Object3D();
  target.position.set(Math.cos(angle) * 2.4, -5.2, Math.sin(angle) * 2.4);
  discoRig.add(target);
  spot.target = target;
  discoRig.add(spot);

  const coneGeo = new THREE.ConeGeometry(1.75, 5.6, 24, 1, true);
  coneGeo.translate(0, -2.8, 0);
  const coneMat = new THREE.MeshBasicMaterial({
    color: col,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.rotation.z = Math.cos(angle) * 0.36;
  cone.rotation.x = Math.sin(angle) * 0.36;
  discoRig.add(cone);
  discoLights.push({ spot, cone, baseOpacity: 0.11 });
});

const danceAmbient = new THREE.PointLight(0xff8fb1, 3.2, 13, 1.5);
danceAmbient.position.set(0, 3.8, 0.5);
danceFloorGroup.add(danceAmbient);
scene.add(danceFloorGroup);

// 3. Kissing Spot — Rose & Fairy-Light Archway (x = 56)
const archGroup = new THREE.Group();
archGroup.position.set(56, 0, -0.5);
const archFrame = new THREE.Mesh(
  new THREE.TorusGeometry(2.3, 0.13, 12, 48, Math.PI),
  new THREE.MeshStandardMaterial({ color: 0x2c4732, roughness: 0.75 })
);
archFrame.position.y = 1.7;
archFrame.castShadow = true;
archGroup.add(archFrame);

[-2.3, 2.3].forEach(px => {
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.75, 10), new THREE.MeshStandardMaterial({ color: 0x2c4732, roughness: 0.75 }));
  pillar.position.set(px, 0.875, 0);
  pillar.castShadow = true;
  archGroup.add(pillar);
});

for (let i = 0; i <= 16; i++) {
  const a = (i / 16) * Math.PI;
  const rx = Math.cos(a) * 2.3;
  const ry = 1.7 + Math.sin(a) * 2.3;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff8fab : 0xffe099 }));
  bulb.position.set(rx, ry, 0.12);
  archGroup.add(bulb);
}
const archLight = new THREE.PointLight(0xff84a8, 4.5, 12, 1.6);
archLight.position.set(0, 3.2, 0.6);
archGroup.add(archLight);
scene.add(archGroup);

// 4. Our Bench overlooking the Moonlit Lake (x = 78)
const benchGroup = new THREE.Group();
benchGroup.position.set(78, 0, -2.2);
const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b4c32, roughness: 0.72 });
const ironMat = new THREE.MeshStandardMaterial({ color: 0x1d1924, metalness: 0.8, roughness: 0.35 });

const seat = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 0.85), woodMat);
seat.position.set(0, 0.62, 0);
seat.castShadow = true;
seat.receiveShadow = true;
benchGroup.add(seat);

const backrest = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.72, 0.12), woodMat);
backrest.position.set(0, 1.08, 0.38);
backrest.rotation.x = 0.14;
backrest.castShadow = true;
benchGroup.add(backrest);

[-1.25, 1.25].forEach(lx => {
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.8), ironMat);
  leg.position.set(lx, 0.31, 0);
  leg.castShadow = true;
  benchGroup.add(leg);
});
scene.add(benchGroup);

// 5. Something for You — Glowing Pedestal & Floating 3D Envelope (x = 98)
const letterSpotGroup = new THREE.Group();
letterSpotGroup.position.set(98, 0, -1.8);
const ped = new THREE.Mesh(
  new THREE.CylinderGeometry(0.65, 0.82, 1.25, 16),
  new THREE.MeshStandardMaterial({ color: 0xded0e0, roughness: 0.55 })
);
ped.position.y = 0.625;
ped.castShadow = true;
letterSpotGroup.add(ped);

const env3D = new THREE.Group();
env3D.position.set(0, 2.05, 0);
const envBody = new THREE.Mesh(
  new THREE.BoxGeometry(1.1, 0.72, 0.08),
  new THREE.MeshStandardMaterial({ color: 0xf7dec0, roughness: 0.5 })
);
env3D.add(envBody);
const envSeal = new THREE.Mesh(
  new THREE.SphereGeometry(0.13, 12, 12),
  new THREE.MeshBasicMaterial({ color: 0xff4d79 })
);
envSeal.position.z = 0.05;
env3D.add(envSeal);
letterSpotGroup.add(env3D);

const letterLight = new THREE.PointLight(0xffcb88, 4.2, 11, 1.6);
letterLight.position.set(0, 2.6, 0.8);
letterSpotGroup.add(letterLight);
scene.add(letterSpotGroup);

// ── Articulated 3D Couple (Billu & Aalu) ────────────────────────────────────
function createPerson(isGirl) {
  const root = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffcfa8, roughness: 0.62 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x331c1f, roughness: 0.78 });
  const clothMat = new THREE.MeshStandardMaterial({
    color: isGirl ? 0xff6b94 : 0x3d6cb9,
    roughness: 0.58,
    metalness: 0.06
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x261529, roughness: 0.5 });

  // Hips & Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.68, 0);
  const legGeo = new THREE.CapsuleGeometry(0.08, 0.44, 6, 10);
  const lLegMesh = new THREE.Mesh(legGeo, isGirl ? skinMat : new THREE.MeshStandardMaterial({ color: 0x212942, roughness: 0.75 }));
  lLegMesh.position.y = -0.28;
  lLegMesh.castShadow = true;
  leftLeg.add(lLegMesh);
  const lShoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.24), shoeMat);
  lShoe.position.set(0, -0.6, 0.04);
  leftLeg.add(lShoe);
  root.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.68, 0);
  const rLegMesh = lLegMesh.clone();
  rightLeg.add(rLegMesh);
  const rShoe = lShoe.clone();
  rightLeg.add(rShoe);
  root.add(rightLeg);

  // Upper Body Group (tilts during dips/kisses)
  const upper = new THREE.Group();
  upper.position.y = 0.68;
  root.add(upper);

  if (isGirl) {
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.62, 18), clothMat);
    skirt.position.y = 0.18;
    skirt.castShadow = true;
    upper.add(skirt);
    const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.44, 14), clothMat);
    bodice.position.y = 0.52;
    bodice.castShadow = true;
    upper.add(bodice);
  } else {
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.42, 8, 14), clothMat);
    torso.position.y = 0.4;
    torso.scale.set(1.05, 1, 0.8);
    torso.castShadow = true;
    upper.add(torso);
  }

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.065, 0.44, 6, 10);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.29, 0.68, 0);
  const lArmMesh = new THREE.Mesh(armGeo, skinMat);
  lArmMesh.position.y = -0.24;
  lArmMesh.castShadow = true;
  leftArm.add(lArmMesh);
  upper.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.29, 0.68, 0);
  const rArmMesh = new THREE.Mesh(armGeo, skinMat);
  rArmMesh.position.y = -0.24;
  rArmMesh.castShadow = true;
  rightArm.add(rArmMesh);
  upper.add(rightArm);

  // Head
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.96;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 22, 20), skinMat);
  head.position.y = 0.18;
  head.castShadow = true;
  headGroup.add(head);

  // Hair
  const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.305, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hairTop.position.set(0, 0.21, -0.02);
  hairTop.rotation.x = -0.18;
  headGroup.add(hairTop);

  if (isGirl) {
    const hairBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.38, 8, 12), hairMat);
    hairBack.position.set(0, 0.02, -0.16);
    headGroup.add(hairBack);

    const bowMat = new THREE.MeshStandardMaterial({ color: 0xff4f87, roughness: 0.4 });
    const bowL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 6), bowMat);
    bowL.position.set(0.16, 0.44, 0.05);
    bowL.rotation.z = -1.1;
    headGroup.add(bowL);
    const bowR = bowL.clone();
    bowR.position.set(0.26, 0.41, 0.05);
    bowR.rotation.z = 1.1;
    headGroup.add(bowR);
  }

  // Eyes (Open & Closed for Kiss)
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x221020 });
  const openEyes = new THREE.Group();
  [-0.095, 0.095].forEach(ex => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), eyeMat);
    eye.position.set(ex, 0.19, 0.255);
    openEyes.add(eye);
  });
  headGroup.add(openEyes);

  const shutEyes = new THREE.Group();
  shutEyes.visible = false;
  [-0.095, 0.095].forEach(ex => {
    const shut = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.02), eyeMat);
    shut.position.set(ex, 0.19, 0.268);
    shutEyes.add(shut);
  });
  headGroup.add(shutEyes);

  // Rosy Cheeks
  const blushMat = new THREE.MeshBasicMaterial({ color: 0xff7b9c, transparent: true, opacity: 0.55 });
  [-0.15, 0.15].forEach(bx => {
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), blushMat);
    blush.position.set(bx, 0.12, 0.24);
    blush.scale.set(1.2, 0.7, 0.4);
    headGroup.add(blush);
  });

  upper.add(headGroup);

  return { root, upper, headGroup, leftArm, rightArm, leftLeg, rightLeg, openEyes, shutEyes };
}

const billu = createPerson(false);
const aalu = createPerson(true);

const dancePivot = new THREE.Group();
scene.add(dancePivot);
scene.add(billu.root);
scene.add(aalu.root);

// ── 3D Floating Hearts System ───────────────────────────────────────────────
const heartShape = new THREE.Shape();
heartShape.moveTo(0, 0);
heartShape.bezierCurveTo(0, 0.15, -0.22, 0.15, -0.22, 0);
heartShape.bezierCurveTo(-0.22, -0.14, 0, -0.22, 0, -0.34);
heartShape.bezierCurveTo(0, -0.22, 0.22, -0.14, 0.22, 0);
heartShape.bezierCurveTo(0.22, 0.15, 0, 0.15, 0, 0);
const heartGeo = new THREE.ExtrudeGeometry(heartShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
heartGeo.center();
const heartMat = new THREE.MeshBasicMaterial({ color: 0xff5c8a });
const floatingHearts = [];
let heartTimer = 0;

function spawnHeart3D(x, y, z) {
  const m = new THREE.Mesh(heartGeo, heartMat.clone());
  m.position.set(x + (Math.random() - 0.5) * 1.6, y, z + (Math.random() - 0.5) * 1.2);
  m.scale.setScalar(0.55 + Math.random() * 0.45);
  scene.add(m);
  floatingHearts.push({ mesh: m, vy: 0.9 + Math.random() * 0.6, life: 1.0, rot: (Math.random() - 0.5) * 2 });
}

// ── Ambient Nature Soundscape (Gentle Wind + Little Birds) & Music ──────────
function ensureAudioCtx() {
  const ac = window.ac ??= new AudioContext();
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

function startAmbientSoundscape() {
  if (ambientStarted) return;
  ambientStarted = true;
  const ac = ensureAudioCtx();

  ambientGain = ac.createGain();
  ambientGain.gain.value = muted ? 0 : 0.42;
  ambientGain.connect(ac.destination);

  // Soft night breeze (filtered brown-ish noise with slow LFO swell)
  const bufLen = ac.sampleRate * 4;
  const noiseBuf = ac.createBuffer(1, bufLen, ac.sampleRate);
  const data = noiseBuf.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < bufLen; i++) {
    const white = Math.random() * 2 - 1;
    lastOut = (lastOut + 0.02 * white) / 1.02;
    data[i] = lastOut * 2.4;
  }
  const windSrc = ac.createBufferSource();
  windSrc.buffer = noiseBuf;
  windSrc.loop = true;

  const windFilter = ac.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 280;
  windFilter.Q.value = 1.4;

  const windLfo = ac.createOscillator();
  windLfo.frequency.value = 0.11;
  const windLfoGain = ac.createGain();
  windLfoGain.gain.value = 110;
  windLfo.connect(windLfoGain).connect(windFilter.frequency);
  windLfo.start();

  const windGain = ac.createGain();
  windGain.gain.value = 0.14;
  windSrc.connect(windFilter).connect(windGain).connect(ambientGain);
  windSrc.start();

  // Sweet little distant night birds
  function scheduleBird() {
    const delay = 2600 + Math.random() * 4800;
    birdTimer = setTimeout(() => {
      if (ambientGain && !muted && ac.state === 'running') {
        const notes = 2 + Math.floor(Math.random() * 2);
        const baseFreq = 2200 + Math.random() * 900;
        for (let n = 0; n < notes; n++) {
          const t0 = ac.currentTime + n * (0.14 + Math.random() * 0.08);
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(baseFreq, t0);
          osc.frequency.exponentialRampToValueAtTime(baseFreq * (1.18 + Math.random() * 0.16), t0 + 0.07);
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, t0 + 0.13);
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(0.022, t0 + 0.025);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
          osc.connect(g).connect(ambientGain);
          osc.start(t0);
          osc.stop(t0 + 0.17);
        }
      }
      scheduleBird();
    }, delay);
  }
  scheduleBird();
}

function startBgSong() {
  if (!S.bgSong) return;
  if (!bgAudio || bgAudio.src !== S.bgSong) {
    bgAudio?.pause();
    bgAudio = new Audio(S.bgSong);
    bgAudio.loop = true;
    bgAudio.volume = 0.42;
  }
  bgAudio.muted = muted;
  if (!muted) bgAudio.play().catch(() => {});
}

function setAmbientLevel(level) {
  if (!ambientGain || !window.ac) return;
  ambientGain.gain.setTargetAtTime(muted ? 0 : level, window.ac.currentTime, 0.35);
}

// ── Enhanced Realistic 3D Fireworks System ──────────────────────────────────
const rockets = [];
const bursts = [];
const flashLights = [];

const fwPalette = [
  [0xff4d88, 0xffd166], // Romantic Rose & Gold
  [0xff2e6e, 0xffb3c6], // Deep Crimson & Blush
  [0xffd166, 0xfff3b0], // Grand Golden Willow
  [0xff7aa8, 0xc77dff], // Rose & Lavender
  [0x72efdd, 0xffc6ff], // Moonlight Aqua & Pink
];

function playFireworkSound(type) {
  if (muted) return;
  const ac = ensureAudioCtx();
  if (ac.state !== 'running') return;
  const t = ac.currentTime;

  if (type === 'launch') {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480 + Math.random() * 140, t);
    osc.frequency.exponentialRampToValueAtTime(1350 + Math.random() * 300, t + 0.55);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.6);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.62);
    return;
  }

  // Deep sub-bass thump + noise boom
  const sub = ac.createOscillator();
  const subG = ac.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(125, t);
  sub.frequency.exponentialRampToValueAtTime(34, t + 0.45);
  subG.gain.setValueAtTime(0.32, t);
  subG.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  sub.connect(subG).connect(ac.destination);
  sub.start(t);
  sub.stop(t + 0.58);

  const dur = 0.9;
  const bufSize = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.24));
  }
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 380;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.28, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start(t);

  // Sparkling crackle pops after explosion
  for (let c = 0; c < 6; c++) {
    const delay = 0.14 + Math.random() * 0.52;
    const cLen = Math.floor(ac.sampleRate * 0.045);
    const cBuf = ac.createBuffer(1, cLen, ac.sampleRate);
    const cData = cBuf.getChannelData(0);
    for (let k = 0; k < cLen; k++) cData[k] = (Math.random() * 2 - 1) * Math.exp(-k / (ac.sampleRate * 0.01));
    const cSrc = ac.createBufferSource();
    cSrc.buffer = cBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800 + Math.random() * 1800;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.08, t + delay);
    cg.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.045);
    cSrc.connect(bp).connect(cg).connect(ac.destination);
    cSrc.start(t + delay);
  }
}

function launchFirework(offsetX = 0, forcedType = null) {
  playFireworkSound('launch');
  const rx = 60 + Math.random() * 36 + offsetX;
  const rz = -22 - Math.random() * 14;
  const targetY = 16 + Math.random() * 9;
  const [c1, c2] = fwPalette[Math.floor(Math.random() * fwPalette.length)];
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe6a8 })
  );
  head.position.set(rx, 0.2, rz);
  scene.add(head);

  rockets.push({
    mesh: head,
    x: rx, y: 0.2, z: rz,
    vx: (Math.random() - 0.5) * 2.2,
    vy: 18 + Math.random() * 4.5,
    vz: (Math.random() - 0.5) * 1.4,
    targetY,
    forcedType,
    c1: new THREE.Color(c1),
    c2: new THREE.Color(c2)
  });
}

function explodeFirework(x, y, z, c1, c2, forcedType = null) {
  playFireworkSound('boom');
  const types = ['doubleHeart', 'willow', 'chrysanthemum', 'heart', 'peony'];
  const type = forcedType || types[Math.floor(Math.random() * types.length)];
  const count = type === 'doubleHeart' ? 360 : type === 'heart' ? 280 : 340;

  const positions = new Float32Array(count * 6);
  const colors = new Float32Array(count * 6);
  const sparks = [];

  for (let i = 0; i < count; i++) {
    let vx, vy, vz;
    let col = i % 3 === 0 ? c2 : c1;

    if (type === 'heart' || type === 'doubleHeart') {
      const isInner = type === 'doubleHeart' && i >= count / 2;
      const idx = isInner ? i - count / 2 : i;
      const total = type === 'doubleHeart' ? count / 2 : count;
      const t = (idx / total) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const sp = (isInner ? 0.85 : 1.38) + Math.random() * 0.1;
      vx = hx * sp * 0.78;
      vy = hy * sp * 0.78;
      vz = (Math.random() - 0.5) * 2.8;
      if (isInner) col = c2;
    } else {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const speed = (type === 'willow' ? 18.0 : 23.5) * (0.55 + Math.random() * 0.65);
      vx = speed * Math.sin(phi) * Math.cos(theta);
      vy = speed * Math.cos(phi);
      vz = speed * Math.sin(phi) * Math.sin(theta);
    }

    sparks.push({
      x, y, z, px: x, py: y, pz: z,
      vx, vy, vz,
      drag: type === 'willow' ? 0.94 : 0.956,
      grav: type === 'willow' ? 4.8 : 3.2,
      col
    });

    positions[i * 6] = x; positions[i * 6 + 1] = y; positions[i * 6 + 2] = z;
    positions[i * 6 + 3] = x; positions[i * 6 + 4] = y; positions[i * 6 + 5] = z;
    colors[i * 6] = col.r; colors[i * 6 + 1] = col.g; colors[i * 6 + 2] = col.b;
    colors[i * 6 + 3] = col.r * 0.35; colors[i * 6 + 4] = col.g * 0.35; colors[i * 6 + 5] = col.b * 0.35;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const lines = new THREE.LineSegments(geo, mat);
  scene.add(lines);

  bursts.push({
    lines, geo, mat, sparks,
    life: 1.0,
    decay: type === 'willow' ? 0.30 : 0.40
  });

  // Strong dynamic illumination flash on lake, sky, and couple
  const fl = new THREE.PointLight(c1, 65, 125, 1.25);
  fl.position.set(x, y, z);
  scene.add(fl);
  flashLights.push({ light: fl, life: 1.0 });
}

function updateFireworks(dt) {
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.z += r.vz * dt;
    r.vy -= 3.2 * dt;
    r.mesh.position.set(r.x, r.y, r.z);
    if (r.y >= r.targetY || r.vy <= 1.4) {
      scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      explodeFirework(r.x, r.y, r.z, r.c1, r.c2, r.forcedType);
      rockets.splice(i, 1);
    }
  }

  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.life -= b.decay * dt;
    if (b.life <= 0) {
      scene.remove(b.lines);
      b.geo.dispose();
      b.mat.dispose();
      bursts.splice(i, 1);
      continue;
    }
    b.mat.opacity = Math.min(1, b.life * 1.45);
    const pos = b.geo.attributes.position.array;
    const damp = Math.pow(b.sparks[0].drag, dt * 60);
    for (let j = 0; j < b.sparks.length; j++) {
      const sp = b.sparks[j];
      sp.px = sp.x; sp.py = sp.y; sp.pz = sp.z;
      sp.vx *= damp;
      sp.vy = sp.vy * damp - sp.grav * dt;
      sp.vz *= damp;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      pos[j * 6] = sp.x; pos[j * 6 + 1] = sp.y; pos[j * 6 + 2] = sp.z;
      pos[j * 6 + 3] = sp.px - sp.vx * 0.095;
      pos[j * 6 + 4] = sp.py - sp.vy * 0.095;
      pos[j * 6 + 5] = sp.pz - sp.vz * 0.095;
    }
    b.geo.attributes.position.needsUpdate = true;
  }

  for (let i = flashLights.length - 1; i >= 0; i--) {
    const f = flashLights[i];
    f.life -= dt * 1.5;
    if (f.life <= 0) {
      scene.remove(f.light);
      flashLights.splice(i, 1);
    } else {
      f.light.intensity = 65 * f.life * f.life;
    }
  }
}

// ── Spots & Interaction Logic ───────────────────────────────────────────────
const spots = [
  { x: 12, title: "Aarohi's museum", btn: 'Enter the museum', fn: museum },
  { x: 34, title: 'Dance floor', btn: 'Start dancing', fn: dance },
  { x: 56, title: 'Kissing spot', btn: 'Kiss Me', fn: kiss },
  { x: 78, title: 'Our bench', btn: 'Sit on the Bench', fn: bench },
  { x: 98, title: 'Something for you', btn: 'Open your letter', fn: letter }
];

const near = () => spots.find(s => Math.abs(s.x - playerX) < 3.4);

function enter() {
  const n = near();
  if (n && !mode && $('#start').hidden) {
    mode = n;
    playerX = n.x;
    n.fn();
  }
}

function exit() {
  mode = null;
  clearInterval(synth);
  audio?.pause();
  if (bgAudio && !muted) bgAudio.play().catch(() => {});
  setAmbientLevel(0.42);
  show = null;
  museumRoom.visible = false;
  $('#wish').hidden = true;
  $('#museum-hint').hidden = true;
  for (const id of ['#letter', '#paper']) $(id).hidden = true;
  $('#env').hidden = false;
  $('#env').className = '';
  // Detach couple from dancePivot back to scene
  if (billu.root.parent === dancePivot) {
    scene.add(billu.root);
    scene.add(aalu.root);
  }
}

// ── Romantic 3D WebGL Museum Gallery Room ───────────────────────────────────
const museumCenter = new THREE.Vector3(12, 0, -135);
const museumRoom = new THREE.Group();
museumRoom.position.copy(museumCenter);
museumRoom.visible = false;
scene.add(museumRoom);

const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');
const museumMotes = [];

function createPlaqueTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2b1424';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#d9a441';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, c.width - 12, c.height - 12);
  ctx.fillStyle = '#ffe9c8';
  ctx.font = '600 42px Caveat, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || 'Our memory').slice(0, 38), c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function create3DPhotoFrame(photoData) {
  const frameGroup = new THREE.Group();
  const fw = 3.2, fh = 3.9, depth = 0.22, border = 0.22;

  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.24 });
  const innerGoldMat = new THREE.MeshStandardMaterial({ color: 0xf2c97d, metalness: 0.78, roughness: 0.28 });
  const matBoardMat = new THREE.MeshStandardMaterial({ color: 0xfff6eb, roughness: 0.85 });

  // Backing
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(fw + border * 2, fh + border * 2, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x2a1420, roughness: 0.8 })
  );
  back.position.z = -0.06;
  frameGroup.add(back);

  // Cream Museum Mat
  const matBoard = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), matBoardMat);
  matBoard.position.z = 0.0;
  frameGroup.add(matBoard);

  // 4 Ornate 3D Frame Bars
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(fw + border * 2, border, depth), goldMat);
  topBar.position.set(0, fh / 2 + border / 2, 0.04);
  frameGroup.add(topBar);

  const botBar = topBar.clone();
  botBar.position.y = -(fh / 2 + border / 2);
  frameGroup.add(botBar);

  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(border, fh, depth), goldMat);
  leftBar.position.set(-(fw / 2 + border / 2), 0, 0.04);
  frameGroup.add(leftBar);

  const rightBar = leftBar.clone();
  rightBar.position.x = fw / 2 + border / 2;
  frameGroup.add(rightBar);

  // Inner subtle bevel trim
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.08, 0.05, 0.1), innerGoldMat);
  trimTop.position.set(0, fh / 2 + 0.025, 0.03);
  frameGroup.add(trimTop);
  const trimBot = trimTop.clone();
  trimBot.position.y = -(fh / 2 + 0.025);
  frameGroup.add(trimBot);

  // Photo Canvas
  const photoMat = new THREE.MeshStandardMaterial({ color: 0xf7e8dc, roughness: 0.55 });
  const photoMesh = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.36, fh - 0.36), photoMat);
  photoMesh.position.z = 0.02;
  frameGroup.add(photoMesh);

  if (photoData.url) {
    texLoader.load(photoData.url, tex => {
      tex.colorSpace = THREE.SRGBColorSpace;
      photoMat.map = tex;
      photoMat.color.setHex(0xffffff);
      photoMat.needsUpdate = true;
      const img = tex.image;
      if (img && img.width && img.height) {
        const aspect = img.width / img.height;
        const maxW = fw - 0.36, maxH = fh - 0.36;
        let pw = maxW, ph = maxW / aspect;
        if (ph > maxH) { ph = maxH; pw = maxH * aspect; }
        photoMesh.scale.set(pw / maxW, ph / maxH, 1);
      }
    });
  }

  // Warm Picture Light Bar above frame
  const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8), goldMat);
  lampArm.rotation.x = Math.PI / 2;
  lampArm.position.set(0, fh / 2 + 0.42, 0.25);
  frameGroup.add(lampArm);

  const lampHood = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.3, 12), goldMat);
  lampHood.rotation.z = Math.PI / 2;
  lampHood.position.set(0, fh / 2 + 0.42, 0.52);
  frameGroup.add(lampHood);

  const lampGlow = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.04, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xffe4a8 })
  );
  lampGlow.position.set(0, fh / 2 + 0.36, 0.52);
  frameGroup.add(lampGlow);

  // 3D Engraved Caption Plaque below frame
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.56, 0.08),
    new THREE.MeshStandardMaterial({ map: createPlaqueTexture(photoData.caption), roughness: 0.45 })
  );
  plaque.position.set(0, -(fh / 2 + 0.68), 0.02);
  frameGroup.add(plaque);

  return frameGroup;
}

function museum() {
  museumRoom.clear();
  museumMotes.length = 0;
  museumYaw = 0;
  targetMuseumYaw = 0;

  const list = photos.length ? photos : [{ caption: 'Our memories are coming soon' }];
  const n = Math.max(list.length, 6);
  const R = Math.max(8.5, n * 1.18);

  // Ambient + Chandelier Warm Lighting
  museumRoom.add(new THREE.HemisphereLight(0xffd6e6, 0x3b182c, 0.95));
  const chandLight = new THREE.PointLight(0xffcfa0, 22, 36, 1.25);
  chandLight.position.set(0, 6.2, 0);
  museumRoom.add(chandLight);

  // Reflective Marble Floor
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(R + 3.2, 64),
    new THREE.MeshStandardMaterial({ color: 0x240f20, roughness: 0.16, metalness: 0.55 })
  );
  floor.rotation.x = -Math.PI / 2;
  museumRoom.add(floor);

  const medallion = new THREE.Mesh(
    new THREE.RingGeometry(2.2, 2.45, 64),
    new THREE.MeshBasicMaterial({ color: 0xd9a441 })
  );
  medallion.rotation.x = -Math.PI / 2;
  medallion.position.y = 0.015;
  museumRoom.add(medallion);

  // Curved Velvet Plum Gallery Wall + Gold Trim
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 2.6, R + 2.6, 8.6, 64, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2e122c, roughness: 0.85, side: THREE.BackSide })
  );
  wall.position.y = 4.3;
  museumRoom.add(wall);

  const ceiling = new THREE.Mesh(
    new THREE.CircleGeometry(R + 2.8, 64),
    new THREE.MeshStandardMaterial({ color: 0x1b0b1d, roughness: 0.9, side: THREE.BackSide })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 8.6;
  museumRoom.add(ceiling);

  // Romantic Crystal & Candle Chandelier
  const chand = new THREE.Group();
  chand.position.set(0, 6.8, 0);
  const chandRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.6, 0.06, 10, 48),
    new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.88, roughness: 0.22 })
  );
  chandRing.rotation.x = Math.PI / 2;
  chand.add(chandRing);
  for (let c = 0; c < 10; c++) {
    const ca = (c / 10) * Math.PI * 2;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe4aa })
    );
    bulb.position.set(Math.cos(ca) * 1.6, 0.16, Math.sin(ca) * 1.6);
    chand.add(bulb);
  }
  museumRoom.add(chand);

  // Place 3D Framed Photos around the rotunda
  list.forEach((p, i) => {
    const a = (i / list.length) * Math.PI * 2;
    const frame = create3DPhotoFrame(p);
    frame.position.set(Math.sin(a) * R, 3.1, -Math.cos(a) * R);
    frame.lookAt(0, 3.1, 0);
    museumRoom.add(frame);

    // Subtle warm accent light every other frame
    if (i % 2 === 0 || list.length <= 6) {
      const fLight = new THREE.PointLight(0xffd2a6, 6.5, 9, 1.5);
      fLight.position.set(Math.sin(a) * (R - 1.6), 4.8, -Math.cos(a) * (R - 1.6));
      museumRoom.add(fLight);
    }
  });

  // Floating Golden Romantic Motes inside Gallery
  for (let m = 0; m < 70; m++) {
    const mote = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 6, 6),
      new THREE.MeshBasicMaterial({ color: m % 2 ? 0xffd78e : 0xff8fab, transparent: true, opacity: 0.75 })
    );
    const ma = Math.random() * Math.PI * 2;
    const mr = 1.5 + Math.random() * (R - 2.2);
    mote.position.set(Math.cos(ma) * mr, 0.6 + Math.random() * 5.2, Math.sin(ma) * mr);
    museumRoom.add(mote);
    museumMotes.push({ mesh: mote, baseY: mote.position.y, ph: Math.random() * 6.28 });
  }

  museumRoom.visible = true;
  $('#museum-hint').hidden = false;
}

let isDraggingMuseum = false, lastDragX = 0;
canvas.addEventListener('pointerdown', e => {
  if (mode?.x !== 12) return;
  isDraggingMuseum = true;
  lastDragX = e.clientX;
});
window.addEventListener('pointermove', e => {
  if (mode?.x !== 12 || !isDraggingMuseum) return;
  targetMuseumYaw -= (e.clientX - lastDragX) * 0.0055;
  lastDragX = e.clientX;
});
window.addEventListener('pointerup', () => isDraggingMuseum = false);

function dance() {
  dancePivot.position.set(34, 0.18, 0);
  dancePivot.rotation.set(0, 0, 0);
  dancePivot.add(billu.root);
  dancePivot.add(aalu.root);
  // Keep background song playing continuously; only use synth fallback if no background song is set
  if (S.bgSong) return;
  const ac = ensureAudioCtx();
  let i = 0;
  const notes = [392, 494, 587, 494, 440, 523, 659, 523, 370, 440, 587, 440, 392, 494, 784, 587];
  synth = setInterval(() => {
    if (muted) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'triangle';
    o.frequency.value = notes[i++ % 16];
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(ac.destination);
    o.start();
    o.stop(t + 1);
  }, 450);
}

function kiss() { /* handled in 3D animation loop */ }

function bench() {
  const ac = window.ac ??= new AudioContext();
  ac.resume().catch(() => {});
  show = { start: Date.now(), next: 0 };
}

function letter() { $('#letter').hidden = false; }
$('#env').onclick = () => {
  $('#env').className = 'open';
  setTimeout(() => {
    if (!mode) return;
    $('#env').hidden = true;
    $('#paper').hidden = false;
    $('#paper').textContent = S.letter || 'Your letter is being written…';
  }, 1800);
};

// ── Label Projection Helper ─────────────────────────────────────────────────
const tmpV = new THREE.Vector3();
function projectLabel(el, worldPos) {
  tmpV.copy(worldPos).project(camera);
  if (tmpV.z > 1) { el.style.opacity = '0'; return; }
  el.style.opacity = '1';
  el.style.left = `${(tmpV.x * 0.5 + 0.5) * window.innerWidth}px`;
  el.style.top = `${(-tmpV.y * 0.5 + 0.5) * window.innerHeight}px`;
}

// ── Main Animation Loop ─────────────────────────────────────────────────────
let walkPhase = 0;
let danceTime = 0;
let facing = 1;

function resetPose(p) {
  p.upper.rotation.set(0, 0, 0);
  p.headGroup.rotation.set(0, 0, 0);
  p.leftArm.rotation.set(0, 0, 0);
  p.rightArm.rotation.set(0, 0, 0);
  p.leftLeg.rotation.set(0, 0, 0);
  p.rightLeg.rotation.set(0, 0, 0);
  p.openEyes.visible = true;
  p.shutEyes.visible = false;
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  skyMat.uniforms.uTime.value = t;

  // Animate fireflies
  const fArr = ffGeo.attributes.position.array;
  for (let i = 0; i < fireflyCount; i++) {
    const b = ffBase[i];
    fArr[i * 3] = b.x + Math.sin(t * b.sp + b.ph) * 0.55;
    fArr[i * 3 + 1] = b.y + Math.sin(t * b.sp * 1.3 + b.ph) * 0.35;
    fArr[i * 3 + 2] = b.z + Math.cos(t * b.sp * 0.8 + b.ph) * 0.45;
  }
  ffGeo.attributes.position.needsUpdate = true;

  // Disco ball & rotating spotlights
  discoBall.rotation.y = t * 0.9;
  discoRig.rotation.y = t * 0.75;
  const isDancing = mode?.x === 34;
  discoLights.forEach((dl, idx) => {
    dl.spot.intensity = isDancing ? 24 : 9;
    dl.cone.material.opacity = isDancing ? 0.19 : 0.07;
    dl.spot.color.setHSL(((t * 0.08 + idx / 3) % 1), 0.85, 0.68);
    dl.cone.material.color.copy(dl.spot.color);
  });

  // Floating 3D envelope
  env3D.position.y = 2.05 + Math.sin(t * 2.1) * 0.14;
  env3D.rotation.y = Math.sin(t * 0.9) * 0.35;

  // Player Movement
  if (!mode && $('#start').hidden) {
    playerX = Math.max(-2, Math.min(104, playerX + dir * 6.5 * dt));
    if (dir !== 0) facing = dir;
  }
  coupleGlow.position.set(playerX, 2.8, 2.2);

  // Couple Pose & Choreography
  resetPose(billu);
  resetPose(aalu);

  if (isDancing) {
    danceTime += dt;
    // 3D Romantic Waltz: face each other, hold hands & waist, glide & spin
    const waltzAngle = danceTime * 0.85;
    const glideR = 1.15;
    dancePivot.position.set(
      34 + Math.cos(waltzAngle * 0.5) * glideR,
      0.18 + Math.abs(Math.sin(danceTime * 2.2)) * 0.08,
      Math.sin(waltzAngle * 0.5) * glideR
    );
    dancePivot.rotation.y = waltzAngle;

    // Face each other closely
    billu.root.position.set(-0.34, 0, 0);
    billu.root.rotation.set(0, Math.PI / 2, 0);
    aalu.root.position.set(0.34, 0, 0);
    aalu.root.rotation.set(0, -Math.PI / 2, 0);

    // Ballroom / Slow-Dance Hold
    // Billu's right hand holds Aalu's left hand extended outward; left hand on Aalu's waist
    billu.rightArm.rotation.set(-1.15, 0, 0.55);
    aalu.leftArm.rotation.set(-1.15, 0, -0.55);
    billu.leftArm.rotation.set(-0.95, 0.2, -0.35);
    aalu.rightArm.rotation.set(-1.25, -0.2, 0.35);

    // Gentle sway + periodic romantic dip every ~7.5 seconds
    const dipCycle = (danceTime % 7.5);
    const dip = dipCycle > 5.8 ? Math.sin(((dipCycle - 5.8) / 1.7) * Math.PI) : 0;
    const sway = Math.sin(danceTime * 2.2) * 0.07;

    billu.upper.rotation.z = sway;
    billu.upper.rotation.x = dip * 0.24;
    aalu.upper.rotation.z = -sway;
    aalu.upper.rotation.x = -dip * 0.42;
    aalu.root.position.y = -dip * 0.06;

    // Subtle waltz footwork
    const step = Math.sin(danceTime * 2.2) * 0.22;
    billu.leftLeg.rotation.x = step;
    billu.rightLeg.rotation.x = -step;
    aalu.leftLeg.rotation.x = -step;
    aalu.rightLeg.rotation.x = step;

    heartTimer += dt;
    if (heartTimer > 0.38) {
      heartTimer = 0;
      spawnHeart3D(dancePivot.position.x, 1.9, dancePivot.position.z);
    }
  } else if (mode?.x === 56) {
    // 3D Kiss under Rose Arch
    billu.root.position.set(55.68, 0.06, 0.2);
    billu.root.rotation.set(0, Math.PI / 2, 0);
    aalu.root.position.set(56.32, 0.06, 0.2);
    aalu.root.rotation.set(0, -Math.PI / 2, 0);

    billu.upper.rotation.x = 0.14;
    aalu.upper.rotation.x = 0.14;
    billu.headGroup.rotation.x = 0.08;
    aalu.headGroup.rotation.x = 0.08;
    billu.leftArm.rotation.set(-0.9, 0.3, -0.2);
    billu.rightArm.rotation.set(-0.9, -0.3, 0.2);
    aalu.leftArm.rotation.set(-1.1, 0.2, -0.2);
    aalu.rightArm.rotation.set(-1.1, -0.2, 0.2);
    billu.openEyes.visible = aalu.openEyes.visible = false;
    billu.shutEyes.visible = aalu.shutEyes.visible = true;

    heartTimer += dt;
    if (heartTimer > 0.32) {
      heartTimer = 0;
      spawnHeart3D(56, 2.0, 0.2);
    }
  } else if (mode?.x === 78) {
    // Sit on Bench facing the moonlit lake & fireworks
    billu.root.position.set(77.52, 0.56, -2.25);
    billu.root.rotation.set(0, Math.PI, 0);
    aalu.root.position.set(78.48, 0.56, -2.25);
    aalu.root.rotation.set(0, Math.PI, 0);

    billu.leftLeg.rotation.x = -Math.PI / 2;
    billu.rightLeg.rotation.x = -Math.PI / 2;
    aalu.leftLeg.rotation.x = -Math.PI / 2;
    aalu.rightLeg.rotation.x = -Math.PI / 2;

    billu.upper.rotation.z = -0.06;
    aalu.upper.rotation.z = 0.08;
    billu.headGroup.rotation.x = -0.24;
    aalu.headGroup.rotation.x = -0.26;
  } else {
    // Walking / Idle along the path
    const isWalking = !mode && dir !== 0;
    if (isWalking) walkPhase += dt * 9.5;
    const swing = isWalking ? Math.sin(walkPhase) * 0.52 : 0;
    const bob = isWalking ? Math.abs(Math.sin(walkPhase)) * 0.06 : Math.sin(t * 2.2) * 0.015;

    const targetYaw = isWalking ? (facing > 0 ? Math.PI * 0.38 : -Math.PI * 0.38) : 0;
    billu.root.position.set(playerX - 0.55, 0.06 + bob, 0.25);
    aalu.root.position.set(playerX + 0.55, 0.06 + bob, 0.25);
    billu.root.rotation.y += (targetYaw - billu.root.rotation.y) * 0.14;
    aalu.root.rotation.y += (targetYaw - aalu.root.rotation.y) * 0.14;

    billu.leftLeg.rotation.x = swing;
    billu.rightLeg.rotation.x = -swing;
    billu.leftArm.rotation.x = -swing * 0.7;
    billu.rightArm.rotation.x = swing * 0.7;

    aalu.leftLeg.rotation.x = -swing;
    aalu.rightLeg.rotation.x = swing;
    aalu.leftArm.rotation.x = swing * 0.7;
    aalu.rightArm.rotation.x = -swing * 0.7;
  }

  // Update 3D Floating Hearts
  for (let i = floatingHearts.length - 1; i >= 0; i--) {
    const h = floatingHearts[i];
    h.life -= dt * 0.45;
    if (h.life <= 0) {
      scene.remove(h.mesh);
      h.mesh.material.dispose();
      floatingHearts.splice(i, 1);
    } else {
      h.mesh.position.y += h.vy * dt;
      h.mesh.rotation.y += h.rot * dt;
      h.mesh.material.opacity = h.life;
      h.mesh.material.transparent = true;
    }
  }

  // Fireworks Show on Bench
  if (show) {
    const now = Date.now();
    const done = now - show.start > (S.seconds || 120) * 1000;
    if (done) {
      $('#wish').hidden = false;
      $('#wish').textContent = S.wish || 'HAPPY NEW YEAR MY LOVE';
    }
    if (now > show.next) {
      show.next = now + (done ? 420 : 820);
      launchFirework();
      if (Math.random() < 0.55) launchFirework(-7, 'doubleHeart');
      if (done && Math.random() < 0.65) launchFirework(7, 'willow');
    }
  }
  updateFireworks(dt);

  // Smooth Cinematic Camera
  let camTargetX = playerX;
  let camTargetY = 3.2;
  let camTargetZ = 10.2;
  let lookX = playerX;
  let lookY = 1.65;
  let lookZ = -1.5;

  if (isDancing) {
    camTargetX = 34 + Math.sin(danceTime * 0.32) * 3.2;
    camTargetY = 2.75;
    camTargetZ = 7.4;
    lookX = 34;
    lookY = 1.45;
    lookZ = 0;
  } else if (mode?.x === 56) {
    camTargetX = 56;
    camTargetY = 2.1;
    camTargetZ = 5.4;
    lookX = 56;
    lookY = 1.5;
    lookZ = 0.2;
  } else if (mode?.x === 78) {
    camTargetX = 78;
    camTargetY = 2.6;
    camTargetZ = 7.2;
    lookX = 78;
    lookY = 8.2;
    lookZ = -22;
  }

  if (mode?.x === 12) {
    // 3D Museum Gallery Camera
    if (dir !== 0) targetMuseumYaw += dir * 1.45 * dt;
    museumYaw += (targetMuseumYaw - museumYaw) * 0.09;
    museumMotes.forEach(m => {
      m.mesh.position.y = m.baseY + Math.sin(t * 1.3 + m.ph) * 0.25;
    });

    const camR = 2.8;
    camera.position.set(
      museumCenter.x - Math.sin(museumYaw) * camR,
      2.95 + Math.sin(t * 0.8) * 0.04,
      museumCenter.z + Math.cos(museumYaw) * camR
    );
    camera.lookAt(
      museumCenter.x + Math.sin(museumYaw) * 6.0,
      2.95,
      museumCenter.z - Math.cos(museumYaw) * 6.0
    );
  } else {
    camera.position.x += (camTargetX - camera.position.x) * 0.07;
    camera.position.y += (camTargetY - camera.position.y) * 0.07;
    camera.position.z += (camTargetZ - camera.position.z) * 0.07;
    camera.lookAt(lookX, lookY, lookZ);
  }

  // Update UI & Projected Labels
  const n = near();
  $('#act').hidden = !!mode || !n;
  if (n) $('#act').textContent = n.btn;
  $('#exit').hidden = !mode;
  $('#pad').hidden = !!mode;
  $('#hint').hidden = !!mode || !$('#start').hidden;

  const billuWorld = new THREE.Vector3();
  const aaluWorld = new THREE.Vector3();
  billu.headGroup.getWorldPosition(billuWorld);
  aalu.headGroup.getWorldPosition(aaluWorld);
  billuWorld.y += 0.58;
  aaluWorld.y += 0.58;

  if (mode?.x !== 12 && $('#letter').hidden) {
    projectLabel($('#tag-billu'), billuWorld);
    projectLabel($('#tag-aalu'), aaluWorld);
    if (n && !mode) {
      $('#tag-spot').hidden = false;
      $('#tag-spot').textContent = n.title;
      projectLabel($('#tag-spot'), new THREE.Vector3(n.x, 4.4, -1.2));
    } else {
      $('#tag-spot').hidden = true;
    }
  } else {
    $('#tag-billu').style.opacity = '0';
    $('#tag-aalu').style.opacity = '0';
    $('#tag-spot').hidden = true;
  }

  composer.render();
  requestAnimationFrame(animate);
}
animate();

// ── Controls & Resize ───────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

$('#go').onclick = () => {
  $('#start').hidden = true;
  $('#mute').hidden = false;
  document.activeElement.blur();
  startAmbientSoundscape();
  startBgSong();
};
$('#mute').onclick = () => {
  muted = !muted;
  $('#mute').textContent = muted ? '🔇' : '🔊';
  if (bgAudio) bgAudio.muted = muted;
  if (audio) audio.muted = muted;
  if (!muted) startBgSong();
  setAmbientLevel(0.42);
};
$('#act').onclick = e => { e.target.blur(); enter(); };
$('#exit').onclick = exit;

for (const b of $('#pad').children) {
  b.onpointerdown = () => dir = +b.dataset.d;
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => dir = 0;
}

window.onkeydown = e => {
  const d = { ArrowLeft: -1, ArrowRight: 1, a: -1, A: -1, d: 1, D: 1 }[e.key];
  if (d) dir = d;
  if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') enter();
  if (e.key === 'Escape') exit();
};

window.onkeyup = e => {
  if (e.key.startsWith('Arrow') || ['a', 'A', 'd', 'D'].includes(e.key)) dir = 0;
};
window.onblur = () => dir = 0;
