import { SMALL_CAN_SCALE } from "./balance";
import type { CameraView } from "./camera-view";
import { WORLD_AVATAR_SCALE, BICYCLE_RIDER_LIFT, firstPersonEyeHeight } from "./avatar-scale";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Engine } from "./engine";
import { clearPoliceSight, type HidingSpot } from "./hiding";
import type { Bot } from "./bots";
import {
  DIG_CAN_DURATION,
  DIG_DUMPSTER_DURATION,
  HIDE_ENTER_DURATION,
  HIDE_EXIT_DURATION,
  applyDigAnimation,
  applyHideAnimation,
  dumpsterBaseYaw,
  type BinMotion,
  type DigAnimState,
  type HideAnimState,
} from "./action-anim";
import {
  BLOCK_PX,
  TRAINING_BOUNDS,
  DISTRICTS,
  NB,
  TILE,
  WORLD_PX,
  blockRing,
  collidesBuilding,
  districtOfBlock,
  rng,
  type Building,
  type BuildingKind,
} from "./world";
import { ITEMS } from "./types";
import { CarFactory, type CarRig3D } from "./cars3d";
import { Particles } from "./particles3d";
import { buildCityDetails, patternMaterial, type CityDetails } from "./props3d";
import { CAR_MODELS } from "./vehicles";
import { buildAvatar } from "./avatar3d";
import { buildPitbull, animatePitbull, type Pitbull } from "./pitbull3d";
import { defaultLook, lookKey, type Look } from "./look";
import { StreetCutaway, spatializeInstances, batchAvatarParts } from "./city-art";
import { ThirdPersonLook } from "./third-person-controls";
import { shopKind } from "./commerce";
import { LootArt } from "./loot-art";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildCarryArt, disposeCarryArt, setWornCarryLoad, type CarryArt } from "./carry-art";
import { trashCanArt } from "./character-art";
import { WORLD_EVENT_INFO } from "./engine";
import { WEAPONS, buildWeaponMesh, disposeWeaponMesh, type WeaponId } from "./weapons";
import {
  applyAttackAnimation,
  applyHitFlinch,
  applyNpcAttackPose,
  applyWeaponStance,
  attackDuration,
  meleeSlashSpec,
  resetCombatOffsets,
  type AttackState,
  type SlashArcSpec,
} from "./combat-anim";
import {
  ACTION_ANIM_DURATION,
  actionSurvivesMove,
  applyActionPose,
  applyLowEnergyPose,
  applyOngoingActionPose,
  type ActionAnimState,
  type ActionKind,
  applyBotPose,
} from "./action-anim";
import { vehicleCustomKey } from "./vehicle-custom";
import { NeighborhoodSky, binGeometry, foliageFinish, cloudShadeFinish, createOutdoorEnvironment, createBarkTextures, createLeafClusterTexture, heightToNormalTexture, buildTreeGeometry, buildDoorGeometry, ENV_UNIFORMS } from "./scene-finish";
import { StreetAtmosphere, atmosphereBudget, hazeRange, terrainHeight, type LampSpot } from "./street-atmosphere";

export type Quality = "low" | "medium" | "high";

const GROUND = 2.4; // top of block ground
const SIDEWALK = 2;
const CYCLE_MS = 24 * 60 * 1000; // 24 real minutes per in-game day

const H_BY_KIND: Record<BuildingKind, [number, number]> = {
  // The in-world pedestrian rig is ~24 units tall; doors and residential facades
  // use that as their visual ruler rather than making people tower over homes.
  house: [56, 70],
  gunshop: [58, 74],
  mechanic: [60, 78],
  mansion: [76, 104],
  traphouse: [46, 58],
  apartment: [112, 188],
  store: [52, 72],
  office: [190, 340],
  pawn: [54, 66],
  warehouse: [58, 78],
  hospital: [160, 160],
  police: [100, 100],
  hotdog: [48, 48],
};
const PITCHED = new Set<BuildingKind>(["house", "mansion", "traphouse"]);
const ROOF_COLORS = ["#7f1d1d", "#44403c", "#1e3a5f", "#57534e", "#78350f", "#334155"];
const PANTS = ["#1e3a8a", "#27272a", "#3f3f46", "#78350f", "#14532d", "#1e293b"];

const ITEM_SHAPES: Record<string, { s: [number, number, number]; c: string }> = {
  couch: { s: [34, 12, 15], c: "#8b5e3c" },
  fridge: { s: [14, 28, 14], c: "#e5e7eb" },
  tv: { s: [20, 14, 8], c: "#111827" },
  lamp: { s: [5, 24, 5], c: "#fde68a" },
  chair: { s: [12, 18, 12], c: "#1f2937" },
  treadmill: { s: [30, 10, 13], c: "#374151" },
  toys: { s: [14, 12, 14], c: "#f472b6" },
  clothes: { s: [16, 10, 14], c: "#60a5fa" },
  toaster: { s: [8, 7, 6], c: "#d1d5db" },
  speaker: { s: [8, 14, 8], c: "#0f172a" },
  xbox: { s: [14, 4, 10], c: "#16a34a" },
};

function smoothstep(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  backItem?: THREE.Group;
  blood: THREE.Mesh;
  ring?: THREE.Mesh;
  weaponId?: WeaponId;
  weaponMesh?: THREE.Group | null;
  phase: number;
  lx: number;
  lz: number;
  yaw: number;
  lastHp?: number;
  hitTimer?: number;
  hitSign?: number;
  lastAtkCd?: number;
  atkTimer?: number;
}

