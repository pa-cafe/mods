// The one picture of COFFEE TO GO: a kiosk seen from the barista's own eyes, the street beyond its window, the guests on
// the pavement, and the cup on the counter, all in a single three.js scene on one canvas. The page tells it what the game
// holds (who stands in the line, which cup is on the bench, what the weather is) and it draws that; it decides nothing.
import * as THREE from 'three';
import { hash } from '../../barista-blast/page/art.ts';
import { Kit, loadMarks } from '../../barista-blast/page/street3d-kit.ts';
import { StreetModels } from '../../barista-blast/page/street3d-models.ts';
import { createAssetLoader, type AssetLoader, type AssetStatus } from '../../kit/page/resilience.ts';
import type { Weather } from '../days.ts';
import type { LiquidId } from '../drinks.ts';
import { spilled, type Cup } from '../rules.ts';
import type { UpgradeId } from '../shop.ts';
import { Avenue, halo } from './avenue3d.ts';
import { Crowd } from './crowd3d.ts';
import { CupModel } from './cup3d.ts';
import { togoHost } from './host.ts';
import { COUNTER, Kiosk, WALL } from './kiosk3d.ts';
import { cupLook, framingOf, framings, lightAt, looks, type Framing, type View, type WeatherLook } from './look.ts';
import type { Picture, Queued, Spot, Worker } from './picture.ts';
import { loadAtlas } from './sprites.ts';

const rad = THREE.MathUtils.degToRad, deg = THREE.MathUtils.radToDeg;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (k: number) => k * k * (3 - 2 * k);
const EASE_MS = 520;
const MAX_FOV = 74;
/** Where the cup on the bench stands, and the sill it slides over to go out of the window. */
const ASIDE = new THREE.Vector3(0.2, COUNTER + 0.03, -0.13);
const BENCH = new THREE.Vector3(0, COUNTER, 0.05), SILL = new THREE.Vector3(0, COUNTER + 0.1, WALL + 0.08), BIN = new THREE.Vector3(0.62, COUNTER - 0.35, 1.0);
const SUN_AIM = new THREE.Vector3(0, 1, -2);
const RAIN = 1800, RAIN_HEIGHT = 9.5, RAIN_FALL = 12;