export class Renderer3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(48, 1, 5, 3000);
  composer: EffectComposer | null = null;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  engine: Engine;
  overlay: HTMLDivElement;
  effects: HTMLDivElement;
  vignette: HTMLDivElement;
  quality: Quality;
  readonly thirdPersonLook = new ThirdPersonLook();
  cameraView: CameraView = "third";
  setCameraView(view: CameraView) {
    if (this.cameraView === view) return;
    this.cameraView = view;
    this.thirdPersonLook.firstPerson = view === "first";
    this.lastCamMode = "";
  }
  private lastCamMode = "";
  private camGround = NaN;
  /** The direction the stick's "up" means. The shot is built directly from the
   * look heading, so this is exactly the view the player can see. */
  get movementHeading() {
    return this.thirdPersonLook.heading;
  }
  recenterCamera() {
    this.thirdPersonLook.recenter(this.engine.car?.angle ?? this.engine.angle);
  }
  timeText = "";
  isNight = false;

  private time = 0;
  private uNight = { value: 0 };
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private geo: Record<string, THREE.BufferGeometry> = {};
  private npcRigs = new Map<number, Rig>();
  private botRigs = new Map<number, Rig>();
  private carRigs = new Map<number, CarRig3D>();
  private otherRigs = new Map<number, { rig: Rig; car: CarRig3D; key: string }>();
  private cars!: CarFactory;
  private particles!: Particles;
  private details: CityDetails | null = null;
  private bH: number[] = [];
  private messes = new Map<number, THREE.Group>();
  private headlight: THREE.SpotLight | null = null;
  private headlightBeam: THREE.Mesh | null = null;
  private shadowFrustumHalf = 380;
  private shadowMapSize = 2048;
  private leafMaterial: THREE.Material | null = null;
  private leafMeshes: THREE.InstancedMesh[] = [];
  private gtao: GTAOPass | null = null;
  private gradePass: ShaderPass | null = null;
  private fill: THREE.DirectionalLight | null = null;
  private emitAcc = 0;
  private dealerRigs: Rig[] = [];
  private remyDog: { dog: Pitbull; dealer: number } | null = null;
  private player: Rig;
  private targetRing: THREE.Mesh;
  private eventBeacon: THREE.Mesh | null = null;
  private tracers: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number }[] = [];
  private tracerGeo = new THREE.CylinderGeometry(0.32, 0.32, 1, 6).rotateX(Math.PI / 2);
  private slashes: {
    group: THREE.Group;
    sweepNode: THREE.Group;
    geos: THREE.BufferGeometry[];
    mats: THREE.MeshBasicMaterial[];
    life: number;
    max: number;
    startYaw: number;
    sweepYaw: number;
  }[] = [];
  private flashes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number; baseScale: number }[] = [];
  private flashGeo = new THREE.OctahedronGeometry(1, 0);
  private playerAttack: AttackState | null = null;
  private lastStrikeSerial = 0;
  private lastAttackAt = -10;
  private comboIndex = 0;
  private camKick = 0;
  private lastDigSerial = 0;
  private lastActionSerial = 0;
  private actionAnim: ActionAnimState | null = null;
  private actionStartX = 0;
  private actionStartY = 0;
  private digAnim: DigAnimState | null = null;
  private hideAnim: HideAnimState | null = null;
  private prevHiding: HidingSpot | null = null;
  private animatedBin: { binId: number; kind: "can" | "dumpster"; x: number; y: number } | null = null;
  private binOverlay: {
    dumpRoot: THREE.Group;
    dumpHinge: THREE.Group;
    canLid: THREE.Group;
    canVoid: THREE.Mesh;
    geos: THREE.BufferGeometry[];
    mats: THREE.Material[];
  } | null = null;
  private debris: {
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    life: number;
    max: number;
    groundY: number;
    baseScale: number;
  }[] = [];
  private debrisGeo = new THREE.DodecahedronGeometry(1, 0);
  private fpActionDip = 0;
  private curbGroup: THREE.Group | null = null;
  private curbNodes = new Map<string, { g: THREE.Group; ring: THREE.Mesh; icon: THREE.Sprite }>();
  private curbWin = -999;
  private trashMeshes: { can: THREE.InstancedMesh; dump: THREE.InstancedMesh; canIdx: number[]; dumpIdx: number[]; used: Uint8Array } | null = null;
  private trashCheck = 0;
  private ownedGroup = new THREE.Group();
  private ownedKey = "";
  private ownedSpin: THREE.Object3D[] = [];
  private bTop: number[] = [];
  private emojiTex = new Map<string, THREE.Texture>();
  private surfaceTextures: THREE.Texture[] = [];
  private lampMat!: THREE.MeshStandardMaterial;
  private headlightMat!: THREE.MeshStandardMaterial;
  private sirenRed!: THREE.MeshStandardMaterial;
  private sirenBlue!: THREE.MeshStandardMaterial;
  private glowMats: THREE.MeshBasicMaterial[] = [];
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private labelEls: HTMLDivElement[] = [];
  private labelN = 0;
  private floatEls: HTMLDivElement[] = [];
  private floatN = 0;
  private w = 1;
  private h = 1;
  private castChars: boolean;
  private cutaway = new StreetCutaway();
  private lootArt = new LootArt();
  private sky: NeighborhoodSky | null = null;
  private atmosphere: StreetAtmosphere | null = null;
  private lampSpots: LampSpot[] = [];
  private frameDt = 0;
  private dayLevel = 1;
  private hemiDayGround = new THREE.Color("#4a4740");
  private hemiNightGround = new THREE.Color("#141a2b");

  constructor(canvas: HTMLCanvasElement, overlay: HTMLDivElement, effects: HTMLDivElement, engine: Engine, quality: Quality) {
    this.engine = engine;
    this.overlay = overlay;
    this.effects = effects;
    this.vignette = document.createElement("div");
    this.vignette.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    effects.appendChild(this.vignette);
    this.quality = quality;
    this.castChars = quality !== "low";

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== "low", powerPreference: "high-performance" });
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(quality === "high" ? Math.min(dpr, 2) : quality === "medium" ? Math.min(dpr, 1.65) : 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ACES filmic. (AgX was tried here and rejected: it flattened the daytime
    // sky and colours into a hazy pastel. The grading pass supplies the photo finish.)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // Outdoor sky & sun PMREM gives cars, windows, and puddles real sky reflections.
    this.scene.environment = createOutdoorEnvironment(this.renderer);
    const air = atmosphereBudget(quality);
    this.scene.fog = new THREE.Fog(0x9ec9f0, air.fogNear, air.fogFar);
    if (quality !== "low") {
      this.sky = new NeighborhoodSky();
      this.scene.add(this.sky.mesh);
    }

    this.hemi = new THREE.HemisphereLight(0xc2e2ff, 0x454136, 0.82);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3e0, 2.75);
    this.sun.castShadow = quality !== "low";
    const sm = quality === "high" ? 2048 : 1536;
    const half = quality === "high" ? 380 : 420;
    this.shadowMapSize = sm;
    this.shadowFrustumHalf = half;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.left = -half;
    sc.right = half;
    sc.top = half;
    sc.bottom = -half;
    sc.near = 10;
    sc.far = 1800;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = quality === "high" ? 0.45 : 0.65;
    this.sun.shadow.radius = quality === "high" ? 3.5 : 2.5;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    // Cool sky bounce from the opposite side lifts shadow tones so forms keep
    // their volume instead of going flat black. No shadow pass, so it is cheap.
    this.fill = new THREE.DirectionalLight(0x9db6e6, 0.32);
    this.scene.add(this.fill, this.fill.target);

    this.initGeometry();
    this.buildGround();
    this.buildBuildings();
    this.buildProps();
    if (engine.inTutorial) {
      const b = TRAINING_BOUNDS;
      const material = new THREE.MeshStandardMaterial({ color: 0x49555d, roughness: 0.9 });
      const wall = (x: number, z: number, width: number, depth: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 80, depth), material);
        mesh.position.set(x, 40, z); this.scene.add(mesh);
      };
      wall((b.minX + b.maxX) / 2, b.minY - 5, b.maxX - b.minX + 20, 10);
      wall((b.minX + b.maxX) / 2, b.maxY + 5, b.maxX - b.minX + 20, 10);
      wall(b.minX - 5, (b.minY + b.maxY) / 2, 10, b.maxY - b.minY);
      wall(b.maxX + 5, (b.minY + b.maxY) / 2, 10, b.maxY - b.minY);
    }
    this.cars = new CarFactory(quality, this.sirenRed, this.sirenBlue, this.headlightMat);
    this.particles = new Particles(this.scene, quality);
    this.details = buildCityDetails(this.scene, this.engine.world, this.bH, quality);
    this.atmosphere = new StreetAtmosphere(this.lampSpots, this.engine.world.buildings.map(b => ({
      x: b.x + b.w / 2, z: b.y + b.h / 2, w: b.w, d: b.h, h: this.bH[b.id] ?? 60,
    })), quality);
    this.scene.add(this.atmosphere.group);
    if (quality !== "low") {
      this.headlight = new THREE.SpotLight(0xfff1cc, 0, 580, 0.58, 0.72, 1.15);
      this.scene.add(this.headlight, this.headlight.target);
      const beamCanvas = document.createElement("canvas");
      beamCanvas.width = 128;
      beamCanvas.height = 256;
      const bg = beamCanvas.getContext("2d")!;
      const grad = bg.createLinearGradient(0, 256, 0, 0);
      grad.addColorStop(0, "rgba(255,244,205,0.42)");
      grad.addColorStop(0.35, "rgba(255,234,180,0.20)");
      grad.addColorStop(1, "rgba(255,220,150,0)");
      bg.fillStyle = grad;
      bg.beginPath();
      bg.moveTo(42, 256);
      bg.lineTo(86, 256);
      bg.lineTo(126, 0);
      bg.lineTo(2, 0);
      bg.closePath();
      bg.fill();
      const beamTex = new THREE.CanvasTexture(beamCanvas);
      this.surfaceTextures.push(beamTex);
      const beamGeo = new THREE.PlaneGeometry(88, 175).rotateX(-Math.PI / 2).translate(0, 0, -87.5);
      const beamMat = new THREE.MeshBasicMaterial({
        map: beamTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -5,
      });
      this.headlightBeam = new THREE.Mesh(beamGeo, beamMat);
      this.headlightBeam.visible = false;
      this.headlightBeam.renderOrder = 3;
      this.scene.add(this.headlightBeam);
    }
    this.buildTrash();
    this.buildDealers();
    this.scene.add(this.ownedGroup);
    this.buildCaspers();
    // Static architecture only. Shared people/car materials must remain intact.
    this.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      for (let parent: THREE.Object3D | null = o; parent; parent = parent.parent) {
        if (parent.userData.isAvatar) return;
      }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        // Buildings stay solid. The old see-through stipple is intentionally not applied.
        void this.cutaway;
      }
    });
    spatializeInstances(this.scene);

    this.player = null as unknown as Rig;
    this.rebuildPlayer();

    this.targetRing = new THREE.Mesh(
      new THREE.RingGeometry(17, 21, 40),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.targetRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.targetRing);

    if (this.leafMaterial) {
      this.scene.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).material === this.leafMaterial) this.leafMeshes.push(o as THREE.InstancedMesh);
      });
    }
    this.buildComposer();

    this.camPos.set(engine.x, 330, engine.y + 260);
    this.camLook.set(engine.x, 0, engine.y);
  }

  /** Post chain: ambient occlusion (HIGH), restrained bloom, tone mapping, grading. */
  private buildComposer() {
    if (this.quality === "low") return;
    const high = this.quality === "high";
    const composer = new EffectComposer(this.renderer);
    const samples = high ? 4 : 2;
    composer.renderTarget1.samples = samples;
    composer.renderTarget2.samples = samples;
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (high) {
      try {
        const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
        const gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
        gtao.updateGtaoMaterial({ radius: 14, distanceExponent: 1, thickness: 26, scale: 1.4, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
        gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
        gtao.blendIntensity = 1;
        // Leaf cards are alpha-tested, but the depth/normal buffer would see
        // solid quads, so they are hidden while that buffer is rendered.
        const hide = () => { for (const m of this.leafMeshes) m.visible = false; };
        const show = () => { for (const m of this.leafMeshes) m.visible = true; };
        // The pass calls these from render(); they are internal, hence the cast.
        const hooks = gtao as unknown as { _overrideVisibility: () => void; _restoreVisibility: () => void };
        const overrideVisibility = hooks._overrideVisibility.bind(gtao);
        hooks._overrideVisibility = () => { overrideVisibility(); hide(); };
        const restoreVisibility = hooks._restoreVisibility.bind(gtao);
        hooks._restoreVisibility = () => { restoreVisibility(); show(); };
        composer.addPass(gtao);
        this.gtao = gtao;
      } catch (error) {
        console.warn("Ambient occlusion unavailable on this device.", error);
      }
    }
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(high ? 512 : 256, high ? 512 : 256), high ? 0.16 : 0.14, 0.28, 2.55));
    composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, uNight: this.uNight, uTime: { value: 0 },
        uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uSharpen: { value: high ? 0.16 : 0.08 }, uGrain: { value: high ? 0.026 : 0.0 },
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uNight, uTime, uSharpen, uGrain;
        uniform vec2 uTexel;
        varying vec2 vUv;
        float grainHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          vec3 blur = (
            texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb +
            texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb
          ) * 0.25;
          vec3 col = c.rgb + (c.rgb - blur) * uSharpen;
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          // Photographic S-curve and split tone: cool shadows, warm highlights.
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
          vec3 shadowTint = mix(vec3(0.95, 0.98, 1.04), vec3(0.90, 0.95, 1.08), uNight);
          vec3 highTint = mix(vec3(1.04, 1.00, 0.95), vec3(1.05, 0.98, 0.91), uNight);
          col *= mix(shadowTint, highTint, smoothstep(0.12, 0.72, luma));
          vec2 d = vUv - 0.5;
          col *= mix(0.86, 1.0, 1.0 - smoothstep(0.30, 0.90, length(d)));
          // Fine film grain, strongest in the mid-tones, never in pure black or white.
          col += (grainHash(vUv * 917.0 + fract(uTime) * 37.0) - 0.5) * uGrain * (1.0 - abs(luma * 2.0 - 1.0));
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
        }`,
    });
    composer.addPass(this.gradePass);
    this.composer = composer;
  }

  // ---------------------------------------------------------------- setup
  private mat(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    const key = color + JSON.stringify(opts);
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts });
      this.mats.set(key, m);
    }
    return m;
  }

  private initGeometry() {
    const g = this.geo;
    g.box = new THREE.BoxGeometry(1, 1, 1);
    g.boxBase = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    g.leg = new RoundedBoxGeometry(4.2, 12, 4.2, 2, 0.8).translate(0, -6, 0);
    g.arm = new RoundedBoxGeometry(3.2, 12, 3.2, 2, 0.7).translate(0, -6, 0);
    g.torso = new THREE.CapsuleGeometry(6, 8, 4, 10);
    g.head = new THREE.SphereGeometry(5.4, 16, 12);
    g.hood = new THREE.SphereGeometry(6.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
    g.hat = new THREE.CylinderGeometry(5.6, 5.8, 3.5, 14);
    g.brim = new THREE.CylinderGeometry(7, 7, 0.8, 14);
    g.chain = new THREE.TorusGeometry(4.6, 0.8, 6, 16);
    g.ring = new THREE.RingGeometry(11, 14, 32);
    g.ball = new THREE.IcosahedronGeometry(1, 1);
    g.blood = new THREE.CircleGeometry(14, 20);
    g.wheel = new THREE.CylinderGeometry(4.6, 4.6, 3.4, 14).rotateX(Math.PI / 2);
    g.carBody = new THREE.BoxGeometry(38, 9, 20);
    g.carCabin = new THREE.BoxGeometry(19, 8, 17);
    // Ribbed steel can with a domed lid (replaces the smooth tapered cylinder).
    g.can = trashCanArt();
    g.dump = binGeometry("dumpster", this.quality !== "low");
    g.door = buildDoorGeometry();
    const tree = buildTreeGeometry(this.quality !== "low");
    g.trunk = tree.trunk;
    g.foliage = tree.foliage;
    g.pole = new THREE.CylinderGeometry(1.1, 1.4, 44, 6).translate(0, 22, 0);
    g.lampHead = new RoundedBoxGeometry(10, 2.5, 5, 2, .6).translate(4, 44, 0);
    g.roof = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
    g.diamond = new THREE.OctahedronGeometry(9, 0);
    g.beam = new THREE.CylinderGeometry(9, 9, 160, 16, 1, true).translate(0, 80, 0);
  }

  private emoji(e: string) {
    let t = this.emojiTex.get(e);
    if (!t) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d");
      if (g) {
        g.font = "96px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(e, 64, 72);
      }
      t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.emojiTex.set(e, t);
    }
    return t;
  }

  /** Matched PBR road albedo + roughness + true tangent-space normal map. */
  private roadTextures() {
    const S = this.quality === "high" ? 1024 : this.quality === "medium" ? 768 : 512;
    const k = S / BLOCK_PX;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d")!;
    // Realistic weathered dark charcoal urban asphalt (not cartoon blue-slate)
    g.fillStyle = "#26292e";
    g.fillRect(0, 0, S, S);

    const rc = document.createElement("canvas");
    rc.width = rc.height = S;
    const rg = rc.getContext("2d")!;
    rg.fillStyle = "rgb(228,228,228)";
    rg.fillRect(0, 0, S, S);

    const hc = document.createElement("canvas");
    hc.width = hc.height = S;
    const hg = hc.getContext("2d")!;
    hg.fillStyle = "rgb(128,128,128)";
    hg.fillRect(0, 0, S, S);

    const r = rng(42);
    // Broad weathered asphalt tone mottling
    for (let i = 0; i < 65; i++) {
      const x = r() * S, y = r() * S, rad = (18 + r() * 44) * k;
      const lighter = r() < 0.5;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, lighter ? "rgba(72,74,78,0.12)" : "rgba(14,15,18,0.16)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }

    // Coarse & fine crushed stone mineral aggregate baked into albedo, roughness, and heightfield
    const aggregate = this.quality === "high" ? 18000 : this.quality === "medium" ? 11000 : 5000;
    for (let i = 0; i < aggregate; i++) {
      const x = r() * S;
      const y = r() * S;
      const bright = r() < 0.42;
      const v = bright ? 68 + Math.floor(r() * 42) : 16 + Math.floor(r() * 22);
      const warm = Math.floor((r() - 0.5) * 8);
      const sz = r() < 0.72 ? 1.4 : 2.4;
      g.fillStyle = `rgba(${v + warm},${v},${v - warm},${bright ? 0.22 : 0.28})`;
      g.fillRect(x, y, sz, sz);
      const hv = bright ? 166 + Math.floor(r() * 52) : 76 + Math.floor(r() * 34);
      hg.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
      hg.fillRect(x, y, sz, sz);
      if (i % 2 === 0) {
        const rv = bright ? 245 : 185;
        rg.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
        rg.fillRect(x, y, sz, sz);
      }
    }

    const band = 2 * TILE * k;

    // Curb gutter channels along both edges of every street
    const gutter = (x: number, y: number, w: number, h: number) => {
      g.fillStyle = "rgba(12,13,15,0.42)";
      g.fillRect(x, y, w, h);
      rg.fillStyle = "rgba(130,130,130,0.55)";
      rg.fillRect(x, y, w, h);
      hg.fillStyle = "rgba(72,72,72,0.55)";
      hg.fillRect(x, y, w, h);
    };
    gutter(band, 0, S - band, 5.5 * k);
    gutter(band, band - 5.5 * k, S - band, 5.5 * k);
    gutter(0, band, 5.5 * k, S - band);
    gutter(band - 5.5 * k, band, 5.5 * k, S - band);

    // Asphalt patch repairs + recessed glossy tar sealant cracks
    for (let i = 0; i < 10; i++) {
      const px = r() * S, py = r() * band;
      const pw = (14 + r() * 32) * k, ph = (7 + r() * 12) * k;
      g.fillStyle = "rgba(15,17,20,0.34)";
      g.fillRect(px, py, pw, ph);
      rg.fillStyle = "rgba(155,155,155,0.5)";
      rg.fillRect(px, py, pw, ph);
      hg.fillStyle = "rgba(148,148,148,0.45)";
      hg.fillRect(px, py, pw, ph);
    }
    g.strokeStyle = "rgba(10,11,13,0.68)";
    g.lineWidth = Math.max(1.1, 1.0 * k);
    rg.strokeStyle = "rgba(85,85,85,0.75)";
    rg.lineWidth = Math.max(1.4, 1.2 * k);
    hg.strokeStyle = "rgba(32,32,32,0.85)";
    hg.lineWidth = Math.max(1.4, 1.2 * k);
    for (let i = 0; i < 14; i++) {
      let cx = r() < 0.5 ? band + r() * (S - band) : r() * band;
      let cy = r() < 0.5 ? r() * band : band + r() * (S - band);
      g.beginPath(); rg.beginPath(); hg.beginPath();
      g.moveTo(cx, cy); rg.moveTo(cx, cy); hg.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) {
        cx += (r() - 0.5) * 18 * k;
        cy += (r() - 0.5) * 18 * k;
        g.lineTo(cx, cy); rg.lineTo(cx, cy); hg.lineTo(cx, cy);
      }
      g.stroke(); rg.stroke(); hg.stroke();
    }

    // Polished darker tire wear tracks (lower roughness catches sunlight & headlights)
    g.fillStyle = "rgba(10,11,13,0.20)";
    rg.fillStyle = "rgba(135,135,135,0.62)";
    hg.fillStyle = "rgba(106,106,106,0.35)";
    for (const off of [0.22, 0.34, 0.66, 0.78]) {
      g.fillRect(band, band * off - band * 0.036, S - band, band * 0.072);
      g.fillRect(band * off - band * 0.036, band, band * 0.072, S - band);
      rg.fillRect(band, band * off - band * 0.036, S - band, band * 0.072);
      rg.fillRect(band * off - band * 0.036, band, band * 0.072, S - band);
      hg.fillRect(band, band * off - band * 0.036, S - band, band * 0.072);
      hg.fillRect(band * off - band * 0.036, band, band * 0.072, S - band);
    }

    // Oil stains & damp road sheen patches
    for (let i = 0; i < 12; i++) {
      const horiz = r() < 0.5;
      const x = horiz ? band + r() * (S - band) : r() * band;
      const y = horiz ? r() * band : band + r() * (S - band);
      const rad = (6 + r() * 16) * k;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(6,8,11,0.30)");
      gr.addColorStop(1, "rgba(6,8,11,0)");
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, y, rad * 1.6, rad, r() * 3, 0, Math.PI * 2); g.fill();
      const rgr = rg.createRadialGradient(x, y, 0, x, y, rad);
      rgr.addColorStop(0, "rgba(62,62,62,0.88)");
      rgr.addColorStop(1, "rgba(220,220,220,0)");
      rg.fillStyle = rgr;
      rg.beginPath(); rg.ellipse(x, y, rad * 1.6, rad, r() * 3, 0, Math.PI * 2); rg.fill();
    }

    // Cast-iron manhole cover with concentric ring relief + storm drain grates
    const mhX = band * 0.52, mhY = band * 0.52, mhR = 4.8 * k;
    g.fillStyle = "#3a3d42";
    g.beginPath(); g.arc(mhX, mhY, mhR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#16181c"; g.lineWidth = Math.max(1.2, 1.0 * k); g.stroke();
    rg.fillStyle = "rgb(115,115,115)";
    rg.beginPath(); rg.arc(mhX, mhY, mhR, 0, Math.PI * 2); rg.fill();
    hg.fillStyle = "rgb(175,175,175)";
    hg.beginPath(); hg.arc(mhX, mhY, mhR, 0, Math.PI * 2); hg.fill();
    hg.strokeStyle = "rgb(45,45,45)"; hg.lineWidth = Math.max(1.5, 1.2 * k); hg.stroke();
    for (const [gx, gy] of [[band + 28 * k, 2.8 * k], [2.8 * k, band + 28 * k]]) {
      g.fillStyle = "#121519"; g.fillRect(gx, gy, 7.5 * k, 4.8 * k);
      hg.fillStyle = "rgb(35,35,35)"; hg.fillRect(gx, gy, 7.5 * k, 4.8 * k);
      g.fillStyle = "#484d54"; hg.fillStyle = "rgb(168,168,168)";
      for (let b = 0; b < 4; b++) {
        g.fillRect(gx + (0.9 + b * 1.7) * k, gy + 0.5 * k, 0.85 * k, 3.8 * k);
        hg.fillRect(gx + (0.9 + b * 1.7) * k, gy + 0.5 * k, 0.85 * k, 3.8 * k);
      }
    }

    // Realistic weathered thermoplastic road paint (off-white & warm traffic amber)
    g.fillStyle = "rgba(218,219,214,0.52)";
    g.fillRect(band, 2.2 * k, S - band, 1.3 * k);
    g.fillRect(band, band - 3.5 * k, S - band, 1.3 * k);
    g.fillRect(2.2 * k, band, 1.3 * k, S - band);
    g.fillRect(band - 3.5 * k, band, 1.3 * k, S - band);
    g.fillStyle = "rgba(216,168,64,0.86)";
    for (let x = band + 6 * k; x < S - 10 * k; x += 28 * k) g.fillRect(x, band / 2 - 1.5 * k, 14 * k, 2.8 * k);
    for (let y = band + 6 * k; y < S - 10 * k; y += 28 * k) g.fillRect(band / 2 - 1.5 * k, y, 2.8 * k, 14 * k);
    g.fillStyle = "rgba(222,224,220,0.80)";
    for (let i = 0; i < 6; i++) {
      g.fillRect(band + 4 * k, (3 + i * (64 / 6)) * k, 16 * k, (64 / 12.8) * k);
      g.fillRect((3 + i * (64 / 6)) * k, band + 4 * k, (64 / 12.8) * k, 16 * k);
    }
    g.fillRect(band + 22 * k, 2.2 * k, 2.1 * k, band - 4.4 * k);
    g.fillRect(2.2 * k, band + 22 * k, band - 4.4 * k, 2.1 * k);
    // Scuff aggregate flecks back over road paint so markings read painted on rough tarmac
    for (let i = 0; i < 1600; i++) {
      const sx = r() * S, sy = r() * S;
      g.fillStyle = "rgba(32,35,40,0.34)";
      g.fillRect(sx, sy, 1.6, 1.6);
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;

    const roughnessMap = new THREE.CanvasTexture(rc);
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = Math.min(8, maxAniso);

    const normalMap = this.quality !== "low" ? heightToNormalTexture(hc, 2.6, true, Math.min(8, maxAniso)) : null;
    return { map, roughnessMap, normalMap };
  }

  /** Fine architectural plaster/masonry grain with subtle story lines & weathering. */
  private facadeTexture() {
    const size = this.quality === "high" ? 512 : 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#f7f4ed";
    ctx.fillRect(0, 0, size, size);
    const rand = rng(619);
    const specks = this.quality === "low" ? 1200 : 3800;
    for (let i = 0; i < specks; i++) {
      const shade = Math.floor(194 + rand() * 58);
      ctx.fillStyle = `rgba(${shade},${shade - 2},${shade - 6},${0.08 + rand() * 0.14})`;
      const s = rand() < 0.88 ? 1 : 2;
      ctx.fillRect(rand() * size, rand() * size, s, s);
    }
    // Subtle vertical weathering washes
    for (let i = 0; i < 18; i++) {
      const x = rand() * size;
      const w = 6 + rand() * 18;
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, "rgba(70,65,58,0.06)");
      grad.addColorStop(0.5, "rgba(70,65,58,0)");
      grad.addColorStop(1, "rgba(55,50,45,0.09)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, w, size);
    }
    // Crisp architectural course & story seams
    for (let y = 32; y < size; y += 64) {
      ctx.fillStyle = "rgba(88,82,72,0.13)";
      ctx.fillRect(0, y, size, 1.5);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(0, y + 1.5, size, 1);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.surfaceTextures.push(texture);
    return texture;
  }

  private roofTextures() {
    const S = this.quality === "high" ? 512 : 256;
    const scale = S / 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext("2d")!;
    const hc = document.createElement("canvas");
    hc.width = hc.height = S;
    const hg = hc.getContext("2d")!;
    const random = rng(93);
    ctx.fillStyle = "#b8b6b0";
    ctx.fillRect(0, 0, S, S);
    hg.fillStyle = "rgb(90,90,90)";
    hg.fillRect(0, 0, S, S);
    for (let row = 0; row < 16; row++) for (let column = -1; column < 9; column++) {
      const x = (column * 32 + (row % 2) * 16) * scale, y = row * 16 * scale;
      const value = Math.floor(148 + random() * 72);
      ctx.fillStyle = `rgb(${value},${value - 2},${value - 5})`;
      ctx.fillRect(x + scale, y + scale, 31 * scale, 15 * scale);
      // Shingle mineral grit & slope height gradient for realistic normal shading
      const grad = hg.createLinearGradient(0, y, 0, y + 16 * scale);
      grad.addColorStop(0, "rgb(115,115,115)");
      grad.addColorStop(0.84, "rgb(218,218,218)");
      grad.addColorStop(0.88, "rgb(42,42,42)");
      grad.addColorStop(1, "rgb(52,52,52)");
      hg.fillStyle = grad;
      hg.fillRect(x + scale, y + scale, 30.5 * scale, 15 * scale);
      ctx.fillStyle = "rgba(255,255,255,0.10)";
      ctx.fillRect(x + scale, y + scale, 31 * scale, 1.8 * scale);
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      ctx.fillRect(x, y + 13.8 * scale, 32 * scale, 2.4 * scale);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(x, y, 1.4 * scale, 16 * scale);
    }
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const map = new THREE.CanvasTexture(canvas);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(3, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    this.surfaceTextures.push(map);
    const normalMap = this.quality !== "low" ? heightToNormalTexture(hc, 3.2, true, maxAniso) : null;
    if (normalMap) {
      normalMap.repeat.set(3, 3);
      this.surfaceTextures.push(normalMap);
    }
    return { map, normalMap };
  }

  private buildGround() {
    // asphalt with world-aligned UVs so road markings line up with the block grid
    const pad = 2500;
    const x0 = -pad;
    const x1 = WORLD_PX + pad;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array([x0, 0, x0, x1, 0, x0, x1, 0, x1, x0, 0, x1]);
    const uv = new Float32Array([x0 / BLOCK_PX, 1 - x0 / BLOCK_PX, x1 / BLOCK_PX, 1 - x0 / BLOCK_PX, x1 / BLOCK_PX, 1 - x1 / BLOCK_PX, x0 / BLOCK_PX, 1 - x1 / BLOCK_PX]);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    const { map: roadMap, roughnessMap: roadRough, normalMap: roadNormal } = this.roadTextures();
    this.surfaceTextures.push(roadMap, roadRough);
    if (roadNormal) this.surfaceTextures.push(roadNormal);
    const road = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: roadMap,
      roughness: 0.92,
      metalness: this.quality === "low" ? 0 : 0.1,
      envMapIntensity: this.quality === "low" ? 0.55 : 1.05,
      ...(roadNormal ? { roughnessMap: roadRough, normalMap: roadNormal, normalScale: new THREE.Vector2(this.quality === "high" ? 1.05 : 0.8, this.quality === "high" ? 1.05 : 0.8) } : {}),
    }));
    road.receiveShadow = true;
    this.scene.add(road);

    const n = NB * NB;
    const walk = new THREE.InstancedMesh(this.geo.boxBase, patternMaterial(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 }), "sidewalk"), n);
    const lawn = new THREE.InstancedMesh(this.geo.boxBase, patternMaterial(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 }), "lawn"), n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let i = 0;
    for (let by = 0; by < NB; by++)
      for (let bx = 0; bx < NB; bx++) {
        const ring = blockRing(bx, by);
        const d = districtOfBlock(bx, by);
        m.compose(new THREE.Vector3(ring.x + ring.s / 2, 0, ring.y + ring.s / 2), q, new THREE.Vector3(ring.s, SIDEWALK, ring.s));
        walk.setMatrixAt(i, m);
        walk.setColorAt(i, col.set(DISTRICTS[d].kind === "slum" ? "#8e877c" : "#aaa79e"));
        const inner = ring.s - TILE * 2 + 8;
        m.compose(new THREE.Vector3(ring.x + ring.s / 2, 0, ring.y + ring.s / 2), q, new THREE.Vector3(inner, GROUND, inner));
        lawn.setMatrixAt(i, m);
        lawn.setColorAt(i, col.set(DISTRICTS[d].ground));
        i++;
      }
    walk.receiveShadow = lawn.receiveShadow = true;
    if (this.quality !== "low") {
      // Drifting cloud shade gives daytime streets a sense of open sky and motion.
      cloudShadeFinish(road.material as THREE.MeshStandardMaterial, 0.34);
      cloudShadeFinish(walk.material as THREE.MeshStandardMaterial, 0.34);
      cloudShadeFinish(lawn.material as THREE.MeshStandardMaterial, 0.34);
    }
    this.scene.add(walk, lawn);
  }

  /**
   * World-space architectural PBR facade shader: renders running-bond brick,
   * horizontal clapboard siding, precast concrete panels, modern office glass
   * curtain walls, and corrugated warehouse steel — complete with analytical
   * normal-map relief (dFdx/dFdy), recessed Fresnel windows, stone plinths,
   * and rooftop gravel tar — all in the single instanced building draw.
   */
  private windowMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.05 });
    const uNight = this.uNight;
    m.customProgramCacheKey = () => "arch-facade-pbr-v4";
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = uNight;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
attribute float aWin;
attribute float aStyle;
varying float vWin;
varying float vStyle;
varying float vLocalY;
varying vec3 vWPos;
varying vec3 vWN;`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
vec4 wpp = vec4(transformed, 1.0);
vec3 wnn = objectNormal;
#ifdef USE_INSTANCING
wpp = instanceMatrix * wpp;
wnn = mat3(instanceMatrix) * wnn;
#endif
wpp = modelMatrix * wpp;
vWPos = wpp.xyz;
vWN = normalize(mat3(modelMatrix) * wnn);
vWin = aWin;
vStyle = aStyle;
vLocalY = transformed.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uNight;
varying float vWin;
varying float vStyle;
varying float vLocalY;
varying vec3 vWPos;
varying vec3 vWN;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
float winMask = 0.0;
float winLit = 0.0;
float wallHeight = 0.5;
float wallMetal = 0.04;
float wallRough = 0.84;
vec3 roomEmitColor = vec3(1.0, 0.78, 0.44);
float detailFade = 1.0 - smoothstep(0.45, 2.6, length(fwidth(vWPos)));
if (abs(vWN.y) < 0.5) {
  float u = abs(vWN.x) > 0.5 ? vWPos.z : vWPos.x;
  float wy = vWPos.y - 2.4;
  float sx = vWin > 1.5 ? 15.0 : 22.0;
  float sy = vWin > 1.5 ? 17.0 : 15.0;

  // --- World-space architectural wall material by building style ---
  float microGrain = (fNoise(vec2(u, wy) * 0.85) - 0.5) * 0.12 * detailFade;
  float macroWeather = (fNoise(vec2(u * 0.055, wy * 0.03)) - 0.5) * 0.16;
  if (vStyle < 0.5) {
    // 0: Running-bond brick masonry with mortar joints & per-brick tonal variation
    float row = floor(wy / 2.2);
    vec2 buv = vec2((u + mod(row, 2.0) * 2.8) / 5.6, wy / 2.2);
    vec2 bf = fract(buv);
    vec2 bfw = max(fwidth(buv) * 1.15, vec2(0.01));
    vec2 brick = smoothstep(vec2(0.06, 0.11) - bfw, vec2(0.06, 0.11) + bfw, bf)
               * (1.0 - smoothstep(vec2(0.94, 0.89) - bfw, vec2(0.94, 0.89) + bfw, bf));
    float bMask = brick.x * brick.y;
    float bVar = hash12(floor(buv));
    vec3 brickCol = diffuseColor.rgb * (0.82 + bVar * 0.32 + microGrain);
    vec3 mortarCol = vec3(0.56, 0.53, 0.48);
    diffuseColor.rgb = mix(mortarCol, brickCol, mix(1.0, bMask, detailFade));
    wallHeight = mix(0.15, 0.82 + (bVar - 0.5) * 0.16 + microGrain, bMask);
    wallRough = mix(0.95, 0.84, bMask);
  } else if (vStyle < 1.5) {
    // 1: Horizontal residential clapboard wood siding with soft under-plank shadow
    float plankCoord = wy / 2.6;
    float pf = fract(plankCoord);
    float pfw = max(fwidth(plankCoord) * 1.35, 0.02);
    float shadowLine = 1.0 - smoothstep(0.0, 0.16 + pfw, pf);
    float topLip = smoothstep(0.84, 0.96, pf) * 0.05;
    float woodGrain = (fNoise(vec2(u * 0.16, floor(plankCoord) * 7.3)) - 0.5) * 0.06;
    diffuseColor.rgb *= (0.96 + woodGrain + topLip - shadowLine * 0.14 * detailFade);
    wallHeight = mix(0.36, 0.50 + pf * 0.36, smoothstep(0.0, 0.18 + pfw, pf));
    wallRough = 0.80;
  } else if (vStyle < 2.5) {
    // 2: Architectural precast concrete / limestone panels + floor ledges
    vec2 puv = vec2(u / 18.0, wy / sy);
    vec2 pf = fract(puv);
    vec2 pfw = max(fwidth(puv) * 1.15, vec2(0.008));
    vec2 panel = smoothstep(vec2(0.025, 0.03) - pfw, vec2(0.025, 0.03) + pfw, pf)
               * (1.0 - smoothstep(vec2(0.975, 0.97) - pfw, vec2(0.975, 0.97) + pfw, pf));
    float seam = 1.0 - panel.x * panel.y;
    float pVar = (hash12(floor(puv)) - 0.5) * 0.09;
    float belt = smoothstep(0.0, 0.08, pf.y) * (1.0 - smoothstep(0.08, 0.14, pf.y));
    diffuseColor.rgb *= (0.94 + pVar + microGrain * 1.15) * (1.0 - seam * 0.26 * detailFade);
    diffuseColor.rgb += vec3(0.05) * belt * detailFade;
    wallHeight = 0.72 - seam * 0.48 + belt * 0.25 + microGrain * 0.5;
    wallRough = 0.80;
  } else if (vStyle < 3.5) {
    // 3: Modern downtown office glass curtain-wall with dark structural mullions
    vec2 guv = vec2(u / 11.0, wy / 16.0);
    vec2 gf = fract(guv);
    vec2 gfw = max(fwidth(guv) * 1.1, vec2(0.006));
    float spandrel = 1.0 - smoothstep(0.24 - gfw.y, 0.24 + gfw.y, gf.y);
    float mullX = 1.0 - smoothstep(0.045 - gfw.x, 0.045 + gfw.x, gf.x) * (1.0 - smoothstep(0.955 - gfw.x, 0.955 + gfw.x, gf.x));
    float mullY = 1.0 - smoothstep(0.035 - gfw.y, 0.035 + gfw.y, gf.y) * (1.0 - smoothstep(0.965 - gfw.y, 0.965 + gfw.y, gf.y));
    float frame = clamp(mullX + mullY, 0.0, 1.0);
    vec3 spandrelCol = diffuseColor.rgb * 0.48 + vec3(0.06, 0.09, 0.13);
    vec3 frameCol = vec3(0.14, 0.16, 0.19);
    diffuseColor.rgb = mix(spandrelCol, frameCol, frame);
    wallHeight = mix(0.45, 0.95, frame);
    wallMetal = mix(0.35, 0.72, frame);
    wallRough = mix(0.26, 0.36, frame);
  } else {
    // 4: Corrugated industrial steel warehouse panels
    float rib = sin(u * 2.2);
    float seamY = 1.0 - smoothstep(0.0, 0.04, fract(wy / 22.0));
    diffuseColor.rgb *= (0.88 + rib * 0.10 * detailFade - seamY * 0.22 * detailFade);
    wallHeight = 0.5 + rib * 0.42 - seamY * 0.3;
    wallMetal = 0.48;
    wallRough = 0.46;
  }

  // Subtle vertical rain/weather streaks and upper roof cornice band
  diffuseColor.rgb *= (1.0 + macroWeather * 0.75);
  float cornice = smoothstep(0.955, 0.985, vLocalY);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.14), cornice * 0.75);
  wallHeight = mix(wallHeight, 0.96, cornice);

  // --- Recessed architectural windows with Fresnel reflection & interior depth ---
  vec2 cc = vec2(u / sx, (vWPos.y - 3.0) / sy);
  vec2 cell = floor(cc);
  vec2 f = fract(cc);
  vec2 edge = max(fwidth(cc) * 0.85, vec2(0.002));
  bool isCurtain = vStyle >= 2.5 && vStyle < 3.5;
  vec2 winMin = isCurtain ? vec2(0.08, 0.24) : vec2(0.21, 0.30);
  vec2 winMax = isCurtain ? vec2(0.92, 0.92) : vec2(0.79, 0.84);
  vec2 inner = smoothstep(winMin - edge, winMin + edge, f)
    * (1.0 - smoothstep(winMax - edge, winMax + edge, f));
  vec2 outer = smoothstep(winMin - 0.045 - edge, winMin - 0.045 + edge, f)
    * (1.0 - smoothstep(winMax + 0.045 - edge, winMax + 0.045 + edge, f));
  float eligible = step(10.0, vWPos.y) * step(0.5, vWin) * (1.0 - smoothstep(0.94, 0.97, vLocalY));
  winMask = inner.x * inner.y * eligible;
  float trim = max(0.0, outer.x * outer.y * eligible - winMask);
  float roomSeed = hash12(cell + floor(vWPos.xz / 300.0) * 7.0);
  winLit = step(0.62, roomSeed);

  // View-dependent Fresnel sky reflection + subtle interior room depth
  vec3 viewDir = normalize(cameraPosition - vWPos);
  float ndv = max(dot(normalize(vWN), viewDir), 0.0);
  float fresnel = pow(1.0 - ndv, 2.6);
  float roomDepth = hash12(cell + 29.1);
  vec3 interiorDay = mix(vec3(0.05, 0.07, 0.10), vec3(0.16, 0.17, 0.19), roomDepth * f.y);
  vec3 skyRefl = mix(vec3(0.24, 0.40, 0.58), vec3(0.68, 0.82, 0.95), f.y);
  vec3 nightRefl = mix(vec3(0.04, 0.07, 0.13), vec3(0.16, 0.23, 0.36), f.y);
  vec3 glass = mix(interiorDay, mix(skyRefl, nightRefl, uNight), mix(0.32, 0.88, fresnel));
  // Deep recessed window shadow along top lintel and jamb edges
  float recess = smoothstep(winMin.x, winMin.x + 0.07, f.x) * (1.0 - smoothstep(winMax.x - 0.07, winMax.x, f.x))
    * smoothstep(winMin.y, winMin.y + 0.07, f.y) * (1.0 - smoothstep(winMax.y - 0.09, winMax.y, f.y));
  glass *= mix(0.42, 1.0, recess);
  // Venetian blinds / curtains inside select residential & office windows
  float blind = step(0.54, hash12(cell + 13.7)) * smoothstep(0.58, 0.62, f.y) * (0.85 + 0.15 * sin(f.y * 55.0));
  float curtain = step(0.66, hash12(cell + 5.1)) * ((1.0 - smoothstep(winMin.x + 0.02, winMin.x + 0.14, f.x)) + smoothstep(winMax.x - 0.14, winMax.x - 0.02, f.x));
  glass = mix(glass, vec3(0.48, 0.44, 0.37), clamp(blind * 0.45 + curtain * 0.55, 0.0, 0.7));
  float glint = 1.0 - smoothstep(0.012, 0.09, abs(f.x + f.y * 0.55 - 0.78));
  glass += vec3(0.20, 0.25, 0.28) * glint * (1.0 - uNight);
  // Window sash / mullion bars
  float mullionX = 1.0 - smoothstep(0.010, 0.024, abs(f.x - 0.5));
  float mullionY = isCurtain ? 0.0 : (1.0 - smoothstep(0.010, 0.024, abs(f.y - 0.57)));
  float sash = clamp(mullionX + mullionY, 0.0, 1.0);
  glass = mix(glass, vec3(0.11, 0.13, 0.15), sash * 0.85);

  vec3 trimCol = isCurtain ? vec3(0.16, 0.18, 0.21) : vec3(0.76, 0.74, 0.69);
  diffuseColor.rgb = mix(diffuseColor.rgb, trimCol, trim * 0.94);
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, winMask);
  // Recessed window glass sits deeper than frame trim in the bump heightfield
  wallHeight = mix(wallHeight, 0.94, trim);
  wallHeight = mix(wallHeight, 0.04, winMask * (1.0 - sash));

  // Stone sill shadow below every window
  float sill = (1.0 - smoothstep(winMin.y - 0.02, winMin.y, f.y)) * smoothstep(winMin.y - 0.075, winMin.y - 0.035, f.y);
  diffuseColor.rgb *= 1.0 - sill * outer.x * eligible * 0.30;

  // Ground-floor architectural stone foundation plinth + street-level contact AO grime
  float plinth = 1.0 - smoothstep(6.8, 8.6, wy);
  vec3 plinthCol = vec3(0.38, 0.37, 0.35) * (0.9 + microGrain);
  diffuseColor.rgb = mix(diffuseColor.rgb, plinthCol, plinth * 0.58);
  float grime = 1.0 - smoothstep(0.0, 16.0, wy);
  diffuseColor.rgb *= 1.0 - grime * 0.34;

  // Warm tungsten, soft cream, and cool fluorescent/TV interior room lighting at night
  float winTone = hash12(cell + 41.3);
  roomEmitColor = winTone > 0.84 ? vec3(0.56, 0.80, 1.0)
                : mix(vec3(1.0, 0.72, 0.34), vec3(1.0, 0.90, 0.66), winTone);
  // Dim slightly behind blinds so night windows feel inhabited
  winLit *= (1.0 - blind * 0.45);
} else if (vWN.y > 0.5) {
  // Flat commercial rooftops: weathered tar-and-gravel membrane
  float rGravel = fNoise(vWPos.xz * 0.35) * 0.18 + fNoise(vWPos.xz * 1.4) * 0.10 * detailFade;
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.42, vec3(0.28, 0.29, 0.31), 0.65) * (0.85 + rGravel);
  wallHeight = 0.4 + rGravel * 1.2;
  wallRough = 0.92;
}`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
roughnessFactor = mix(wallRough, 0.06, winMask);`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `#include <metalnessmap_fragment>
metalnessFactor = mix(wallMetal, 0.18, winMask);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
{
  if (detailFade > 0.01) {
    vec3 dpdx = dFdx(vViewPosition);
    vec3 dpdy = dFdy(vViewPosition);
    vec3 r1 = cross(dpdy, normal);
    vec3 r2 = cross(normal, dpdx);
    float det = dot(dpdx, r1);
    if (abs(det) > 1e-6) {
      vec3 surfGrad = sign(det) * (dFdx(wallHeight) * r1 + dFdy(wallHeight) * r2);
      normal = normalize(abs(det) * normal - surfGrad * 0.85 * detailFade);
    }
  }
}`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
totalEmissiveRadiance += roomEmitColor * winMask * winLit * uNight * 1.28;`,
        );
    };
    return m;
  }

  private buildBuildings() {
    const bs = this.engine.world.buildings;
    const edgeSegments = this.quality === "high" ? 3 : 2;
    const geo = new RoundedBoxGeometry(1, 1, 1, edgeSegments, 0.012).translate(0, 0.5, 0);
    const aWin = new Float32Array(bs.length);
    const aStyle = new Float32Array(bs.length);
    const facade = this.windowMaterial();
    facade.map = this.facadeTexture();
    facade.roughness = 0.82;
    facade.envMapIntensity = 1.05;
    facade.needsUpdate = true;
    if (this.quality !== "low") cloudShadeFinish(facade, 0.28);
    const mesh = new THREE.InstancedMesh(geo, facade, bs.length);
    const pitched = bs.filter((b) => PITCHED.has(b.kind));
    const { map: roofMap, normalMap: roofNormal } = this.roofTextures();
    const roofs = new THREE.InstancedMesh(this.geo.roof, new THREE.MeshStandardMaterial({
      color: "#fff", map: roofMap, roughness: 0.84,
      ...(roofNormal ? { normalMap: roofNormal, normalScale: new THREE.Vector2(1.15, 1.15) } : {}),
    }), pitched.length);
    const doors = new THREE.InstancedMesh(this.geo.door, new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.58, metalness: 0.12 }), bs.length);
    const awnings = new THREE.InstancedMesh(this.geo.boxBase, new THREE.MeshStandardMaterial({ color: "#fff", roughness: 0.72 }), bs.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const earthBase = new THREE.Color("#b8afa2");
    let ri = 0;
    let ai = 0;
    bs.forEach((b, i) => {
      const r = rng(b.id * 131 + 7);
      const [lo, hi] = H_BY_KIND[b.kind];
      const h = lo + r() * (hi - lo);
      this.bH[b.id] = h;
      m.compose(new THREE.Vector3(b.x + b.w / 2, GROUND, b.y + b.h / 2), q, new THREE.Vector3(b.w, h, b.h));
      mesh.setMatrixAt(i, m);
      // Ground building paint gently toward authentic masonry/plaster tones
      col.set(b.color);
      const hsl = { h: 0, s: 0, l: 0 };
      col.getHSL(hsl);
      col.setHSL(hsl.h, hsl.s * 0.62, Math.min(0.74, hsl.l * 0.92));
      col.lerp(earthBase, 0.14);
      mesh.setColorAt(i, col);
      aWin[i] = PITCHED.has(b.kind) || b.kind === "warehouse" ? 1 : 2;
      // Assign realistic architectural material style per building type
      if (b.kind === "warehouse") aStyle[i] = 4;
      else if (b.kind === "office") aStyle[i] = b.id % 3 === 0 ? 2 : 3;
      else if (b.kind === "hospital" || b.kind === "police") aStyle[i] = 2;
      else if (b.kind === "house" || b.kind === "mansion" || b.kind === "traphouse") aStyle[i] = b.id % 3 === 0 ? 0 : 1;
      else if (b.kind === "store" || b.kind === "pawn" || b.kind === "gunshop" || b.kind === "mechanic" || b.kind === "hotdog") aStyle[i] = b.id % 2 === 0 ? 0 : 2;
      else aStyle[i] = b.id % 2 === 0 ? 0 : 2; // apartments: brick or concrete panels
      let top = GROUND + h;
      if (PITCHED.has(b.kind)) {
        const rh = Math.min(b.w, b.h) * 0.42;
        m.compose(new THREE.Vector3(b.x + b.w / 2, GROUND + h, b.y + b.h / 2), q, new THREE.Vector3(b.w * 1.1, rh, b.h * 1.1));
        roofs.setMatrixAt(ri, m);
        roofs.setColorAt(ri, col.set(ROOF_COLORS[Math.floor(r() * ROOF_COLORS.length)]));
        ri++;
        top += rh;
      }
      this.bTop[b.id] = top;
      // An in-world person is about 24 units tall; a doorway should feel
      // navigable by that person, not like a low slot in the facade.
      const doorHeight = b.kind === "warehouse" ? 38 : 32;
      const dz = b.doorSide === "top" ? b.y - 1 : b.y + b.h - 2;
      m.compose(new THREE.Vector3(b.doorX, GROUND, dz + 1.5), q, new THREE.Vector3(18, doorHeight, 3.4));
      doors.setMatrixAt(i, m);
      if (b.kind === "store" || b.kind === "pawn" || b.kind === "gunshop" || b.kind === "mechanic") {
        const az = b.doorSide === "top" ? b.y - 7 : b.y + b.h + 7;
        m.compose(new THREE.Vector3(b.x + b.w / 2, GROUND + 36, az), q, new THREE.Vector3(b.w * 0.8, 2, 14));
        awnings.setMatrixAt(ai, m);
        awnings.setColorAt(ai, col.set(b.kind === "pawn" ? "#b45309" : b.kind === "gunshop" ? "#7f1d1d" : b.kind === "mechanic" ? "#0e7490" : (["#991b1b", "#166534", "#1e40af", "#6b21a8"] as string[])[b.id % 4]));
        ai++;
      }
    });
    awnings.count = ai;
    geo.setAttribute("aWin", new THREE.InstancedBufferAttribute(aWin, 1));
    geo.setAttribute("aStyle", new THREE.InstancedBufferAttribute(aStyle, 1));
    for (const x of [mesh, roofs, doors, awnings]) {
      x.castShadow = true;
      x.receiveShadow = true;
      x.instanceMatrix.needsUpdate = true;
      if (x.instanceColor) x.instanceColor.needsUpdate = true;
      x.computeBoundingSphere();
    }
    this.scene.add(mesh, roofs, doors, awnings);

    // hospital cross & police stripe
    const hosp = this.engine.world.hospital;
    const cross = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ef4444", emissiveIntensity: 1.5 });
    const c1 = new THREE.Mesh(this.geo.box, red);
    c1.scale.set(60, 3, 18);
    const c2 = new THREE.Mesh(this.geo.box, red);
    c2.scale.set(18, 3, 60);
    cross.add(c1, c2);
    cross.position.set(hosp.x + hosp.w / 2, this.bTop[hosp.id] + 2, hosp.y + hosp.h / 2);
    this.scene.add(cross);
  }

  private caspersSign: THREE.MeshStandardMaterial | null = null;

  private buildCaspers() {
    const b = this.engine.world.home;
    const top = this.bTop[b.id] ?? GROUND + 34;
    const cx = b.x + b.w / 2;
    const cz = b.y + b.h / 2;
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // giant rooftop hot dog
    const bun = this.mat("#e8a75c", { roughness: 0.8 });
    const dog = this.mat("#b4412c", { roughness: 0.35, metalness: 0.05 });
    const mustard = new THREE.MeshStandardMaterial({ color: "#facc15", emissive: "#facc15", emissiveIntensity: 0.4, roughness: 0.4 });
    const hd = new THREE.Group();
    const bunGeo = new THREE.CapsuleGeometry(9, 70, 8, 16).rotateZ(Math.PI / 2);
    const b1 = new THREE.Mesh(bunGeo, bun);
    b1.position.set(0, 0, 7);
    const b2 = new THREE.Mesh(bunGeo, bun);
    b2.position.set(0, 0, -7);
    const sausage = new THREE.Mesh(new THREE.CapsuleGeometry(7, 92, 8, 16).rotateZ(Math.PI / 2), dog);
    sausage.position.y = 6;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) pts.push(new THREE.Vector3(-44 + i * 2.2, 13.5, Math.sin(i * 0.9) * 4));
    const squiggle = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 1.4, 6), mustard);
    for (const m of [b1, b2, sausage, squiggle]) {
      m.castShadow = true;
      hd.add(m);
    }
    hd.position.set(cx, top + 34, cz);
    hd.rotation.y = 0.15;
    g.add(hd);
    add(new THREE.CylinderGeometry(2, 2, 26, 8).translate(0, 13, 0), this.mat("#52525b", { metalness: 0.7, roughness: 0.3 }), cx - 30, top, cz);
    add(new THREE.CylinderGeometry(2, 2, 26, 8).translate(0, 13, 0), this.mat("#52525b", { metalness: 0.7, roughness: 0.3 }), cx + 30, top, cz);

    // neon sign above the door
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const x = c.getContext("2d")!;
    x.fillStyle = "#1a0505";
    x.fillRect(0, 0, 512, 128);
    x.font = "900 italic 78px 'Arial Black', Impact, sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.shadowColor = "#ff3b3b";
    x.shadowBlur = 24;
    x.fillStyle = "#ffe4e4";
    x.fillText("CASPER'S", 256, 56);
    x.font = "700 24px Arial, sans-serif";
    x.shadowColor = "#facc15";
    x.fillStyle = "#fde68a";
    x.fillText("🌭 HOT DOGS • EST. 1987 🌭", 256, 108);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.caspersSign = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: "#ffffff", emissiveIntensity: 1, roughness: 0.4 });
    const front = b.doorSide === "top" ? b.y : b.y + b.h;
    const fdir = b.doorSide === "top" ? -1 : 1;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(110, 27.5), this.caspersSign);
    sign.position.set(cx, top + 4, front + fdir * 1.2);
    if (fdir < 0) sign.rotation.y = Math.PI;
    g.add(sign);

    // striped awning
    const ac = document.createElement("canvas");
    ac.width = 128;
    ac.height = 8;
    const ag = ac.getContext("2d")!;
    for (let i = 0; i < 8; i++) {
      ag.fillStyle = i % 2 ? "#ffffff" : "#dc2626";
      ag.fillRect(i * 16, 0, 16, 8);
    }
    const at = new THREE.CanvasTexture(ac);
    at.colorSpace = THREE.SRGBColorSpace;
    const awning = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.9, 1.5, 16), new THREE.MeshStandardMaterial({ map: at, roughness: 0.7 }));
    awning.position.set(cx, GROUND + 34, front + fdir * 8);
    awning.rotation.x = fdir * -0.25;
    awning.castShadow = true;
    g.add(awning);

    // patio tables with umbrellas
    for (const ox of [-58, 58]) {
      const tx = cx + ox;
      const tz = front + fdir * 22;
      add(new THREE.CylinderGeometry(7, 7, 1, 14).translate(0, 9, 0), this.mat("#f8fafc"), tx, GROUND, tz);
      add(new THREE.CylinderGeometry(0.8, 0.8, 26, 6).translate(0, 13, 0), this.mat("#71717a"), tx, GROUND, tz);
      add(new THREE.ConeGeometry(14, 6, 8).translate(0, 27, 0), this.mat(ox < 0 ? "#dc2626" : "#facc15"), tx, GROUND, tz);
    }
    // home marker: glowing house icon
    const homeIcon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.emoji("🏠"), depthWrite: false }));
    homeIcon.scale.set(26, 26, 1);
    homeIcon.position.set(cx, top + 78, cz);
    g.add(homeIcon);
    this.scene.add(g);
  }

  private buildProps() {
    const w = this.engine.world;
    const r = rng(777);
    const trees: THREE.Vector3[] = [];
    const lamps: { p: THREE.Vector3; rot: number }[] = [];
    for (let by = 0; by < NB; by++)
      for (let bx = 0; bx < NB; bx++) {
        const d = districtOfBlock(bx, by);
        const kind = DISTRICTS[d].kind;
        const ring = blockRing(bx, by);
        const list = w.blockIndex.get(`${bx},${by}`) ?? [];
        const want = kind === "suburb" ? 9 : kind === "rich" ? 12 : kind === "slum" ? 3 : 0;
        for (let i = 0, tries = 0; i < want && tries < 60; tries++) {
          const x = ring.x + TILE + 10 + r() * (ring.s - TILE * 2 - 20);
          const z = ring.y + TILE + 10 + r() * (ring.s - TILE * 2 - 20);
          const hit = list.some((b) => x > b.x - 16 && x < b.x + b.w + 16 && z > b.y - 22 && z < b.y + b.h + 22);
          if (hit) continue;
          trees.push(new THREE.Vector3(x, GROUND, z));
          i++;
        }
        // street lamps at block corners
        const s = ring.s;
        lamps.push({ p: new THREE.Vector3(ring.x + s - 6, SIDEWALK, ring.y + s - 6), rot: -Math.PI * 0.25 });
        lamps.push({ p: new THREE.Vector3(ring.x + s / 2, SIDEWALK, ring.y + 4), rot: Math.PI / 2 });
        lamps.push({ p: new THREE.Vector3(ring.x + s / 2, SIDEWALK, ring.y + s - 4), rot: -Math.PI / 2 });
      }
    const bark = createBarkTextures(Math.min(4, this.renderer.capabilities.getMaxAnisotropy()));
    this.surfaceTextures.push(bark.map, bark.normalMap);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: "#c8b8a6",
      map: bark.map,
      roughness: 0.94,
      ...(this.quality !== "low" ? { normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.2, 1.2) } : {}),
    });
    const trunk = new THREE.InstancedMesh(this.geo.trunk, trunkMat, trees.length);
    const leafTex = createLeafClusterTexture(Math.min(4, this.renderer.capabilities.getMaxAnisotropy()));
    this.surfaceTextures.push(leafTex);
    const foliage = new THREE.MeshStandardMaterial({
      map: leafTex, color: "#ffffff", vertexColors: true, roughness: 0.9,
      alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide,
    });
    this.leafMaterial = this.quality === "low" ? foliage : foliageFinish(foliage);
    const fol = new THREE.InstancedMesh(this.geo.foliage, this.leafMaterial, trees.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    trees.forEach((p, i) => {
      const s = 0.82 + r() * 0.58;
      q.setFromEuler(new THREE.Euler(0, r() * Math.PI * 2, 0));
      m.compose(p, q, new THREE.Vector3(s, s, s));
      trunk.setMatrixAt(i, m);
      fol.setMatrixAt(i, m);
      // Natural botanical greens (olive-oak, deep pine, sunlit maple). The leaf
      // texture multiplies this tint, so it is lighter than the final foliage.
      fol.setColorAt(i, col.setHSL(0.23 + r() * 0.09, 0.34 + r() * 0.16, 0.52 + r() * 0.16));
    });
    trunk.castShadow = fol.castShadow = true;
    fol.receiveShadow = true;
    this.scene.add(trunk, fol);

    this.lampMat = new THREE.MeshStandardMaterial({ color: "#fff7d6", emissive: "#ffd27a", emissiveIntensity: 0 });
    const pole = new THREE.InstancedMesh(this.geo.pole, this.mat("#30343b", { metalness: 0.6, roughness: 0.4 }), lamps.length);
    const head = new THREE.InstancedMesh(this.geo.lampHead, this.lampMat, lamps.length);
    lamps.forEach((l, i) => {
      q.setFromEuler(new THREE.Euler(0, l.rot, 0));
      m.compose(l.p, q, new THREE.Vector3(1, 1, 1));
      pole.setMatrixAt(i, m);
      head.setMatrixAt(i, m);
    });
    pole.castShadow = true;
    this.lampSpots = lamps.map(l => ({ x: l.p.x, z: l.p.z, rot: l.rot }));
    this.scene.add(pole, head);

    this.headlightMat = new THREE.MeshStandardMaterial({ color: "#fffbe6", emissive: "#fff3c4", emissiveIntensity: 0.5 });
    this.sirenRed = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ff2020", emissiveIntensity: 3 });
    this.sirenBlue = new THREE.MeshStandardMaterial({ color: "#3b82f6", emissive: "#2050ff", emissiveIntensity: 3 });
  }

  private buildTrash() {
    const bins = this.engine.world.trash;
    const cans = bins.filter((b) => b.kind === "can");
    const dumps = bins.filter((b) => b.kind === "dumpster");
    const can = new THREE.InstancedMesh(this.geo.can, new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.36, metalness: 0.6, envMapIntensity: 1.1, side: THREE.DoubleSide }), cans.length);
    const dump = new THREE.InstancedMesh(this.geo.dump, new THREE.MeshStandardMaterial({ color: "#fff", vertexColors: true, roughness: 0.6, metalness: 0.25 }), dumps.length);
    const canIdx: number[] = [];
    const dumpIdx: number[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const smallCan = new THREE.Vector3().setScalar(SMALL_CAN_SCALE);
    const col = new THREE.Color("#2f8f5b");
    let ci = 0;
    let di = 0;
    for (const b of bins) {
      if (b.kind === "can") {
        m.compose(new THREE.Vector3(b.x, SIDEWALK, b.y), q, smallCan);
        can.setMatrixAt(ci, m);
        can.setColorAt(ci, col);
        canIdx[b.id] = ci++;
      } else {
        q.setFromEuler(new THREE.Euler(0, b.id % 2 ? 0 : Math.PI / 2, 0));
        m.compose(new THREE.Vector3(b.x, SIDEWALK, b.y), q, one);
        dump.setMatrixAt(di, m);
        dump.setColorAt(di, col.set("#1f6f4a"));
        dumpIdx[b.id] = di++;
        q.identity();
        col.set("#2f8f5b");
      }
    }
    can.castShadow = dump.castShadow = true;
    can.receiveShadow = dump.receiveShadow = true;
    can.userData.mutable = dump.userData.mutable = true;
    this.scene.add(can, dump);
    this.trashMeshes = { can, dump, canIdx, dumpIdx, used: new Uint8Array(bins.length) };
  }

  private buildDealers() {
    for (const d of this.engine.world.dealers) {
      const rig = d.id === "tweety" ? this.remyRig() : this.makeRig("#4c1d95", "#8d5524", "#18181b", "dealer");
      rig.root.position.set(d.x, SIDEWALK, d.y);
      rig.lx = d.x;
      rig.lz = d.y;
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.glowMats.push(beamMat);
      const beam = new THREE.Mesh(this.geo.beam, beamMat);
      rig.root.add(beam);
      const ring = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.6;
      ring.scale.setScalar(1.4);
      rig.root.add(ring);
      this.scene.add(rig.root);
      this.dealerRigs.push(rig);
    }
  }

  /** Remy: dark skin, backwards cap, hoodie, gold chain, and his fawn pitbull at his side. */
  private remyRig(): Rig {
    const look: Look = {
      ...defaultLook(), gender: "male", skin: "#3b2417", build: "average",
      hair: "buzz", hairColor: "#0f0f0f", facial: "goatee",
      top: "hoodie", topColor: "#27272a", bottom: "jeans", pantsColor: "#1e3a5f", shoesColor: "#f8fafc",
      hat: "backwards", hatColor: "#b91c1c", glasses: "none", back: "none", chain: true,
    };
    const rig = this.avatarRig(look, this.castChars, false, true);
    const dog = buildPitbull((c, o) => this.mat(c, o));
    dog.root.position.set(-10.5, 0, 4);
    dog.root.rotation.y = 0.35;
    rig.body.add(dog.root);
    this.remyDog = { dog, dealer: this.dealerRigs.length };
    return rig;
  }

  // ---------------------------------------------------------------- rigs
  private avatarRig(look: Look, cast: boolean, suppressCosmeticBackItem = false, crowd = false): Rig {
    // Crowd rigs (pedestrians, cops, dealers) skip stitch-level clothing detail to keep draw calls flat.
    const a = buildAvatar(look, cast, !suppressCosmeticBackItem, crowd ? "crowd" : "full");
    a.root.userData.isAvatar = true;
    a.torso.userData.articulated = true;
    a.root.userData.ownedArt = batchAvatarParts(a.root);
    // The creator uses buildAvatar at preview scale; only in-world rigs receive
    // this shared scale so player, pedestrians, cops, and remote avatars agree.
    a.body.scale.setScalar(WORLD_AVATAR_SCALE);
    const blood = new THREE.Mesh(this.geo.blood, this.mat("#5f0f0f", { roughness: 0.15, metalness: 0.1 }));
    blood.rotation.x = -Math.PI / 2;
    blood.position.y = 0.4;
    blood.visible = false;
    a.root.add(blood);
    const blob = new THREE.Mesh(this.geo.blood, this.charBlobMat());
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.3;
    blob.scale.setScalar(0.82);
    a.root.add(blob);
    return { root: a.root, body: a.body, torso: a.torso, head: a.head, legL: a.legL, legR: a.legR, armL: a.armL, armR: a.armR, backItem: a.backItem, blood, phase: Math.random() * 6, lx: 0, lz: 0, yaw: 0 };
  }

  private blobMat: THREE.MeshBasicMaterial | null = null;
  private charBlobMat() {
    if (!this.blobMat) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d")!;
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grd.addColorStop(0, "rgba(4,8,16,0.44)");
      grd.addColorStop(0.55, "rgba(4,8,16,0.22)");
      grd.addColorStop(1, "rgba(4,8,16,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      this.surfaceTextures.push(tex);
      this.blobMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    }
    return this.blobMat;
  }

  private playerLookKey = "";
  private carryArt!: CarryArt;

  private rebuildPlayer() {
    const e = this.engine;
    const old = this.player;
    const rig = this.avatarRig(e.look, true);
    rig.ring = new THREE.Mesh(this.geo.ring, new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85, depthWrite: false }));
    rig.ring.rotation.x = -Math.PI / 2;
    rig.ring.position.y = 0.6;
    rig.root.add(rig.ring);
    if (old) {
      rig.lx = old.lx;
      rig.lz = old.lz;
      rig.yaw = old.yaw;
      if (this.carryArt) {
        old.body.remove(this.carryArt.backpack, this.carryArt.duffel);
        old.root.remove(this.carryArt.cart);
        disposeCarryArt(this.carryArt);
      }
      this.scene.remove(old.root);
      this.releaseRigArt(old);
    }
    this.carryArt = buildCarryArt();
    // The shared avatar owns the selected, correctly fitted back accessory.
    // Capacity upgrades must not replace it with a different collection bag.
    rig.root.add(this.carryArt.cart);
    // A cart is wider than a person's torso. Keep the basket readable from the
    // trailing camera instead of hiding the entire frame behind the avatar.
    this.carryArt.cart.scale.setScalar(0.8);
    this.scene.add(rig.root);
    this.player = rig;
    this.playerLookKey = lookKey(e.look);
  }

  private makeRig(shirt: string, skin: string, pants: string, kind: "ped" | "cop" | "player" | "dealer" | "other"): Rig {
    const variant = Math.floor(Math.random() * 6);
    const cop = kind === "cop", dealer = kind === "dealer";
    const look: Look = {
      ...defaultLook(), skin, pantsColor: pants, topColor: shirt,
      build: cop ? "average" : variant % 3 === 0 ? "chunky" : variant % 3 === 1 ? "skinny" : "average",
      top: cop ? "jacket" : dealer ? "jacket" : (["tshirt", "hoodie", "flannel", "tank", "jacket"] as const)[variant % 5],
      hair: (["buzz", "messy", "bald", "long", "mohawk", "mullet"] as const)[variant],
      hairColor: ["#28242a", "#553b30", "#b88b44"][variant % 3],
      hat: cop || dealer ? "cap" : variant === 0 ? "beanie" : "none",
      hatColor: cop ? "#182e4b" : dealer ? "#492d6b" : shirt,
      glasses: dealer ? "shades" : "none", chain: dealer,
      back: !cop && !dealer && variant === 2 ? "backpack" : "none",
      facial: cop ? "none" : variant % 2 ? "none" : "stubble",
      shoesColor: cop ? "#182332" : variant % 2 ? "#edf5ee" : "#343e52",
    };
    const rig = this.avatarRig(look, this.castChars || kind === "player", false, kind !== "player");
    if (cop) {
      const badge = new THREE.Mesh(this.geo.diamond, this.mat("#ffd46a", { metalness: .45, roughness: .35 }));
      badge.scale.setScalar(.18); badge.position.set(3, 25, 3.35); rig.body.add(badge);
    }
    return rig;
  }

  private syncRigWeapon(rig: Rig, id: WeaponId | null | undefined) {
    const next: WeaponId = id ?? "fists";
    if (rig.weaponId === next) return;
    if (rig.weaponMesh) {
      rig.armR.remove(rig.weaponMesh);
      disposeWeaponMesh(rig.weaponMesh);
      rig.weaponMesh = null;
    }
    rig.weaponId = next;
    const mesh = buildWeaponMesh(next);
    if (mesh) {
      rig.armR.add(mesh);
      rig.weaponMesh = mesh;
    }
  }

  private releaseRigArt(rig: Rig) {
    if (rig.weaponMesh) {
      rig.armR.remove(rig.weaponMesh);
      disposeWeaponMesh(rig.weaponMesh);
      rig.weaponMesh = null;
    }
    for (const geo of (rig.root.userData.ownedArt ?? []) as THREE.BufferGeometry[]) geo.dispose();
  }

  private poseRig(r: Rig, x: number, z: number, dir: number, dt: number, dead: boolean, swing = 0, groundY = SIDEWALK) {
    const dx = x - r.lx;
    const dz = z - r.lz;
    const sp = Math.hypot(dx, dz) / Math.max(dt, 1e-3);
    r.lx = x;
    r.lz = z;
    r.root.position.set(x, groundY, z);
    const target = Math.PI / 2 - dir;
    let diff = target - r.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    r.yaw += diff * Math.min(1, dt * 12);
    r.body.rotation.y = r.yaw;
    if (dead) {
      r.body.rotation.x = -Math.PI / 2;
      r.body.position.y = 4;
      r.blood.visible = true;
      r.blood.scale.setScalar(Math.min(1, r.blood.scale.x + dt * 0.3));
      r.legL.rotation.x = r.legR.rotation.x = 0;
      r.armL.rotation.x = -2.6;
      r.armR.rotation.x = -0.4;
      return;
    }
    r.body.rotation.x = 0;
    r.blood.visible = false;
    r.blood.scale.setScalar(0.1);
    const amp = sp > 4 && sp < 2000 ? Math.min(0.95, sp / 95) : 0;
    if (amp > 0) r.phase += dt * Math.min(sp, 400) * 0.13;
    const s = Math.sin(r.phase) * amp;
    r.legL.rotation.x = s;
    r.legR.rotation.x = -s;
    r.armL.rotation.x = -s * 0.8;
    r.armR.rotation.x = swing > 0 ? -1.7 * swing : s * 0.8;
    r.body.position.y = Math.abs(Math.cos(r.phase)) * 1.6 * amp;
  }

  // ---------------------------------------------------------------- per-frame
  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    const dpr = this.renderer.getPixelRatio();
    this.gradePass?.uniforms.uTexel.value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.setViewport(h * dpr, this.camera.fov);
  }

  render(dt: number) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const e = this.engine;
    this.frameDt = dt;
    ENV_UNIFORMS.uEnvTime.value = (ENV_UNIFORMS.uEnvTime.value + dt) % 10000;
    this.updateDayNight();

    // npcs
    const seen = new Set<number>();
    for (const n of e.npcs) {
      seen.add(n.id);
      let r = this.npcRigs.get(n.id);
      if (!r) {
        r = this.makeRig(n.color, n.skin, n.kind === "cop" ? "#0f172a" : PANTS[n.id % PANTS.length], n.kind === "cop" ? "cop" : "ped");
        r.lx = n.x;
        r.lz = n.y;
        r.yaw = Math.PI / 2 - n.dir;
        this.scene.add(r.root);
        this.npcRigs.set(n.id, r);
      }
      const npcGround = this.groundAt(n.x, n.y);
      this.poseRig(r, n.x, n.y, n.dir, dt, n.mode === "dead", 0, npcGround);
      resetCombatOffsets(r);
      if (r.lastHp !== undefined && n.hp < r.lastHp) {
        r.hitTimer = 0.28;
        r.hitSign = (this.comboIndex % 2 === 0 ? 1 : -1) * (n.id % 2 === 0 ? 1 : -1);
        const stunned = (n.stunUntil ?? 0) > e.time;
        this.particles.sparks(n.x, npcGround + 13, n.y, stunned ? 14 : 9, stunned ? [0.3, 0.85, 1] : [1, 0.86, 0.48]);
        this.spawnImpactRing(n.x, npcGround + 13, n.y, stunned ? "#38bdf8" : "#fde68a", 8);
      }
      r.lastHp = n.hp;
      if (r.lastAtkCd !== undefined && n.atkCd > r.lastAtkCd + 0.35 && n.mode === "chase") {
        r.atkTimer = 0.32;
        if (n.kind === "cop") {
          const mx = n.x + Math.cos(n.dir) * 9;
          const mz = n.y + Math.sin(n.dir) * 9;
          this.spawnMuzzleFlash(mx, npcGround + 14.5, mz, "#fde047", 2.4);
        }
      }
      r.lastAtkCd = n.atkCd;
      if (n.mode !== "dead") {
        if ((r.hitTimer ?? 0) > 0) {
          r.hitTimer = Math.max(0, (r.hitTimer ?? 0) - dt);
          applyHitFlinch(r, r.hitTimer, r.hitSign ?? 1);
        }
        if ((r.atkTimer ?? 0) > 0) {
          r.atkTimer = Math.max(0, (r.atkTimer ?? 0) - dt);
          applyNpcAttackPose(r, r.atkTimer, n.kind === "cop");
        }
        if ((n.stunUntil ?? 0) > e.time) {
          r.body.rotation.z += Math.sin(this.time * 48 + n.id) * 0.08;
          if (Math.random() < dt * 16) this.particles.sparks(n.x, npcGround + 14, n.y, 4, [0.28, 0.85, 1]);
        }
      }
    }
    for (const [id, r] of this.npcRigs)
      if (!seen.has(id)) {
        this.scene.remove(r.root);
        this.releaseRigArt(r);
        this.npcRigs.delete(id);
      }

    // cars
    const seenC = new Set<number>();
    const blinkOn = Math.floor(this.time * 3) % 2 === 0;
    for (const c of e.cars) {
      seenC.add(c.id);
      let r = this.carRigs.get(c.id);
      if (!r || r.model !== c.model) {
        if (r) this.scene.remove(r.root);
        r = this.cars.create(c.model, c.color, this.quality !== "low", c.custom);
        r.lx = c.x;
        r.lz = c.y;
        this.scene.add(r.root);
        this.carRigs.set(c.id, r);
      } else {
        this.cars.applyCustomization(r, c.color, c.custom, this.quality !== "low");
      }
      this.cars.pose(r, c.x, c.y, c.angle, c.steer, dt);
      r.root.visible = !(this.cameraView === "first" && c === e.car);
      const wreck = c.mode === "wreck";
      this.cars.setState(r, c.braking && !wreck, c.alarmUntil > e.time && blinkOn, wreck, c.hp < c.maxHp * 0.45);
      if (wreck) r.root.position.y = -1.2;
      // damage smoke / fire / exhaust / twin-turbo flames
      const near = Math.abs(c.x - e.x) < 700 && Math.abs(c.y - e.y) < 700;
      if (near) {
        const M = CAR_MODELS[c.model];
        const fx = c.x + Math.cos(c.angle) * M.len * 0.6;
        const fz = c.y + Math.sin(c.angle) * M.len * 0.6;
        if (c.fireAt > 0 || (wreck && e.time - c.wreckedAt < 20)) {
          if (Math.random() < dt * 40) this.particles.fire(fx, 14, fz, 12);
        } else if (c.hp < c.maxHp * 0.45 && Math.random() < dt * (c.hp < c.maxHp * 0.25 ? 18 : 7)) {
          this.particles.smokePuff(fx, 16, fz, c.hp < c.maxHp * 0.25 ? 0.12 : 0.55, 10, 1.6);
        }
        if (c === e.car && c.model !== "bicycle" && Math.abs(c.speed) > 30) {
          const rx = c.x - Math.cos(c.angle) * M.len;
          const rz = c.y - Math.sin(c.angle) * M.len;
          if (Math.random() < dt * 14) this.particles.exhaust(rx, rz);
          if ((c.custom?.engineStage ?? 0) >= 2 && Math.abs(c.speed) > 140 && Math.random() < dt * 18) {
            this.particles.fire(rx, 5, rz, 4.5);
          }
        }
      }
    }
    for (const [id, r] of this.carRigs)
      if (!seenC.has(id)) {
        this.scene.remove(r.root);
        this.carRigs.delete(id);
      }
    const flash = Math.floor(this.time * 7) % 2 === 0;
    this.sirenRed.emissiveIntensity = flash ? 5 : 0.3;
    this.sirenBlue.emissiveIntensity = flash ? 0.3 : 5;

    // player
    if (lookKey(e.look) !== this.playerLookKey) this.rebuildPlayer();
    const p = this.player;
    p.root.visible = this.cameraView !== "first" && !e.hiding && (!e.car || e.car.model === "bicycle");
    const carryRatio = e.capacity > 0 ? e.carried / e.capacity : 0;
    setWornCarryLoad(this.carryArt, p.backItem, carryRatio);
    const cartVisible = !!e.state.cartEquipped && !e.car && !e.hiding && !e.heist;
    this.carryArt.cart.visible = cartVisible;
    if (cartVisible) {
      const travelled = Math.hypot(e.x - p.lx, e.y - p.lz);
      for (const wheel of this.carryArt.wheels) wheel.rotation.x += travelled / 2.25;
    }
    this.syncRigWeapon(p, e.state.equippedWeapon);
    const equippedId = e.state.equippedWeapon ?? "fists";
    const equippedDef = WEAPONS[equippedId] ?? WEAPONS.fists;
    // Detect new player strikes (presentation-only, driven off engine.lastStrike.serial).
    if (e.lastStrike && e.lastStrike.serial !== this.lastStrikeSerial) {
      this.lastStrikeSerial = e.lastStrike.serial;
      const w = e.lastStrike.weapon;
      const comboCount = w === "bat" ? 2 : w === "fists" || w === "knife" ? 3 : 1;
      const withinChain = this.time - this.lastAttackAt < 1.15 && this.playerAttack?.weapon === w;
      this.comboIndex = comboCount > 1 ? (withinChain ? (this.comboIndex + 1) % comboCount : 0) : 0;
      this.lastAttackAt = this.time;
      this.playerAttack = {
        serial: e.lastStrike.serial,
        weapon: w,
        elapsed: 0,
        duration: attackDuration(w, this.comboIndex),
        combo: this.comboIndex,
        angle: e.lastStrike.angle,
        fxSpawned: false,
      };
      // Subtle tactile camera recoil kick (works in both 3rd and 1st person).
      this.camKick = Math.max(
        this.camKick,
        w === "shotgun" ? 2.8 : w === "bat" ? 1.7 : w === "pistol" ? 1.15 : w === "smg" ? 0.75 : w === "taser" ? 0.7 : this.comboIndex === 2 ? 1.35 : 0.65,
      );
      if (WEAPONS[w]?.kind === "ranged") {
        const gY = this.groundAt(e.x, e.y);
        const reach = w === "shotgun" ? 12.5 : w === "smg" ? 11 : 10;
        const fx = e.x + Math.cos(e.lastStrike.angle) * reach;
        const fz = e.y + Math.sin(e.lastStrike.angle) * reach;
        const flashColor = w === "taser" ? "#38bdf8" : w === "shotgun" ? "#fb923c" : "#fde047";
        this.spawnMuzzleFlash(fx, gY + (e.car ? 16 : 14.4), fz, flashColor, w === "shotgun" ? 4.4 : w === "taser" ? 3.2 : 2.7);
        if (w !== "taser") this.particles.smokePuff(fx, gY + 14.5, fz, 0.25, w === "shotgun" ? 9 : 5, 0.45);
        else this.particles.sparks(fx, gY + 14.4, fz, 10, [0.3, 0.88, 1]);
        this.playerAttack.fxSpawned = true;
      }
    }
    this.camKick = Math.max(0, this.camKick - dt * 11);
    if (this.playerAttack) {
      this.playerAttack.elapsed += dt;
      // Spawn melee slash arc right as the strike crosses the apex (past the brief wind-up).
      if (!this.playerAttack.fxSpawned && this.playerAttack.elapsed >= this.playerAttack.duration * 0.22) {
        this.playerAttack.fxSpawned = true;
        const spec = meleeSlashSpec(this.playerAttack.weapon, this.playerAttack.combo);
        if (spec && !e.car) this.spawnSlashArc(e.x, this.groundAt(e.x, e.y), e.y, Math.PI / 2 - e.angle, spec);
      }
      if (this.playerAttack.elapsed >= this.playerAttack.duration) {
        this.playerAttack = null;
      }
    }

    // Detect new trash-can / dumpster dig actions (presentation-only).
    if (e.lastDig && e.lastDig.serial !== this.lastDigSerial) {
      this.lastDigSerial = e.lastDig.serial;
      const d = e.lastDig;
      this.digAnim = {
        serial: d.serial,
        binId: d.binId,
        kind: d.kind,
        binX: d.x,
        binY: d.y,
        startX: e.x,
        startY: e.y,
        elapsed: 0,
        duration: d.kind === "dumpster" ? DIG_DUMPSTER_DURATION : DIG_CAN_DURATION,
        detached: false,
        nextBurstAt: 0.16,
      };
      const by = this.groundAt(d.x, d.y);
      this.particles.dust(d.x, by + (d.kind === "dumpster" ? 16 : 8), d.y, d.kind === "dumpster" ? 10 : 6);
      this.spawnTrashDebris(d.x, by + (d.kind === "dumpster" ? 16.5 : 8), d.y, d.kind === "dumpster" ? 6 : 4, false);
    }
    if (this.digAnim) {
      this.digAnim.elapsed += dt;
      if (!this.digAnim.detached && (e.car || e.hiding || this.playerAttack || Math.hypot(e.x - this.digAnim.startX, e.y - this.digAnim.startY) > 6)) {
        this.digAnim.detached = true;
      }
      if (this.digAnim.elapsed >= this.digAnim.nextBurstAt && this.digAnim.elapsed < this.digAnim.duration * 0.82) {
        const d = this.digAnim;
        d.nextBurstAt += d.kind === "dumpster" ? 0.24 : 0.22;
        const by = this.groundAt(d.binX, d.binY);
        const h = d.kind === "dumpster" ? 16.5 : 8;
        this.particles.dust(d.binX, by + h, d.binY, d.kind === "dumpster" ? 5 : 3);
        this.spawnTrashDebris(d.binX, by + h, d.binY, d.kind === "dumpster" ? 3 : 2, false);
      }
      if (this.digAnim.elapsed >= this.digAnim.duration) {
        this.digAnim = null;
      }
    }

    // Detect new interaction animations (presentation-only, driven off engine.lastAction.serial).
    if (e.lastAction && e.lastAction.serial !== this.lastActionSerial) {
      this.lastActionSerial = e.lastAction.serial;
      const kind: ActionKind = e.lastAction.kind;
      this.actionAnim = { kind, elapsed: 0, duration: ACTION_ANIM_DURATION[kind] ?? 1 };
      this.actionStartX = e.x;
      this.actionStartY = e.y;
      const gy = this.groundAt(e.x, e.y);
      if (kind === "useMeth") this.particles.sparks(e.x, gy + 14, e.y, 8, [0.55, 0.8, 1]);
      else if (kind === "eat" || kind === "heal") this.particles.dust(e.x, gy + 13, e.y, 3);
      else if (kind === "wrap") {
        this.spawnImpactRing(e.x, gy + 13, e.y, "#67e8f9", 10);
        this.camKick = Math.max(this.camKick, 1.2);
      } else if (kind === "bribe") this.particles.dust(e.x, gy + 13, e.y, 4);
      else if (kind === "chop" || kind === "hotwireDone") this.particles.sparks(e.x, gy + 13, e.y, 6);
    }
    if (this.actionAnim) {
      this.actionAnim.elapsed += dt;
      const a = this.actionAnim;
      if (!actionSurvivesMove(a.kind) && (e.car || e.hiding || this.playerAttack ||
        (this.digAnim && !this.digAnim.detached) ||
        Math.hypot(e.x - this.actionStartX, e.y - this.actionStartY) > 8)) {
        this.actionAnim = null;
      } else if (a.elapsed >= a.duration) {
        this.actionAnim = null;
      }
    }

    // Detect hiding state enter / idle / exit transitions (dumpster, trash can, bush).
    const sameSpot = (a: HidingSpot | null, b: HidingSpot | null) =>
      a === b || (!!a && !!b && a.kind === b.kind && Math.abs(a.x - b.x) < 0.1 && Math.abs(a.y - b.y) < 0.1);
    if (!sameSpot(e.hiding, this.prevHiding)) {
      if (e.hiding) {
        const spot = e.hiding;
        const bin = spot.kind === "bush" ? null : e.world.trash.find((b) => Math.abs(b.x - spot.x) < 1 && Math.abs(b.y - spot.y) < 1) ?? null;
        const dx = spot.x - e.x, dz = spot.y - e.y;
        const yaw = Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, dz) : Math.PI / 2 - e.angle;
        this.hideAnim = {
          phase: "enter",
          spot,
          binId: bin ? bin.id : null,
          fromX: e.x,
          fromY: e.y,
          elapsed: 0,
          duration: HIDE_ENTER_DURATION,
          nextRustleAt: 1.6,
          yaw,
        };
        const sy = this.groundAt(spot.x, spot.y);
        const top = spot.kind === "dumpster" ? 16 : spot.kind === "can" ? 8.5 : 14;
        this.particles.dust(spot.x, sy + top, spot.y, spot.kind === "bush" ? 8 : 10);
        this.spawnTrashDebris(spot.x, sy + top, spot.y, spot.kind === "bush" ? 6 : 4, spot.kind === "bush");
      } else if (this.prevHiding) {
        const prev = this.prevHiding;
        const binId = this.hideAnim?.binId ?? (prev.kind === "bush" ? null : e.world.trash.find((b) => Math.abs(b.x - prev.x) < 1 && Math.abs(b.y - prev.y) < 1)?.id ?? null);
        this.hideAnim = {
          phase: "exit",
          spot: prev,
          binId,
          fromX: prev.x,
          fromY: prev.y,
          elapsed: 0,
          duration: HIDE_EXIT_DURATION,
          nextRustleAt: 99,
          yaw: this.hideAnim?.yaw ?? Math.PI / 2 - e.angle,
        };
        const sy = this.groundAt(prev.x, prev.y);
        const top = prev.kind === "dumpster" ? 16 : prev.kind === "can" ? 8.5 : 14;
        this.particles.dust(prev.x, sy + top, prev.y, 9);
        this.spawnTrashDebris(prev.x, sy + top, prev.y, prev.kind === "bush" ? 5 : 3, prev.kind === "bush");
      }
      this.prevHiding = e.hiding ? { ...e.hiding } : null;
    }
    if (this.hideAnim) {
      this.hideAnim.elapsed += dt;
      if (this.hideAnim.phase === "enter" && this.hideAnim.elapsed >= this.hideAnim.duration) {
        const spot = this.hideAnim.spot;
        const sy = this.groundAt(spot.x, spot.y);
        this.particles.dust(spot.x, sy + (spot.kind === "dumpster" ? 15 : spot.kind === "can" ? 8 : 12), spot.y, 6);
        this.hideAnim.phase = "idle";
        this.hideAnim.elapsed = 0;
        this.hideAnim.duration = 999;
      } else if (this.hideAnim.phase === "idle" && this.hideAnim.elapsed >= this.hideAnim.nextRustleAt) {
        this.hideAnim.nextRustleAt = this.hideAnim.elapsed + (this.hideAnim.spot.kind === "bush" ? 2.4 : 2.7);
        const spot = this.hideAnim.spot;
        const sy = this.groundAt(spot.x, spot.y);
        const h = spot.kind === "dumpster" ? 16 : spot.kind === "can" ? 9 : 14;
        if (spot.kind === "bush") this.spawnTrashDebris(spot.x, sy + h, spot.y, 3, true);
        else this.particles.dust(spot.x, sy + h, spot.y, 3);
      } else if (this.hideAnim.phase === "exit" && (this.hideAnim.elapsed >= this.hideAnim.duration || e.car)) {
        this.hideAnim = null;
      }
    }

    const jit = e.state.tweak > 60 && !e.car ? (Math.random() - 0.5) * 1.2 : 0;
    const playerGround = this.groundAt(e.x, e.y);
    p.body.scale.setScalar(WORLD_AVATAR_SCALE);
    this.poseRig(p, e.x + jit, e.y + jit, e.angle, dt, false, 0, playerGround);
    resetCombatOffsets(p);
    // Position in the same rotated local-forward direction as the avatar.
    this.carryArt.cart.position.set(Math.sin(p.yaw) * 24, 0, Math.cos(p.yaw) * 24);
    this.carryArt.cart.rotation.y = p.yaw;
    let activeBinMotion: BinMotion | null = null;
    let targetFpDip = 0;
    let hideAllowsVisible = !e.hiding;
    if (this.hideAnim && !e.car) {
      const res = applyHideAnimation(p, p.root, this.hideAnim, playerGround, e.x, e.y, this.time);
      hideAllowsVisible = res.playerVisible;
      targetFpDip = res.firstPersonDip;
      activeBinMotion = res.binMotion;
    } else if (this.digAnim && !e.car) {
      const res = applyDigAnimation(p, p.root, this.digAnim, playerGround, e.x, e.y);
      targetFpDip = res.firstPersonDip;
      activeBinMotion = res.binMotion;
      if (this.digAnim.detached) {
        // Player ran off mid-dig: restore normal stance/combat while bin finishes settling.
        const stanceWeight = Math.max(0, 1 - Math.max(0, this.time - this.lastAttackAt - 0.35) / 1.15);
        if (equippedDef.kind === "ranged" || !this.playerAttack) applyWeaponStance(p, equippedId, stanceWeight, this.time);
        if (this.playerAttack) applyAttackAnimation(p, this.playerAttack, p.yaw);
      }
    } else if (this.actionAnim && !e.car) {
      applyActionPose(p, this.actionAnim.kind, this.actionAnim.elapsed / Math.max(0.01, this.actionAnim.duration), this.time);
    } else if (e.hotwire && !e.car && !e.hiding) {
      applyOngoingActionPose(p, "hotwire", this.time);
    } else if (e.breaking && !e.car && !e.hiding) {
      applyOngoingActionPose(p, "breaking", this.time);
    } else {
      const stanceWeight = Math.max(0, 1 - Math.max(0, this.time - this.lastAttackAt - 0.35) / 1.15);
      if (cartVisible && !this.playerAttack) {
        p.armL.rotation.x = p.armR.rotation.x = -0.72;
        p.armL.rotation.z = 0.08;
        p.armR.rotation.z = -0.08;
      } else if (!e.car) {
        if (equippedDef.kind === "ranged" || !this.playerAttack) {
          applyWeaponStance(p, equippedId, stanceWeight, this.time);
        }
        if (this.playerAttack) {
          applyAttackAnimation(p, this.playerAttack, p.yaw);
        }
      }
    }
    // Low-energy body language: slump, shivers and sweat when the bar runs dry.
    if (!e.car && !e.hiding && !this.hideAnim && !this.digAnim && !this.actionAnim && !this.playerAttack && e.state.tweak < 25) {
      applyLowEnergyPose(p, e.state.tweak, this.time, Math.hypot(e.input.x, e.input.y) > 0.2 || e.keys.size > 0);
      if (e.state.tweak < 15 && Math.random() < dt * 2.2) {
        this.particles.dust(e.x, playerGround + 15.5, e.y, 1);
      }
    }
    this.applyBinMotion(activeBinMotion);
    this.fpActionDip += (targetFpDip - this.fpActionDip) * Math.min(1, dt * 14);
    p.root.visible = this.cameraView !== "first" && hideAllowsVisible && (!e.car || e.car.model === "bicycle");
    if (e.car?.model === "bicycle") {
      // The rider stays visible above the saddle instead of disappearing like a car driver.
      p.root.position.y += BICYCLE_RIDER_LIFT;
      p.armL.rotation.x = -0.8;
      p.armR.rotation.x = -0.8;
      p.legL.rotation.x = 0.45 + Math.sin(this.time * Math.abs(e.car.speed) * 0.05) * 0.35;
      p.legR.rotation.x = 0.45 - Math.sin(this.time * Math.abs(e.car.speed) * 0.05) * 0.35;
    }
    if (p.ring) {
      const rm = p.ring.material as THREE.MeshBasicMaterial;
      rm.color.set(e.state.tweak > 60 ? "#38bdf8" : e.state.tweak < 15 ? "#ef4444" : "#fde047");
    }

    // remote players
    const seenO = new Set<number>();
    for (const o of e.others.values()) {
      seenO.add(o.id);
      let r = this.otherRigs.get(o.id);
      const carColor = o.vehicleColor ?? o.look.topColor;
      const key = lookKey(o.look) + (o.friend ? "f" : o.stars > 0 ? "b" : "") + (o.vehicleModel ?? "sedan") + vehicleCustomKey(carColor, o.vehicleCustom);
      if (r && r.key !== key) {
        this.scene.remove(r.rig.root, r.car.root);
        this.releaseRigArt(r.rig);
        r = undefined;
      }
      if (!r) {
        const rig = this.avatarRig(o.look, this.castChars);
        rig.ring = new THREE.Mesh(
          this.geo.ring,
          new THREE.MeshBasicMaterial({
            color: o.friend ? 0x22c55e : o.stars > 0 ? 0xef4444 : 0xf472b6,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
          }),
        );
        rig.ring.rotation.x = -Math.PI / 2;
        rig.ring.position.y = 0.6;
        rig.root.add(rig.ring);
        rig.lx = o.x;
        rig.lz = o.y;
        const car = this.cars.create(o.vehicleModel ?? "sedan", carColor, false, o.vehicleCustom);
        this.scene.add(rig.root, car.root);
        r = { rig, car, key };
        this.otherRigs.set(o.id, r);
      }
      this.syncRigWeapon(r.rig, o.weapon);
      r.rig.root.visible = (!o.inCar || o.vehicleModel === "bicycle");
      r.car.root.visible = o.inCar;
      if (o.inCar) this.cars.pose(r.car, o.x, o.y, o.angle, 0, dt);
      else {
        this.poseRig(r.rig, o.x, o.y, o.angle, dt, false, 0, this.groundAt(o.x, o.y));
        resetCombatOffsets(r.rig);
        if (o.weapon && o.weapon !== "fists") {
          applyWeaponStance(r.rig, o.weapon, 0.25, this.time);
        }
      }
      if (o.inCar && o.vehicleModel === "bicycle") {
        this.poseRig(r.rig, o.x, o.y, o.angle, dt, false, 0, this.groundAt(o.x, o.y) + 8);
        r.rig.armL.rotation.x = r.rig.armR.rotation.x = -0.8;
      }
    }
    for (const [id, r] of this.otherRigs)
      if (!seenO.has(id)) {
        this.scene.remove(r.rig.root, r.car.root);
        this.releaseRigArt(r.rig);
        this.otherRigs.delete(id);
      }

    // rookie bots: deterministic locals holding down the block
    const seenB = new Set<number>();
    for (const b of e.bots) {
      seenB.add(b.id);
      let r = this.botRigs.get(b.id);
      if (!r) {
        const rig = this.avatarRig(b.look, this.castChars, false, true);
        rig.ring = new THREE.Mesh(
          this.geo.ring,
          new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.9, depthWrite: false }),
        );
        rig.ring.rotation.x = -Math.PI / 2;
        rig.ring.position.y = 0.6;
        rig.root.add(rig.ring);
        rig.lx = b.x;
        rig.lz = b.y;
        this.scene.add(rig.root);
        this.botRigs.set(b.id, rig);
        r = rig;
      }
      const down = b.mode === "down";
      this.poseRig(r, b.x, b.y, b.dir, dt, down, 0, this.groundAt(b.x, b.y));
      resetCombatOffsets(r);
      if (!down) applyBotPose(r, b, this.time);
      r.lx = b.x;
      r.lz = b.y;
      this.label(b.x, 52, b.y, `${b.name} \u{1F916}`, "l-bot");
    }
    for (const [id, r] of this.botRigs)
      if (!seenB.has(id)) {
        this.scene.remove(r.root);
        this.releaseRigArt(r);
        this.botRigs.delete(id);
      }

    // dealers face player when close
    e.world.dealers.forEach((d, i) => {
      const r = this.dealerRigs[i];
      const near = Math.hypot(e.x - d.x, e.y - d.y) < 160;
      const dir = near ? Math.atan2(e.y - d.y, e.x - d.x) : Math.PI / 2 + Math.sin(this.time * 0.5 + i) * 0.6;
      this.poseRig(r, d.x, d.y, dir, dt, false, 0);
      r.armR.rotation.x = -0.4 + Math.sin(this.time * 2 + i) * 0.15;
      if (this.remyDog?.dealer === i) animatePitbull(this.remyDog.dog, this.time, near);
    });
    for (const g of this.glowMats) g.opacity = 0.12 + Math.sin(this.time * 3) * 0.05;

    this.updateWorldFx(dt);
    this.syncMess();
    this.syncCurbs();
    this.syncTrash(dt);
    this.syncOwned();
    this.syncTarget();
    this.updateCamera(dt);
    this.cutaway.camera.value.copy(this.camera.position);
    this.cutaway.target.value.set(e.x, e.car ? 20 : 13, e.y);
    // First-person walls must stay opaque; no third-person visibility opening.
    if (this.cameraView === "first") this.cutaway.target.value.copy(this.camera.position);
    this.updateLabels();
    this.updateEffects();

    if (this.composer) {
      if (this.gradePass) this.gradePass.uniforms.uTime.value = this.time;
      try {
        this.composer.render(dt);
      } catch (error) {
        // Ambient occlusion is the only optional stage; drop it rather than the frame.
        if (!this.gtao) throw error;
        console.warn("Ambient occlusion disabled after a render failure.", error);
        this.composer.removePass(this.gtao);
        this.gtao.dispose();
        this.gtao = null;
        this.composer.render(dt);
      }
    } else this.renderer.render(this.scene, this.camera);
  }

  /** Tapered crescent ribbon for melee weapon swipes (fists, aluminum bat, switchblade). */
  private spawnSlashArc(x: number, groundY: number, z: number, rigYaw: number, spec: SlashArcSpec) {
    const segs = 16;
    const makeCrescent = (rOut: number, thick: number, arc: number) => {
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = (t - 0.5) * arc;
        const width = thick * Math.sin(t * Math.PI) ** 0.72;
        const rIn = Math.max(1, rOut - width);
        const s = Math.sin(a), c = Math.cos(a);
        pos.push(s * rIn, 0, c * rIn, s * rOut, 0, c * rOut);
      }
      for (let i = 0; i < segs; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      return g;
    };
    const group = new THREE.Group();
    group.position.set(x + Math.sin(rigYaw) * spec.forward, groundY + spec.height, z + Math.cos(rigYaw) * spec.forward);
    group.rotation.order = "YXZ";
    group.rotation.set(spec.tiltX, rigYaw, spec.tiltZ);
    const sweepNode = new THREE.Group();
    sweepNode.rotation.y = spec.startYaw;
    group.add(sweepNode);

    const outerGeo = makeCrescent(spec.radius, spec.thickness, spec.arcLength);
    const coreGeo = makeCrescent(spec.radius + 0.35, spec.thickness * 0.34, spec.arcLength * 0.85);
    const outerMat = new THREE.MeshBasicMaterial({
      color: spec.color, transparent: true, opacity: 0.7, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: spec.coreColor, transparent: true, opacity: 0.95, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    sweepNode.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(coreGeo, coreMat));
    this.scene.add(group);
    this.slashes.push({
      group, sweepNode, geos: [outerGeo, coreGeo], mats: [outerMat, coreMat],
      life: 0, max: spec.duration, startYaw: spec.startYaw, sweepYaw: spec.sweepYaw,
    });
  }

  private spawnMuzzleFlash(x: number, y: number, z: number, color: string, size: number) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.96,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.flashGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    mesh.scale.setScalar(size);
    this.scene.add(mesh);
    this.flashes.push({ mesh, mat, life: 0, max: 0.08, baseScale: size });
  }

  /** Lazily build reusable animated lid overlays for whichever dumpster or trash can is active. */
  private ensureBinOverlay() {
    if (this.binOverlay) return this.binOverlay;
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const darkRubber = new THREE.MeshStandardMaterial({ color: "#1c2220", roughness: 0.78, metalness: 0.14 });
    const innerVoid = new THREE.MeshBasicMaterial({ color: "#0b0e0d" });
    const steelLid = new THREE.MeshStandardMaterial({ color: "#9fb0a8", roughness: 0.34, metalness: 0.68 });
    const handleMat = new THREE.MeshStandardMaterial({ color: "#4e5b55", roughness: 0.48, metalness: 0.62 });
    mats.push(darkRubber, innerVoid, steelLid, handleMat);

    // Dumpster dark interior cap + back-hinged flip lid (matches binGeometry("dumpster"): 28 x 16 x 17).
    const dumpRoot = new THREE.Group();
    const voidGeo = new THREE.BoxGeometry(26.2, 0.85, 15.2);
    geos.push(voidGeo);
    const voidMesh = new THREE.Mesh(voidGeo, innerVoid);
    voidMesh.position.set(0, 17.55, 0);
    dumpRoot.add(voidMesh);

    const dumpHinge = new THREE.Group();
    dumpHinge.position.set(0, 17.9, -8.4);
    const flapGeo = new THREE.BoxGeometry(28.6, 1.15, 17.2);
    const ridgeGeo = new THREE.BoxGeometry(0.6, 0.35, 16.4);
    const pullGeo = new THREE.BoxGeometry(3.6, 0.7, 1.0);
    geos.push(flapGeo, ridgeGeo, pullGeo);
    const flap = new THREE.Mesh(flapGeo, darkRubber);
    flap.position.set(0, 0.55, 8.4);
    const ridge = new THREE.Mesh(ridgeGeo, handleMat);
    ridge.position.set(0, 1.2, 8.4);
    dumpHinge.add(flap, ridge);
    for (const sx of [-7, 7]) {
      const pull = new THREE.Mesh(pullGeo, handleMat);
      pull.position.set(sx, 1.35, 14.2);
      dumpHinge.add(pull);
    }
    dumpRoot.add(dumpHinge);
    dumpRoot.visible = false;

    // Popped steel trash-can lid with top bar handle (scaled to SMALL_CAN_SCALE).
    const canLid = new THREE.Group();
    const rimGeo = new THREE.CylinderGeometry(3.65, 3.85, 0.75, 20);
    const domeGeo = new THREE.SphereGeometry(3.6, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
    const barGeo = new THREE.BoxGeometry(2.1, 0.45, 0.45);
    geos.push(rimGeo, domeGeo, barGeo);
    const rim = new THREE.Mesh(rimGeo, steelLid);
    const dome = new THREE.Mesh(domeGeo, steelLid);
    dome.scale.set(1, 0.36, 1);
    dome.position.y = 0.25;
    const bar = new THREE.Mesh(barGeo, handleMat);
    bar.position.y = 1.65;
    canLid.add(rim, dome, bar);
    canLid.visible = false;

    const canVoidGeo = new THREE.CylinderGeometry(3.05, 3.05, 0.35, 20);
    geos.push(canVoidGeo);
    const canVoid = new THREE.Mesh(canVoidGeo, innerVoid);
    canVoid.visible = false;

    this.scene.add(dumpRoot, canLid, canVoid);
    this.binOverlay = { dumpRoot, dumpHinge, canLid, canVoid, geos, mats };
    return this.binOverlay;
  }

  /** Apply live wobble/squash-stretch to the active dumpster/can instance, restoring previous bin cleanly. */
  private applyBinMotion(motion: BinMotion | null) {
    const t = this.trashMeshes;
    if (!t) return;
    const restore = (prev: { binId: number; kind: "can" | "dumpster"; x: number; y: number }) => {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      if (prev.kind === "can") {
        const idx = t.canIdx[prev.binId];
        if (idx === undefined) return;
        m.compose(new THREE.Vector3(prev.x, SIDEWALK, prev.y), q, new THREE.Vector3().setScalar(SMALL_CAN_SCALE));
        t.can.setMatrixAt(idx, m);
        t.can.instanceMatrix.needsUpdate = true;
      } else {
        const idx = t.dumpIdx[prev.binId];
        if (idx === undefined) return;
        q.setFromEuler(new THREE.Euler(0, dumpsterBaseYaw(prev.binId), 0));
        m.compose(new THREE.Vector3(prev.x, SIDEWALK, prev.y), q, new THREE.Vector3(1, 1, 1));
        t.dump.setMatrixAt(idx, m);
        t.dump.instanceMatrix.needsUpdate = true;
      }
    };
    if (this.animatedBin && (!motion || this.animatedBin.binId !== motion.binId)) {
      restore(this.animatedBin);
      this.animatedBin = null;
    }
    if (!motion) {
      if (this.binOverlay) {
        this.binOverlay.dumpRoot.visible = false;
        this.binOverlay.canLid.visible = false;
        this.binOverlay.canVoid.visible = false;
      }
      return;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const euler = new THREE.Euler(motion.tiltX, motion.baseYaw, motion.tiltZ, "YXZ");
    q.setFromEuler(euler);
    if (motion.kind === "can") {
      const idx = t.canIdx[motion.binId];
      if (idx !== undefined) {
        const base = SMALL_CAN_SCALE;
        m.compose(
          new THREE.Vector3(motion.x, SIDEWALK + motion.bounceY, motion.y),
          q,
          new THREE.Vector3(base * motion.scaleXZ, base * motion.scaleY, base * motion.scaleXZ),
        );
        t.can.setMatrixAt(idx, m);
        t.can.instanceMatrix.needsUpdate = true;
        this.animatedBin = { binId: motion.binId, kind: "can", x: motion.x, y: motion.y };
      }
      const ov = this.ensureBinOverlay();
      ov.dumpRoot.visible = false;
      const isOpen = motion.lidOpen > 0.02 || motion.lidLift > 0.12;
      ov.canLid.visible = isOpen;
      ov.canVoid.visible = isOpen;
      if (isOpen) {
        const topY = SIDEWALK + motion.bounceY + 14.6 * SMALL_CAN_SCALE * motion.scaleY;
        ov.canVoid.position.set(motion.x, topY - 0.18, motion.y);
        ov.canVoid.rotation.copy(euler);
        ov.canVoid.scale.set(motion.scaleXZ, 1, motion.scaleXZ);
        ov.canLid.position.set(motion.x + motion.lidOffsetX, topY + motion.lidLift, motion.y);
        ov.canLid.rotation.set(motion.tiltX * 1.4, this.time * (motion.lidOpen > 0.6 ? 1.5 : 0.2), motion.lidTilt);
        ov.canLid.scale.setScalar(motion.scaleXZ);
      }
    } else {
      const idx = t.dumpIdx[motion.binId];
      if (idx !== undefined) {
        m.compose(
          new THREE.Vector3(motion.x, SIDEWALK + motion.bounceY, motion.y),
          q,
          new THREE.Vector3(motion.scaleXZ, motion.scaleY, motion.scaleXZ),
        );
        t.dump.setMatrixAt(idx, m);
        t.dump.instanceMatrix.needsUpdate = true;
        this.animatedBin = { binId: motion.binId, kind: "dumpster", x: motion.x, y: motion.y };
      }
      const ov = this.ensureBinOverlay();
      ov.canLid.visible = false;
      ov.canVoid.visible = false;
      ov.dumpRoot.visible = motion.lidOpen > 0.02;
      if (ov.dumpRoot.visible) {
        ov.dumpRoot.position.set(motion.x, SIDEWALK + motion.bounceY, motion.y);
        ov.dumpRoot.rotation.copy(euler);
        ov.dumpRoot.scale.set(motion.scaleXZ, motion.scaleY, motion.scaleXZ);
        ov.dumpHinge.rotation.x = -motion.lidOpen * 1.65;
      }
    }
  }

  /** Spawn small tumbling trash scraps (or green leaves for bushes) popping out during dig/hide. */
  private spawnTrashDebris(x: number, y: number, z: number, count: number, leafy: boolean) {
    if (this.debris.length > 36) return;
    const palette = leafy
      ? ["#2f7a44", "#489953", "#64b064", "#275e34"]
      : ["#f3efe4", "#d6b888", "#e5c13a", "#94a3b8", "#38bdf8", "#a16207", "#ef4444"];
    const groundY = this.groundAt(x, z);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (leafy ? 18 : 22) + Math.random() * (leafy ? 26 : 38);
      const color = palette[Math.floor(Math.random() * palette.length)];
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: leafy ? 0 : 0.15 });
      const mesh = new THREE.Mesh(this.debrisGeo, mat);
      const baseScale = (leafy ? 1.15 : 1.0) + Math.random() * 0.85;
      mesh.position.set(x + (Math.random() - 0.5) * 6, y + Math.random() * 2, z + (Math.random() - 0.5) * 6);
      mesh.scale.set(baseScale * 1.25, baseScale * 0.72, baseScale);
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        mat,
        vx: Math.cos(a) * spd,
        vy: (leafy ? 28 : 42) + Math.random() * 34,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        life: 0,
        max: (leafy ? 0.55 : 0.72) + Math.random() * 0.35,
        groundY,
        baseScale,
      });
    }
  }

  private spawnImpactRing(x: number, y: number, z: number, color: string, size: number) {
    const geo = new THREE.RingGeometry(0.45, 0.95, 16);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.8, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.lookAt(this.camera.position);
    mesh.scale.setScalar(size * 0.5);
    this.scene.add(mesh);
    this.flashes.push({ mesh, mat, life: 0, max: 0.16, baseScale: size });
  }

  private updateWorldFx(dt: number) {
    const e = this.engine;
    // engine fx events
    for (const f of e.fx) {
      if (f.kind === "boom") {
        this.particles.explosion(f.x, f.y);
        const d = Math.hypot(f.x - e.x, f.y - e.y);
        if (d < 500) e.hurt = Math.max(e.hurt, 1 - d / 500);
      } else if (f.kind === "shot" && f.tx !== undefined && f.ty !== undefined) {
        const y0 = this.groundAt(f.x, f.y) + 15;
        const y1 = this.groundAt(f.tx, f.ty) + 14;
        const start = new THREE.Vector3(f.x, y0, f.y);
        const end = new THREE.Vector3(f.tx, y1, f.ty);
        const len = start.distanceTo(end);
        if (len > 1) {
          const mat = new THREE.MeshBasicMaterial({
            color: f.color ?? "#fde047",
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(this.tracerGeo, mat);
          mesh.position.copy(start).lerp(end, 0.5);
          mesh.lookAt(end);
          mesh.scale.set(1, 1, len);
          this.scene.add(mesh);
          this.tracers.push({ mesh, mat, life: 0, max: 0.11 });
          this.particles.sparks(f.x, y0, f.y, 3);
        }
      } else if (f.kind === "spark") this.particles.sparks(f.x, 10, f.y, 10);
      else if (f.kind === "glass") this.particles.glass(f.x, f.y);
      else this.particles.dust(f.x, 14, f.y, 8);
    }
    e.fx.length = 0;

    // Fade active bullet tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life += dt;
      if (tr.life >= tr.max) {
        this.scene.remove(tr.mesh);
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = 0.95 * (1 - tr.life / tr.max);
      }
    }

    // Sweep & fade melee slash arcs
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i];
      sl.life += dt;
      const u = sl.life / sl.max;
      if (u >= 1) {
        this.scene.remove(sl.group);
        sl.geos.forEach((g) => g.dispose());
        sl.mats.forEach((m) => m.dispose());
        this.slashes.splice(i, 1);
      } else {
        const ease = 1 - (1 - u) ** 3;
        sl.sweepNode.rotation.y = sl.startYaw + sl.sweepYaw * ease;
        const grow = 0.85 + 0.28 * ease;
        sl.sweepNode.scale.set(grow, 1, grow);
        const fade = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
        sl.mats[0].opacity = 0.68 * fade * fade;
        if (sl.mats[1]) sl.mats[1].opacity = 0.95 * fade;
      }
    }

    // Pop & fade muzzle flashes and impact rings
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      fl.life += dt;
      const u = fl.life / fl.max;
      if (u >= 1) {
        this.scene.remove(fl.mesh);
        if (fl.mesh.geometry !== this.flashGeo) fl.mesh.geometry.dispose();
        fl.mat.dispose();
        this.flashes.splice(i, 1);
      } else {
        const isRing = fl.mesh.geometry !== this.flashGeo;
        const sc = isRing ? fl.baseScale * (0.45 + 1.15 * (1 - (1 - u) ** 2)) : fl.baseScale * (1.25 - u * 0.8);
        fl.mesh.scale.setScalar(sc);
        fl.mat.opacity = (isRing ? 0.78 : 0.96) * (1 - u);
      }
    }

    // Tumbling 3D trash scraps & hiding bush leaves
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life += dt;
      if (d.life >= d.max) {
        this.scene.remove(d.mesh);
        d.mat.dispose();
        this.debris.splice(i, 1);
        continue;
      }
      d.vy -= 145 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y < d.groundY + 0.7) {
        d.mesh.position.y = d.groundY + 0.7;
        d.vy = Math.abs(d.vy) * 0.34;
        d.vx *= 0.65;
        d.vz *= 0.65;
      }
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const remain = 1 - d.life / d.max;
      const sc = d.baseScale * (remain < 0.3 ? remain / 0.3 : 1);
      d.mesh.scale.set(sc * 1.25, sc * 0.72, sc);
    }

    // Random event light pillar (not shown for crackdowns, which cover an area)
    const wev = e.streetEvent ? { ...(e.streetEvent.gates[e.streetEvent.gateIndex] ?? e.streetEvent), kind: "street" } : e.worldEvent;
    if (wev && wev.kind !== "crackdown") {
      if (!this.eventBeacon) {
        this.eventBeacon = new THREE.Mesh(
          new THREE.CylinderGeometry(5, 9, 200, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }),
        );
        this.scene.add(this.eventBeacon);
      }
      this.eventBeacon.visible = true;
      this.eventBeacon.position.set(wev.x, this.groundAt(wev.x, wev.y) + 100, wev.y);
      (this.eventBeacon.material as THREE.MeshBasicMaterial).opacity = 0.18 + Math.sin(this.time * 4) * 0.08;
      if (wev.kind !== "free_ride" && Math.random() < dt * 6) this.particles.sparks(wev.x, 6, wev.y, 3);
    } else if (this.eventBeacon) {
      this.eventBeacon.visible = false;
    }

    // ambient emitters near the player
    const d = this.details;
    this.emitAcc += dt;
    if (d && this.emitAcc > 0.05) {
      const step = this.emitAcc;
      this.emitAcc = 0;
      const R = 650;
      const nearP = (v: THREE.Vector3) => Math.abs(v.x - e.x) < R && Math.abs(v.z - e.y) < R;
      for (const v of d.emitters.fire) if (nearP(v) && Math.random() < step * 18) this.particles.fire(v.x, v.y, v.z, 7);
      for (const v of d.emitters.smoke) if (nearP(v) && Math.random() < step * 5) this.particles.smokePuff(v.x, v.y, v.z, 0.5, 22, 4);
      for (const v of d.emitters.steam) if (nearP(v) && Math.random() < step * 6) this.particles.smokePuff(v.x, v.y, v.z, 0.9, 10, 1.8);
      if (this.isNight) for (const v of d.emitters.chimney) if (nearP(v) && Math.random() < step * 1.5) this.particles.smokePuff(v.x, v.y, v.z, 0.6, 9, 3);
      for (const v of d.emitters.flies) {
        if (!nearP(v) || Math.random() > step * 10) continue;
        this.particles.smoke.add({
          x: v.x + (Math.random() - 0.5) * 20, y: v.y + Math.random() * 8, z: v.z + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 10, vz: (Math.random() - 0.5) * 40,
          life: 0, max: 1.2, s0: 2.2, s1: 2.2, r: 0.02, g: 0.02, b: 0.02, r1: 0.02, g1: 0.02, b1: 0.02, a: 0.9, grav: 0, drag: 0.9,
        });
      }
      // tweaker dust kick-up when sprinting
      if (!e.car && e.high && Math.random() < step * 14) this.particles.dust(e.x, 2, e.y, 3);
    }

    // traffic lights: 16s cycle
    if (d) {
      const t = (Date.now() / 1000) % 16;
      const set = (m: THREE.MeshStandardMaterial, on: boolean) => (m.emissiveIntensity = on ? 4 : 0.08);
      set(d.traffic.nsG, t < 6.5);
      set(d.traffic.nsY, t >= 6.5 && t < 8);
      set(d.traffic.nsR, t >= 8);
      set(d.traffic.ewG, t >= 8 && t < 14.5);
      set(d.traffic.ewY, t >= 14.5);
      set(d.traffic.ewR, t < 8);
      d.blink.emissiveIntensity = Math.sin(this.time * 4) > 0.6 ? 6 : 0.2;
      const night = this.uNight.value;
      d.neon.forEach((m, i) => {
        const flicker = i === 2 && Math.random() < 0.06 ? 0.2 : 1;
        m.emissiveIntensity = (0.8 + night * 3) * flicker;
      });
      for (const m of d.ads) m.emissiveIntensity = 0.15 + night * 0.9;
      if (this.caspersSign) this.caspersSign.emissiveIntensity = (0.6 + night * 1.8) * (Math.random() < 0.03 ? 0.3 : 1);
    }

    // player headlights at night (dynamic spotlight + subtle asphalt light cone)
    if (this.headlight) {
      const c = e.car;
      const on = !!c && c.model !== "bicycle" && this.uNight.value > 0.3;
      const strength = on ? Math.min(1, (this.uNight.value - 0.3) / 0.45) : 0;
      this.headlight.intensity = strength * 6800;
      if (c) {
        const M = CAR_MODELS[c.model];
        const ca = Math.cos(c.angle), sa = Math.sin(c.angle);
        this.headlight.position.set(c.x + ca * M.len, 12, c.y + sa * M.len);
        this.headlight.target.position.set(c.x + ca * 220, 0, c.y + sa * 220);
        if (this.headlightBeam) {
          this.headlightBeam.visible = strength > 0.01;
          if (this.headlightBeam.visible) {
            this.headlightBeam.position.set(c.x + ca * (M.len - 2), this.groundAt(c.x, c.y) + 0.35, c.y + sa * (M.len - 2));
            this.headlightBeam.rotation.y = Math.PI / 2 - c.angle + Math.PI;
            (this.headlightBeam.material as THREE.MeshBasicMaterial).opacity = 0.36 * strength;
          }
        }
      } else if (this.headlightBeam) {
        this.headlightBeam.visible = false;
      }
    }
    this.particles.update(dt);
  }

  private applyHaze(firstPerson: boolean) {
    const fog = this.scene.fog as THREE.Fog;
    const range = hazeRange(this.quality, this.dayLevel, firstPerson);
    fog.near = range.near;
    fog.far = range.far;
  }

  private groundAt(x: number, z: number) {
    return terrainHeight(x, z);
  }

  private updateDayNight() {
    const ph = (Date.now() % CYCLE_MS) / CYCLE_MS; // 0 = midnight
    const ang = (ph - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    const day = smoothstep(-0.12, 0.22, elev);
    const sunset = Math.max(0, 1 - Math.abs(elev) / 0.3) * (elev > -0.25 ? 1 : 0);
    const hrs = ph * 24;
    const hh = Math.floor(hrs);
    const mm = Math.floor((hrs - hh) * 60);
    this.isNight = day < 0.5;
    this.timeText = `${day < 0.5 ? "🌙" : sunset > 0.4 ? "🌅" : "☀️"} ${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;

    // Natural photographic daylight horizon & deep dusk/night palette (replaces cyan cartoon sky).
    const sky = new THREE.Color("#101a30").lerp(new THREE.Color("#9ec0dc"), day).lerp(new THREE.Color("#e88c54"), sunset * 0.62);
    this.scene.background = sky;
    (this.scene.fog as THREE.Fog).color.copy(sky);
    const e = this.engine;
    const dx = Math.cos(ang) * 0.78;
    const dirDay = new THREE.Vector3(dx, Math.max(0.28, elev * 0.85), 0.54).normalize();
    const dirNight = new THREE.Vector3(-0.4, 1, 0.35).normalize();
    const dir = dirNight.lerp(dirDay, day).normalize();
    this.sky?.update(e.x, e.y, day, sunset, sky, dir, ENV_UNIFORMS.uEnvTime.value);
    ENV_UNIFORMS.uEnvDay.value = day * (1 - sunset * 0.5);
    // Snap the shadow frustum target to world texel increments so shadows stay razor-sharp without shimmering.
    const texel = (this.shadowFrustumHalf * 2) / this.shadowMapSize;
    const sx = Math.round(e.x / texel) * texel;
    const sz = Math.round(e.y / texel) * texel;
    this.sun.position.set(sx + dir.x * 800, dir.y * 800, sz + dir.z * 800);
    this.sun.target.position.set(sx, 0, sz);
    // Strong key, cooler and dimmer sky fill: sunlit faces are bright, shadows
    // stay blue-grey and detailed, which is what reads as real daylight.
    this.sun.intensity = 0.4 + 3.1 * day;
    this.sun.color.set("#7c9cf2").lerp(new THREE.Color("#ffb878").lerp(new THREE.Color("#fff5e6"), smoothstep(0, 0.5, elev)), day);
    this.hemi.intensity = 0.42 + 0.16 * day;
    this.hemi.color.copy(sky).lerp(new THREE.Color("#cfe0ff"), 0.35);
    this.hemi.groundColor.copy(this.hemiNightGround).lerp(this.hemiDayGround, day);
    if (this.fill) {
      this.fill.intensity = 0.12 + 0.3 * day;
      this.fill.color.set("#6f8fd6").lerp(new THREE.Color("#bcd0f5"), day);
      this.fill.position.set(sx - dir.x * 600, Math.max(0.3, -dir.y * 0.5 + 0.3) * 600, sz - dir.z * 600);
      this.fill.target.position.set(sx, 0, sz);
    }
    this.renderer.toneMappingExposure = 1.04 + (1 - day) * 0.14 + sunset * 0.05;
    this.scene.environmentIntensity = 0.4 + 0.42 * day;
    this.uNight.value = 1 - day;
    this.lampMat.emissiveIntensity = (1 - day) * 3.1;
    this.headlightMat.emissiveIntensity = 0.45 + (1 - day) * 2.9;
    e.vision = 0.6 + 0.4 * day;
    this.atmosphere?.update(this.frameDt, e.x, e.y, 1 - day);
    this.dayLevel = day;
  }

  private syncCurbs() {
    const e = this.engine;
    if (e.curbWindow !== this.curbWin) {
      this.curbWin = e.curbWindow;
      if (this.curbGroup) this.scene.remove(this.curbGroup);
      this.curbGroup = new THREE.Group();
      this.curbNodes.clear();
      for (const c of e.curbs) {
        const g = new THREE.Group();
        g.position.set(c.x, SIDEWALK, c.y);
        c.items.forEach((it, i) => {
          const shape = ITEM_SHAPES[it] ?? { s: [10, 10, 10], c: "#a16207" };
          const m = this.lootArt.create(it, shape.s, shape.c);
          m.position.set((i - (c.items.length - 1) / 2) * 16, 0, (i % 2) * 6 - 3);
          m.rotation.y = (i * 0.7) % 1.2;
          m.castShadow = true;
          g.add(m);
        });
        const ringMat = new THREE.MeshBasicMaterial({ color: c.charity ? 0xef4444 : 0xfacc15, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
        const ring = new THREE.Mesh(new THREE.CircleGeometry(24, 28), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.5;
        g.add(ring);
        const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.emoji(ITEMS[c.items[0]]?.emoji ?? "📦"), depthWrite: false }));
        icon.scale.set(22, 22, 1);
        icon.position.y = 48;
        g.add(icon);
        this.curbGroup.add(g);
        this.curbNodes.set(c.id, { g, ring, icon });
      }
      this.scene.add(this.curbGroup);
    }
    for (const [id, n] of this.curbNodes) {
      n.g.visible = !e.curbTaken.has(id);
      if (!n.g.visible) continue;
      n.icon.position.y = 46 + Math.sin(this.time * 3 + n.g.position.x) * 3;
      const s = 0.85 + Math.sin(this.time * 4 + n.g.position.z) * 0.15;
      n.ring.scale.set(s, s, s);
    }
  }

  private syncMess() {
    const e = this.engine;
    for (const b of e.world.trash) {
      if (b.kind !== "dumpster") continue;
      const used = e.trashCooldownRemaining(b) > 0;
      const near = Math.abs(b.x - e.x) < 550 && Math.abs(b.y - e.y) < 550;
      let m = this.messes.get(b.id);
      if (used && near && !m) {
        m = this.spawnMess(b);
        this.messes.set(b.id, m);
        this.scene.add(m);
        for (let i = 0; i < 4; i++) this.particles.smokePuff(b.x + (Math.random() - 0.5) * 30, 10, b.y + (Math.random() - 0.5) * 30, 0.5, 9, 2.2);
        this.particles.dust(b.x, 8, b.y, 10);
      } else if ((!used || !near) && m) {
        this.scene.remove(m);
        this.messes.delete(b.id);
      }
    }
  }

  private spawnMess(bin: { id: number; x: number; y: number }): THREE.Group {
    const g = new THREE.Group();
    g.position.set(bin.x, SIDEWALK, bin.y);
    const r = rng(bin.id * 17 + 5);
    const bagM = this.mat("#1c1f1c", { roughness: 0.5, flatShading: true });
    const boxM = this.mat("#6b4f2a", { roughness: 0.9 });
    const paperM = this.mat("#d6d3d1", { roughness: 1 });
    for (let i = 0; i < 6; i++) {
      const a = r() * Math.PI * 2;
      const dd = 16 + r() * 34;
      const bag = new THREE.Mesh(this.geo.ball, bagM);
      bag.position.set(Math.cos(a) * dd, 4, Math.sin(a) * dd);
      bag.scale.set(7 + r() * 4, 5 + r() * 3, 6 + r() * 4);
      bag.rotation.set(r() * 3, r() * 3, r() * 3);
      bag.castShadow = true;
      g.add(bag);
    }
    for (let i = 0; i < 3; i++) {
      const a = r() * Math.PI * 2;
      const dd = 12 + r() * 30;
      const bx = new THREE.Mesh(this.geo.box, boxM);
      bx.position.set(Math.cos(a) * dd, 2, Math.sin(a) * dd);
      bx.scale.set(5 + r() * 5, 4, 5 + r() * 5);
      bx.rotation.y = r() * 3;
      bx.castShadow = true;
      g.add(bx);
    }
    for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2;
      const dd = 10 + r() * 38;
      const p = new THREE.Mesh(this.geo.ball, paperM);
      p.position.set(Math.cos(a) * dd, 1.2, Math.sin(a) * dd);
      p.scale.setScalar(1.4 + r());
      g.add(p);
    }
    return g;
  }

  private syncTrash(dt: number) {
    const t = this.trashMeshes;
    if (!t) return;
    this.trashCheck -= dt;
    if (this.trashCheck > 0) return;
    this.trashCheck = 0.4;
    const e = this.engine;
    const col = new THREE.Color();
    let cu = false;
    let du = false;
    for (const b of e.world.trash) {
      const used = e.trashCooldownRemaining(b) > 0 ? 1 : 0;
      if (t.used[b.id] === used) continue;
      t.used[b.id] = used;
      if (b.kind === "can") {
        t.can.setColorAt(t.canIdx[b.id], col.set(used ? "#3f4a44" : "#2f8f5b"));
        cu = true;
      } else {
        t.dump.setColorAt(t.dumpIdx[b.id], col.set(used ? "#33403a" : "#1f6f4a"));
        du = true;
      }
    }
    if (cu && t.can.instanceColor) t.can.instanceColor.needsUpdate = true;
    if (du && t.dump.instanceColor) t.dump.instanceColor.needsUpdate = true;
  }

  private syncOwned() {
    const e = this.engine;
    const key = [...e.owned.values()].map((o) => `${o.buildingId}:${o.ownerId}:${o.lab ? 1 : 0}`).sort().join(",");
    if (key !== this.ownedKey) {
      this.ownedKey = key;
      this.scene.remove(this.ownedGroup);
      this.ownedGroup = new THREE.Group();
      this.ownedSpin = [];
      for (const o of e.owned.values()) {
        const b = e.world.buildings[o.buildingId];
        if (!b) continue;
        const mine = o.ownerId === e.myId;
        const color = mine ? "#facc15" : "#f97316";
        const d = new THREE.Mesh(this.geo.diamond, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, metalness: 0.5, roughness: 0.2 }));
        d.position.set(b.x + b.w / 2, (this.bTop[b.id] ?? 40) + 22, b.y + b.h / 2);
        this.ownedGroup.add(d);
        this.ownedSpin.push(d);
        if (o.lab) {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.emoji("🧪"), depthWrite: false }));
          s.scale.set(22, 22, 1);
          s.position.set(d.position.x, d.position.y + 22, d.position.z);
          this.ownedGroup.add(s);
        }
      }
      this.scene.add(this.ownedGroup);
    }
    for (const s of this.ownedSpin) {
      s.rotation.y += 0.03;
      s.position.y += Math.sin(this.time * 2 + s.position.x) * 0.08;
    }
  }

  private syncTarget() {
    const t = this.engine.target;
    const r = this.targetRing;
    if (!t || t.type === "exitcar") {
      r.visible = false;
      return;
    }
    let x = 0;
    let z = 0;
    let s = 1;
    if (t.type === "dealer") [x, z] = [t.dealer.x, t.dealer.y];
    else if (t.type === "building") [x, z] = [t.building.doorX, t.building.doorY];
    else if (t.type === "trash") [x, z] = [t.bin.x, t.bin.y];
    else if (t.type === "curb") [x, z, s] = [t.curb.x, t.curb.y, 1.4];
    else if (t.type === "ped") [x, z] = [t.npc.x, t.npc.y];
    else if (t.type === "car") [x, z, s] = [t.car.x, t.car.y, 1.5];
    r.visible = true;
    r.position.set(x, this.groundAt(x, z) + 0.8, z);
    r.scale.setScalar(s * (1 + Math.sin(this.time * 6) * 0.08));
  }

  private updateCamera(dt: number) {
    const e = this.engine;
    const car = e.car;
    const inCar = !!car;
    const firstPerson = this.cameraView === "first";
    const look = this.thirdPersonLook;
    const mode = `${firstPerson ? "first" : "third"}-${inCar ? "vehicle" : "foot"}`;
    const changed = mode !== this.lastCamMode;
    // Cut only for the opening shot or a change of perspective. Getting in or
    // out of a vehicle keeps the shot and lets the chase camera settle behind.
    const cut = changed && !(this.lastCamMode.startsWith("third") && !firstPerson);
    if (changed) {
      if (cut) this.recenterCamera();
      else look.settle();
      this.lastCamMode = mode;
    }
    const speed = car && Number.isFinite(car.speed) ? car.speed : 0;
    if (car) {
      look.followVehicle(car.angle, speed, dt);
    } else {
      // Only real travel turns the camera; standing still leaves the view alone.
      const input = e.input;
      const moving = !!input && !e.paused && Math.hypot(input.x, input.y) > 0.2;
      look.followWalk(moving ? e.angle : null, dt);
    }
    const heading = look.heading;
    const pace = Math.min(1, Math.abs(speed) / 420);
    const ground = this.groundAt(e.x, e.y);
    if (firstPerson) {
      const pitch = look.elevation;
      const height = Math.max(ground + 4.5, ground + firstPersonEyeHeight(car?.model ?? null) + (inCar ? 0 : this.fpActionDip));
      // Position follows the authoritative body exactly: easing behind it can
      // drag the eye through a wall. No head bob, for comfortable mobile play.
      this.camPos.set(e.x, height, e.y);
      this.camLook.set(e.x + Math.cos(heading) * 100 * Math.cos(pitch),
        height - Math.sin(pitch) * 100, e.y + Math.sin(heading) * 100 * Math.cos(pitch));
      this.applyHaze(true);
    } else {
      const elevation = look.elevation;
      const ease = (rate: number) => 1 - Math.exp(-dt * rate);
      // The boom lengthens with speed and eases between walking and driving.
      const wanted = inCar ? 150 + 42 * pace : 90;
      look.distance = cut || !Number.isFinite(look.distance) ? wanted
        : look.distance + (wanted - look.distance) * ease(4);
      const ca = Math.cos(heading);
      const sa = Math.sin(heading);
      const full = Math.cos(elevation) * look.distance;
      let reach = full;
      for (let sample = 8; sample <= full; sample += 5) {
        const px = e.x - ca * sample, pz = e.y - sa * sample;
        if (px < 12 || pz < 12 || px > WORLD_PX - 12 || pz > WORLD_PX - 12 ||
            collidesBuilding(e.world, px, pz, 8)) {
          reach = Math.max(5, sample - 6);
          break;
        }
      }
      // Pull in at once when a wall gets in the way, ease back out when it
      // clears, so the camera stays in front of walls without popping.
      const clear = full > 0 ? Math.min(1, reach / full) : 1;
      look.clearance = cut || clear < look.clearance ? clear
        : look.clearance + (clear - look.clearance) * ease(3.5);
      const boom = full * look.clearance;
      // Curbs and kerb drops are eased; the orbit itself is exact, so the view
      // turns by precisely as much as the player's thumb asks.
      const base = this.camGround = cut || !Number.isFinite(this.camGround) ? ground
        : this.camGround + (ground - this.camGround) * ease(10);
      this.camPos.set(e.x - ca * boom, base + 26 + Math.sin(elevation) * look.distance, e.y - sa * boom);
      const ahead = inCar ? 30 + 26 * pace : 12;
      this.camLook.set(e.x + ca * ahead, base + 26, e.y + sa * ahead);
      this.applyHaze(false);
    }
    const near = firstPerson ? .6 : 5;
    if (this.camera.near !== near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    // The view widens with speed for a sense of pace.
    const targetFov = firstPerson ? 72 + 6 * pace : inCar ? 54 + 9 * pace : e.high ? 58 : 54;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }
    const shake = e.hurt * 5 + this.camKick * (firstPerson ? 0.85 : 1.1);
    this.camera.position.set(
      this.camPos.x + (Math.random() - 0.5) * shake,
      this.camPos.y + (Math.random() - 0.5) * shake + this.camKick * (firstPerson ? 0.45 : 0.2),
      this.camPos.z + (Math.random() - 0.5) * this.camKick * 0.5,
    );
    this.camera.lookAt(this.camLook);
  }

  /** Project the local player's feet after rendering; HUD follows without React
   * state updates on every animation frame. */
  playerHealthAnchor(): [number, number] | null {
    if (this.cameraView === "first") return [this.w / 2, this.h * .62];
    const e = this.engine;
    const p = this.project(e.x, this.groundAt(e.x, e.y) + 1, e.y);
    if (!p || p[0] < 0 || p[0] > this.w || p[1] < 0 || p[1] > this.h - 18) return null;
    return [Math.max(44, Math.min(this.w - 44, p[0])), p[1] + 10];
  }

  private project(x: number, y: number, z: number): [number, number] | null {
    const v = this.tmpV.set(x, y, z).project(this.camera);
    if (v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) return null;
    return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h];
  }

  private label(x: number, y: number, z: number, text: string, cls: string) {
    const p = this.project(x, y, z);
    if (!p) return;
    let el = this.labelEls[this.labelN];
    if (!el) {
      el = document.createElement("div");
      this.overlay.appendChild(el);
      this.labelEls.push(el);
    }
    this.labelN++;
    if (el.dataset.t !== text) {
      el.textContent = text;
      el.dataset.t = text;
    }
    if (el.dataset.c !== cls) {
      el.className = `gl-label ${cls}`;
      el.dataset.c = cls;
    }
    el.style.transform = `translate3d(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px, 0) translate(-50%, -100%)`;
    el.style.display = "";
  }

  private updateLabels() {
    const e = this.engine;
    this.labelN = 0;
    for (const o of e.others.values()) {
      if (Math.abs(o.x - e.x) > 900 || Math.abs(o.y - e.y) > 900) continue;
      const wantedVisible = o.stars > 0 && Math.hypot(o.x - e.x, o.y - e.y) <= 470 && clearPoliceSight(e.world, e, o);
      this.label(o.x, o.inCar ? 34 : 52, o.y, `${o.crewTag ? `[${o.crewTag}] ` : ""}${o.friend ? "🤝 " : ""}${o.name}${wantedVisible ? " " + "★".repeat(o.stars) : ""}`, o.friend ? "l-friend" : "l-other");
    }
    if (e.streetEvent) {
      const event = e.streetEvent, point = event.gates[event.gateIndex] ?? event;
      this.label(point.x, 60, point.y, `${event.title} · ${Math.max(0, Math.ceil(event.expiresAt - e.time))}s`, "l-mine");
    }
    if (e.worldEvent) {
      const ev = e.worldEvent;
      const info = WORLD_EVENT_INFO[ev.kind];
      this.label(ev.x, 60, ev.y, `${info.emoji} ${info.title} · ${Math.max(0, Math.ceil(ev.endsAt - e.time))}s`, ev.kind === "crackdown" ? "l-other" : "l-mine");
    }
    for (const d of e.world.dealers) {
      if (Math.hypot(d.x - e.x, d.y - e.y) < 700) this.label(d.x, 58, d.y, `💊 ${d.name}`, "l-dealer");
    }
    const near: Building[] = [];
    for (const b of e.world.buildings) {
      const cx = b.x + b.w / 2;
      const cz = b.y + b.h / 2;
      const dd = Math.hypot(cx - e.x, cz - e.y);
      const special = b.kind === "pawn" || b.kind === "gunshop" || b.kind === "mechanic" || b.kind === "hospital" || b.kind === "police" || b.kind === "hotdog" || shopKind(b) !== null;
      if ((special && dd < 900) || dd < 200) near.push(b);
    }
    for (const b of near) {
      const own = e.owned.get(b.id);
      const mine = own?.ownerId === e.myId;
      const icon = b.kind === "pawn" ? "💰 " : b.kind === "gunshop" ? "🔫 " : b.kind === "mechanic" ? "🛠️ " : b.kind === "hospital" ? "🏥 " : b.kind === "police" ? "🚔 " : b.kind === "hotdog" ? "🌭🏠 " : "";
      const sub = b.kind === "hotdog" ? " · HOME" : own ? (mine ? " · ★ YOURS" : ` · ${own.ownerName}`) : b.purchasable ? ` · $${b.price.toLocaleString()}` : "";
      const shopLabel = shopKind(b) === "grocery" ? " · GROCERIES" : shopKind(b) === "clothing" ? " · CLOTHES" : shopKind(b) === "guns" ? " · WEAPONS & AMMO" : shopKind(b) === "mechanics" ? " · MECHANIC SHOP" : "";
      this.label(b.x + b.w / 2, (this.bTop[b.id] ?? 40) + (b.kind === "hotdog" ? 100 : 8), b.y + b.h / 2, `${icon}${b.name}${shopLabel}${sub}`, b.kind === "hotdog" ? "l-mine" : own ? (mine ? "l-mine" : "l-owned") : "l-bld");
    }
    for (const c of e.curbs) {
      if (e.curbTaken.has(c.id) || Math.abs(c.x - e.x) > 450 || Math.abs(c.y - e.y) > 450) continue;
      this.label(c.x, 64, c.y, c.charity ? "CHARITY DRIVE" : "FREE!", c.charity ? "l-charity" : "l-curb");
    }
    for (let i = this.labelN; i < this.labelEls.length; i++) {
      if (this.labelEls[i].style.display !== "none") this.labelEls[i].style.display = "none";
    }

    // floating text
    this.floatN = 0;
    for (const f of e.floats) {
      const baseZ = f.y + f.t * 30 + 24;
      const p = this.project(f.x, 50 + f.t * 30, baseZ);
      if (!p) continue;
      let el = this.floatEls[this.floatN];
      if (!el) {
        el = document.createElement("div");
        el.className = "gl-float";
        this.overlay.appendChild(el);
        this.floatEls.push(el);
      }
      this.floatN++;
      if (el.dataset.t !== f.text) {
        el.textContent = f.text;
        el.dataset.t = f.text;
      }
      el.style.color = f.color;
      el.style.opacity = String(Math.max(0, 1 - f.t / 1.6));
      el.style.transform = `translate3d(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px, 0) translate(-50%, -50%) scale(${1 + Math.max(0, 0.3 - f.t)})`;
      el.style.display = "";
    }
    for (let i = this.floatN; i < this.floatEls.length; i++) {
      if (this.floatEls[i].style.display !== "none") this.floatEls[i].style.display = "none";
    }
  }

  private updateEffects() {
    const e = this.engine;
    const s = e.state;
    const shadows: string[] = [];
    if (s.stars > 0) {
      const flash = Math.floor(this.time * 3) % 2 === 0;
      shadows.push(`inset 0 0 ${80 + s.stars * 20}px ${flash ? "rgba(239,68,68,0.55)" : "rgba(59,130,246,0.55)"}`);
    }
    if (e.hiding) shadows.push(`inset 0 0 140px rgba(4,8,14,${0.66 + Math.sin(this.time * 2.4) * 0.05})`);
    if (s.tweak <= 0) shadows.push(`inset 0 0 160px rgba(88,28,135,${0.5 + Math.sin(this.time * 2) * 0.2})`);
    if (s.health < 25) shadows.push(`inset 0 0 120px rgba(127,29,29,${0.4 + Math.sin(this.time * 5) * 0.2})`);
    // A vignette sits on an inner layer so see-through effects never hide the canvas.
    this.vignette.style.background = e.hurt > 0 ? `rgba(220,38,38,${e.hurt * 0.28})` : "transparent";
    if (e.high) shadows.push(`inset 0 0 ${70 + Math.sin(this.time * 9) * 20}px rgba(56,189,248,0.45)`);
    this.vignette.style.boxShadow = shadows.join(",");
    this.effects.style.filter = e.high ? `saturate(1.7) hue-rotate(${Math.sin(this.time * 2) * 10}deg) contrast(1.08)` : "";
  }

  dispose() {
    for (const el of [...this.labelEls, ...this.floatEls]) el.remove();
    for (const tr of this.tracers) {
      this.scene.remove(tr.mesh);
      tr.mat.dispose();
    }
    this.tracers.length = 0;
    this.tracerGeo.dispose();
    for (const sl of this.slashes) {
      this.scene.remove(sl.group);
      sl.geos.forEach((g) => g.dispose());
      sl.mats.forEach((m) => m.dispose());
    }
    this.slashes.length = 0;
    for (const fl of this.flashes) {
      this.scene.remove(fl.mesh);
      if (fl.mesh.geometry !== this.flashGeo) fl.mesh.geometry.dispose();
      fl.mat.dispose();
    }
    this.flashes.length = 0;
    this.flashGeo.dispose();
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      d.mat.dispose();
    }
    this.debris.length = 0;
    this.debrisGeo.dispose();
    if (this.binOverlay) {
      this.scene.remove(this.binOverlay.dumpRoot, this.binOverlay.canLid, this.binOverlay.canVoid);
      this.binOverlay.geos.forEach((g) => g.dispose());
      this.binOverlay.mats.forEach((m) => m.dispose());
      this.binOverlay = null;
    }
    this.releaseRigArt(this.player);
    for (const r of this.otherRigs.values()) this.releaseRigArt(r.rig);
    for (const r of this.npcRigs.values()) this.releaseRigArt(r);
    for (const r of this.botRigs.values()) this.releaseRigArt(r);
    this.particles.dispose();
    this.lootArt.dispose();
    this.cars.dispose();
    for (const m of this.messes.values()) this.scene.remove(m);
    this.details?.dispose();
    this.atmosphere?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.carryArt) {
      this.player?.root.remove(this.carryArt.cart);
      disposeCarryArt(this.carryArt);
    }
    const materials = new Set<THREE.Material>(this.mats.values());
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.geometry.userData.sharedAvatarArt && !Object.values(this.geo).includes(m.geometry)) m.geometry.dispose();
      if (m.material) {
        for (const material of Array.isArray(m.material) ? m.material : [m.material]) {
          if (!material.userData.sharedAvatarArt) materials.add(material);
        }
      }
    });
    for (const g of Object.values(this.geo)) g.dispose();
    this.blobMat?.dispose();
    for (const m of materials) m.dispose();
    for (const texture of this.surfaceTextures) texture.dispose();
    this.scene.environment?.dispose();
    for (const t of this.emojiTex.values()) t.dispose();
  }
}