const skyVertex = `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const skyFragment = `
uniform vec3 c0; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunGlow;
varying vec3 vDir;
void main() {
  float h = max(vDir.y, 0.0);
  vec3 col = mix(c3, c2, smoothstep(0.0, 0.16, h));
  col = mix(col, c1, smoothstep(0.1, 0.45, h));
  col = mix(col, c0, smoothstep(0.4, 1.0, h));
  float s = max(dot(normalize(vDir), sunDir), 0.0);
  col += sunColor * (pow(s, 6.0) * 0.22 * sunGlow + pow(s, 48.0) * 0.5 * sunGlow);
  if (vDir.y < 0.0) col = c3;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Scene3d implements Picture {
  calm = false;
  readonly heads = { front: { x: 0, y: 0, on: false } as Spot, leaving: { x: 0, y: 0, on: false } as Spot };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(44, 1, 0.06, 1000);
  private readonly kit = new Kit();
  private readonly models = new StreetModels(this.kit);
  private readonly avenue = new Avenue(this.kit, this.models);
  private readonly kiosk = new Kiosk(togoHost().furniture());
  private readonly crowd = new Crowd();
  private readonly onBench = new CupModel();
  private readonly outgoing = new CupModel();
  private readonly owned: { dispose(): void }[] = [];

  // The sky and the lights.
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly skyScene = new THREE.Scene();
  private readonly pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private readonly sun = new THREE.DirectionalLight('#FFFFFF', 1);
  private readonly sunDir = new THREE.Vector3();
  private readonly hemi = new THREE.HemisphereLight('#FFFFFF', '#808080', 1);
  private readonly disc: THREE.Sprite;
  private readonly fog = new THREE.Fog('#FFFFFF', 20, 180);
  private look: WeatherLook = looks.sunny;
  private weather: Weather = 'sunny';
  /** How far through the day the light is, and how far it was when the sky last lit the room. */
  private share = 0; private lit = 0;
  /** When the camera last jolted, for a spill. */
  private jolt = -1e9;

  // The rain.
  private readonly rain: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly drops: Float32Array;

  // The camera.
  private framing: Framing = 'window';
  private readonly eye = new THREE.Vector3(); private readonly aim = new THREE.Vector3();
  private readonly eyeFrom = new THREE.Vector3(); private readonly aimFrom = new THREE.Vector3();
  private readonly eyeTo = new THREE.Vector3(); private readonly aimTo = new THREE.Vector3();
  private lens = { fov: 44, across: 58 }; private lensFrom = { fov: 44, across: 58 }; private lensTo = { fov: 44, across: 58 };
  private moved = 0;

  private width = 0; private height = 0;
  private now = 0;
  private cup: Cup | null = null; private pouring: LiquidId | null = null; private leaning = false;
  /** Where the barista has turned. */
  private view: View = 'front';
  /** The cup that is going out of the window to the guest `key`, or into the bin. */
  private flight: { kind: 'hand' | 'toss' | 'keep'; key: string; since: number } | null = null;
  private readonly point = new THREE.Vector3(); private readonly hand = new THREE.Vector3();
  private alive = true;
  private readonly atlasLoader: AssetLoader;
  private readonly streetLoader: AssetLoader;
  private readonly onAssetStatus?: (status: AssetStatus) => void;

  constructor(private readonly canvas: HTMLCanvasElement, onAssetStatus?: (status: AssetStatus) => void) {
    this.onAssetStatus = onAssetStatus;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const { renderer, scene } = this;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    scene.fog = this.fog;
    this.pmrem = new THREE.PMREMGenerator(renderer);

    // The sky is a dome painted in a shader from the day's four colours; a smaller copy of it, alone in its own scene, lights the room.
    const dome = new THREE.SphereGeometry(500, 32, 16); this.owned.push(dome);
    const color = () => ({ value: new THREE.Color() });
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c0: color(), c1: color(), c2: color(), c3: color(), sunColor: color(), sunDir: { value: this.sunDir }, sunGlow: { value: 1 } },
    });
    this.owned.push(this.skyMaterial);
    const sky = new THREE.Mesh(dome, this.skyMaterial); sky.renderOrder = -10; sky.frustumCulled = false;
    const near = new THREE.Mesh(dome, this.skyMaterial); near.scale.setScalar(0.1); near.frustumCulled = false;
    scene.add(sky); this.skyScene.add(near);

    // The sun, which shades the street and throws the awning's stripes across the counter, and the sky's own light.
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 70 });
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02; this.sun.target.position.copy(SUN_AIM);
    scene.add(this.sun, this.sun.target, this.hemi);
    const glow = halo('#FFFFFF'); this.owned.push(glow);
    const glowMaterial = new THREE.SpriteMaterial({ map: glow, color: '#FFD9A0', blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
    this.owned.push(glowMaterial);
    this.disc = new THREE.Sprite(glowMaterial); this.disc.scale.setScalar(120); this.disc.frustumCulled = false; scene.add(this.disc);

    // The place.
    scene.add(this.avenue.group, this.kiosk.group, this.crowd.group, this.onBench.group, this.outgoing.group);
    this.onBench.group.position.copy(BENCH); this.onBench.group.visible = false; this.outgoing.group.visible = false;
    this.onBench.group.rotation.y = 0.12;

    // The rain: streaks in a box outside the window, moved in place.
    this.drops = new Float32Array(RAIN * 6);
    for (let at = 0; at < RAIN; at++) {
      const x = (hash(at, 1) - 0.5) * 22, y = hash(at, 2) * RAIN_HEIGHT, z = -1.2 - hash(at, 3) * 13;
      this.drops.set([x, y, z, x + 0.05, y + 0.55, z], at * 6);
    }
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(this.drops, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#D8E4F2', transparent: true, opacity: 0.5, fog: false, depthWrite: false }));
    this.rain.frustumCulled = false; this.rain.visible = false; this.owned.push(geometry, this.rain.material);
    scene.add(this.rain);

    const { window: start } = framings;
    this.eye.set(...start.eye); this.aim.set(...start.at);
    this.lens.fov = start.fov; this.lens.across = start.across;
    this.eyeTo.copy(this.eye); this.aimTo.copy(this.aim); Object.assign(this.lensTo, this.lens);
    this.dress(looks.sunny);
    this.resize();
    const reportAssets = () => {
      if (!this.alive || !this.onAssetStatus) return;
      const a = this.atlasLoader.state().status, s = this.streetLoader.state().status;
      if (a === 'error' || s === 'error') this.onAssetStatus('error');
      else if (a === 'ready' && s === 'ready') this.onAssetStatus('ready');
      else this.onAssetStatus('loading');
    };
    this.atlasLoader = createAssetLoader(() => loadAtlas(), {
      onSuccess: image => { if (this.alive) this.crowd.ready(image); },
      onState: reportAssets,
    });
    this.streetLoader = createAssetLoader(() => Promise.all([loadMarks(), this.models.warm(0)]), {
      onSuccess: () => { if (this.alive) this.avenue.build(); },
      onState: reportAssets,
    });
    this.atlasLoader.start();
    this.streetLoader.start();
  }

  retryAssets() {
    if (!this.alive) return;
    if (this.atlasLoader.state().status !== 'ready') this.atlasLoader.retry();
    if (this.streetLoader.state().status !== 'ready') this.streetLoader.retry();
  }

  resize() {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    this.width = width; this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
  }

  start(weather: Weather, tools: number, owned: readonly UpgradeId[]) {
    this.kiosk.equip(tools, this.now); this.kiosk.upgrade(owned, this.now);
    this.weather = weather; this.share = 0; this.lit = 0;
    this.crowd.clear();
    this.onBench.set(null, this.now); this.outgoing.set(null, this.now);
    this.flight = null; this.cup = null; this.pouring = null; this.leaning = false;
    this.dress(looks[weather]);
    this.view = 'front'; this.framing = 'window';
    this.cut();
  }

  daylight(share: number) {
    if (share === this.share) return;
    this.share = share;
    // The sky's light on the room is the dear part, so it is lit again only when the light has moved far enough to see.
    const relight = Math.abs(share - this.lit) >= 0.06 || share === 0;
    if (relight) this.lit = share;
    this.dress(lightAt(this.weather, share), relight);
  }

  line(queued: readonly Queued[]) { this.crowd.line(queued); }

  /** The cup on the bench, and what runs into it. A cup that leaves the bench with no hand-over was tossed. */
  bench(cup: Cup | null, pouring: LiquidId | null, leaning: boolean) {
    const before = this.cup;
    this.cup = cup; this.pouring = pouring;
    if (cup && spilled(cup) && !(before && spilled(before))) this.jolt = this.now;
    this.onBench.set(cup ? cupLook(cup) : null, this.now);
    if (before && !cup && !this.flight) this.toss(before);
    this.leaning = leaning;
    this.reframe();
  }

  private reframe() {
    const framing = framingOf(this.cup, this.leaning, this.view);
    if (framing !== this.framing) { this.framing = framing; this.frame(); }
  }

  turn(view: View) { this.view = view; this.reframe(); }

  crew(workers: readonly Worker[], stock: { beans: number; milk: number }) {
    this.crowd.crew(workers, this.now);
    this.kiosk.stock(stock.beans, stock.milk);
  }

  bonk(key: string) { this.crowd.bonk(key, this.now); }

  private toss(cup: Cup) {
    this.outgoing.set(cupLook(cup), this.now, true);
    if (this.calm) { this.outgoing.set(null, this.now); return; }
    this.flight = { kind: 'toss', key: '', since: this.now };
  }

  kept(cup: Cup) {
    this.outgoing.set(cupLook(cup), this.now, true);
    if (this.calm) { this.outgoing.set(null, this.now); return; }
    this.flight = { kind: 'keep', key: '', since: this.now };
  }

  takings(sales: number) { this.kiosk.takings(sales); }
  shelf(carried: number, progress: number | null) { this.kiosk.shelf(carried, progress); }

  served(key: string, stars: 0 | 1 | 2 | 3, cup: Cup) {
    this.crowd.served(key, stars, this.now);
    this.outgoing.set(cupLook(cup), this.now, true);
    this.flight = { kind: 'hand', key, since: this.now };
  }

  // ---- The camera ----

  private target() {
    const to = framings[this.framing];
    this.eyeTo.set(...to.eye); this.aimTo.set(...to.at); this.lensTo.fov = to.fov; this.lensTo.across = to.across;
  }
  /** Starts the move to the framing, with a short ease. */
  private frame() {
    this.eyeFrom.copy(this.eye); this.aimFrom.copy(this.aim); Object.assign(this.lensFrom, this.lens);
    this.target(); this.moved = this.now;
    if (this.calm) this.cut();
  }
  /** Puts the camera at the framing at once. */
  private cut() {
    this.target(); this.eye.copy(this.eyeTo); this.aim.copy(this.aimTo); Object.assign(this.lens, this.lensTo);
    this.eyeFrom.copy(this.eyeTo); this.aimFrom.copy(this.aimTo); Object.assign(this.lensFrom, this.lensTo); this.moved = -1e9;
  }

  private steer(now: number) {
    const { camera } = this;
    if (this.moved > -1e8) {
      const k = this.calm ? 1 : ease(clamp((now - this.moved) / EASE_MS));
      this.eye.lerpVectors(this.eyeFrom, this.eyeTo, k); this.aim.lerpVectors(this.aimFrom, this.aimTo, k);
      this.lens.fov = this.lensFrom.fov + (this.lensTo.fov - this.lensFrom.fov) * k;
      this.lens.across = this.lensFrom.across + (this.lensTo.across - this.lensFrom.across) * k;
      if (k >= 1) this.moved = -1e9;
    }
    camera.position.copy(this.eye);
    // A breath of sway while the camera rests, unless the player has asked for calm.
    if (!this.calm) { camera.position.x += Math.sin(now / 2300) * 0.012; camera.position.y += Math.sin(now / 1700 + 1) * 0.006; }
    // A spill jolts the view, and it settles quickly.
    const jolt = (now - this.jolt) / 380;
    if (!this.calm && jolt < 1) { const k = (1 - jolt) ** 2 * 0.018; camera.position.x += Math.sin(now / 17) * k; camera.position.y += Math.cos(now / 23) * k; }
    camera.lookAt(this.aim);
    // The view is never narrower across than the framing says: a tall canvas gets the taller view it needs.
    const half = Math.tan(rad(this.lens.fov) / 2), need = Math.tan(rad(this.lens.across) / 2) / camera.aspect;
    camera.fov = Math.min(MAX_FOV, deg(2 * Math.atan(Math.max(half, need))));
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  // ---- The day ----

  /** Gives the whole scene the day's light. */
  private dress(look: WeatherLook, relight = true) {
    this.look = look;
    const { uniforms } = this.skyMaterial;
    look.sky.forEach((color, index) => (uniforms[`c${index}`].value as THREE.Color).set(color));
    this.sunDir.set(...look.sun.toward).normalize();
    (uniforms.sunColor.value as THREE.Color).set(look.sun.color); uniforms.sunGlow.value = look.sun.disc ? 1.3 : 0.4;
    this.fog.color.set(look.fog.color); this.fog.near = look.fog.near; this.fog.far = look.fog.far;
    this.sun.color.set(look.sun.color); this.sun.intensity = look.sun.power;
    this.sun.position.copy(this.sunDir).multiplyScalar(32).add(SUN_AIM);
    this.hemi.color.set(look.fill.sky); this.hemi.groundColor.set(look.fill.ground); this.hemi.intensity = look.fill.power;
    this.kiosk.lantern.intensity = look.lantern;
    this.avenue.dress(look); this.crowd.light(look.tint);
    this.disc.visible = look.sun.disc; this.disc.position.copy(this.sunDir).multiplyScalar(420); this.disc.material.color.set(look.sun.color);
    this.rain.visible = look.rain > 0; this.rain.geometry.setDrawRange(0, Math.round(RAIN * look.rain) * 2);
    if (!relight && this.env) return;
    this.env?.dispose(); this.env = this.pmrem.fromScene(this.skyScene, 0.03);
    this.scene.environment = this.env.texture; this.scene.environmentIntensity = look.wet > 0.5 ? 0.7 : 0.55;
  }

  // ---- A frame ----

  /** Moves where a figure of the world is on the canvas: its place in CSS pixels, and whether that place can be seen. */
  private place(spot: Spot, there: boolean) {
    if (!there) { spot.on = false; return; }
    this.point.project(this.camera);
    spot.x = (this.point.x * 0.5 + 0.5) * this.width; spot.y = (-this.point.y * 0.5 + 0.5) * this.height;
    spot.on = this.point.z < 1 && spot.x > 16 && spot.x < this.width - 16 && spot.y > 8 && spot.y < this.height - 8;
  }

  private fly(now: number) {
    const { flight, outgoing: out } = this;
    if (!flight) return;
    const t = now - flight.since, { group } = out;
    if (flight.kind === 'keep') {
      const k = clamp(t / 360);
      group.position.lerpVectors(BENCH, ASIDE, ease(k)); group.position.y += Math.sin(k * Math.PI) * 0.12; group.scale.setScalar(1 - 0.45 * k);
      if (k >= 1) { out.set(null, now); this.flight = null; group.scale.setScalar(1); }
      return;
    }
    if (flight.kind === 'toss') {
      const k = clamp(t / 420);
      group.position.lerpVectors(BENCH, BIN, k * k); group.position.y += Math.sin(k * Math.PI) * 0.22; group.rotation.set(0, 0, k * 2.6); group.scale.setScalar(1);
      if (k >= 1) { out.set(null, now); this.flight = null; group.rotation.set(0, 0, 0); }
      return;
    }
    if (t < 320) {
      const k = ease(t / 320);
      group.position.lerpVectors(BENCH, SILL, k); group.position.y += Math.sin(k * Math.PI) * 0.05;
    } else {
      if (!this.crowd.hand(flight.key, this.hand)) { out.set(null, now); this.flight = null; return; }
      const k = ease(clamp((t - 320) / 420));
      group.position.lerpVectors(SILL, this.hand, k); group.position.y += Math.sin(k * Math.PI) * 0.1;
      group.scale.setScalar(1 + 0.7 * k);
    }
    // The guest holds the cup from here on, so long as they are in sight.
    if (t >= 740 && !this.crowd.hand(flight.key, this.hand)) { out.set(null, now); this.flight = null; }
  }

  private fall(dt: number) {
    if (this.look.rain <= 0 || this.calm) return;
    const { drops } = this, fall = RAIN_FALL * Math.min(dt, 100) / 1000, count = Math.round(RAIN * this.look.rain);
    for (let at = 0; at < count; at++) {
      const base = at * 6;
      let y = drops[base + 1] - fall;
      if (y < 0) y += RAIN_HEIGHT;
      drops[base + 1] = y; drops[base + 4] = y + 0.55;
    }
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  draw(now: number, dt: number) {
    if (!this.alive || !this.width) return;
    this.now = now;
    this.steer(now);
    this.crowd.update(now, dt, this.calm);
    this.kiosk.update(now); this.onBench.update(now, this.pouring, this.calm); this.fly(now); this.outgoing.update(now, null, this.calm);
    this.fall(dt);
    this.place(this.heads.front, this.crowd.front(this.point));
    this.place(this.heads.leaving, this.crowd.leaver(this.point));
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (!this.alive) return;
    this.alive = false;
    this.atlasLoader.dispose(); this.streetLoader.dispose();
    this.crowd.dispose(); this.onBench.dispose(); this.outgoing.dispose(); this.kiosk.dispose(); this.avenue.dispose(); this.models.dispose(); this.kit.dispose();
    for (const item of this.owned) item.dispose();
    this.env?.dispose(); this.pmrem.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}

/** Stands the scene up on `canvas`. Throws where there is no WebGL. */
export function openScene(canvas: HTMLCanvasElement, onAssetStatus?: (status: AssetStatus) => void): Picture {
  return new Scene3d(canvas, onAssetStatus);
}
