import * as THREE from "three";

const VERT = `
attribute float aSize;
attribute vec4 aColor;
varying vec4 vColor;
uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
varying vec4 vColor;
uniform float uSoft;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = mix(1.0 - step(0.42, d), smoothstep(0.5, 0.0, d), uSoft);
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <colorspace_fragment>
}`;

interface P {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  s0: number;
  s1: number;
  r: number;
  g: number;
  b: number;
  r1: number;
  g1: number;
  b1: number;
  a: number;
  grav: number;
  drag: number;
}

class Pool {
  points: THREE.Points;
  ps: P[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private geo: THREE.BufferGeometry;
  private max: number;
  uniforms: { uScale: { value: number }; uSoft: { value: number } };

  constructor(max: number, additive: boolean, soft: number) {
    this.max = max;
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 400 }, uSoft: { value: soft } };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 11 : 10;
  }

  add(p: P) {
    if (this.ps.length >= this.max) this.ps.shift();
    this.ps.push(p);
  }

  update(dt: number) {
    const ps = this.ps;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life += dt;
      if (p.life >= p.max) continue;
      const k = Math.pow(p.drag, dt);
      p.vx *= k;
      p.vz *= k;
      p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.5) {
        p.y = 0.5;
        p.vy *= -0.3;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      ps[w++] = p;
    }
    ps.length = w;
    for (let i = 0; i < w; i++) {
      const p = ps[i];
      const t = p.life / p.max;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r + (p.r1 - p.r) * t;
      this.col[i * 4 + 1] = p.g + (p.g1 - p.g) * t;
      this.col[i * 4 + 2] = p.b + (p.b1 - p.b) * t;
      this.col[i * 4 + 3] = p.a * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
      this.size[i] = p.s0 + (p.s1 - p.s0) * t;
    }
    this.geo.setDrawRange(0, w);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Particles {
  smoke: Pool;
  glow: Pool;
  flashes: { light: THREE.PointLight; t: number }[] = [];
  scene: THREE.Scene;
  scale = 1;

  constructor(scene: THREE.Scene, quality: "low" | "medium" | "high") {
    this.scene = scene;
    this.scale = quality === "low" ? 0.4 : quality === "medium" ? 0.7 : 1;
    this.smoke = new Pool(quality === "low" ? 250 : 700, false, 1);
    this.glow = new Pool(quality === "low" ? 200 : 600, true, 0.8);
    scene.add(this.smoke.points, this.glow.points);
  }

  setViewport(h: number, fov: number) {
    const s = h / (2 * Math.tan((fov * Math.PI) / 360));
    this.smoke.uniforms.uScale.value = s;
    this.glow.uniforms.uScale.value = s;
  }

  private n(count: number) {
    return Math.max(1, Math.round(count * this.scale));
  }

  smokePuff(x: number, y: number, z: number, dark = 0.3, size = 14, life = 2) {
    const c = dark;
    this.smoke.add({
      x: x + rnd(-3, 3), y, z: z + rnd(-3, 3), vx: rnd(-6, 6), vy: rnd(14, 26), vz: rnd(-6, 6),
      life: 0, max: life * rnd(0.8, 1.2), s0: size * 0.5, s1: size * 2.2,
      r: c, g: c, b: c, r1: c * 1.3, g1: c * 1.3, b1: c * 1.3, a: 0.55, grav: -4, drag: 0.5,
    });
  }

  exhaust(x: number, z: number) {
    this.smoke.add({
      x, y: 4, z, vx: rnd(-4, 4), vy: rnd(3, 8), vz: rnd(-4, 4),
      life: 0, max: 0.9, s0: 4, s1: 12, r: 0.7, g: 0.7, b: 0.72, r1: 0.8, g1: 0.8, b1: 0.8, a: 0.35, grav: 0, drag: 0.4,
    });
  }

  fire(x: number, y: number, z: number, size = 10) {
    this.glow.add({
      x: x + rnd(-5, 5), y, z: z + rnd(-5, 5), vx: rnd(-5, 5), vy: rnd(25, 45), vz: rnd(-5, 5),
      life: 0, max: rnd(0.4, 0.8), s0: size * 1.4, s1: size * 0.3,
      r: 1, g: 0.75, b: 0.25, r1: 0.9, g1: 0.15, b1: 0.02, a: 0.9, grav: -10, drag: 0.6,
    });
    if (Math.random() < 0.4) this.smokePuff(x, y + 14, z, 0.12, size * 1.2, 2.4);
  }

  sparks(x: number, y: number, z: number, count = 14, color: [number, number, number] = [1, 0.8, 0.35]) {
    for (let i = 0; i < this.n(count); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(50, 160);
      this.glow.add({
        x, y, z, vx: Math.cos(a) * sp, vy: rnd(30, 110), vz: Math.sin(a) * sp,
        life: 0, max: rnd(0.25, 0.6), s0: rnd(3, 5), s1: 1,
        r: color[0], g: color[1], b: color[2], r1: color[0], g1: color[1] * 0.4, b1: color[2] * 0.2, a: 1, grav: 260, drag: 0.4,
      });
    }
  }

  dust(x: number, y: number, z: number, count = 8) {
    for (let i = 0; i < this.n(count); i++) {
      const a = Math.random() * Math.PI * 2;
      this.smoke.add({
        x, y, z, vx: Math.cos(a) * rnd(15, 45), vy: rnd(5, 25), vz: Math.sin(a) * rnd(15, 45),
        life: 0, max: rnd(0.5, 0.9), s0: 5, s1: 14, r: 0.8, g: 0.75, b: 0.65, r1: 0.85, g1: 0.82, b1: 0.75, a: 0.5, grav: 10, drag: 0.15,
      });
    }
  }

  glass(x: number, z: number) {
    this.sparks(x, 12, z, 16, [0.7, 0.9, 1]);
  }

  explosion(x: number, z: number) {
    for (let i = 0; i < this.n(46); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(30, 140);
      this.glow.add({
        x, y: rnd(5, 20), z, vx: Math.cos(a) * sp, vy: rnd(30, 160), vz: Math.sin(a) * sp,
        life: 0, max: rnd(0.5, 1.1), s0: rnd(26, 46), s1: 6,
        r: 1, g: 0.85, b: 0.4, r1: 0.8, g1: 0.1, b1: 0, a: 1, grav: 40, drag: 0.15,
      });
    }
    for (let i = 0; i < this.n(30); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(10, 60);
      this.smoke.add({
        x, y: rnd(10, 40), z, vx: Math.cos(a) * sp, vy: rnd(20, 70), vz: Math.sin(a) * sp,
        life: 0, max: rnd(2, 3.5), s0: 24, s1: 80, r: 0.15, g: 0.13, b: 0.12, r1: 0.35, g1: 0.34, b1: 0.33, a: 0.75, grav: -6, drag: 0.35,
      });
    }
    this.sparks(x, 15, z, 40);
    const light = new THREE.PointLight(0xff8a30, 60000, 420, 2);
    light.position.set(x, 50, z);
    this.scene.add(light);
    this.flashes.push({ light, t: 0 });
  }

  update(dt: number) {
    this.smoke.update(dt);
    this.glow.update(dt);
    for (const f of this.flashes) {
      f.t += dt;
      f.light.intensity = Math.max(0, 60000 * (1 - f.t / 0.6));
    }
    this.flashes = this.flashes.filter((f) => {
      if (f.t > 0.6) {
        this.scene.remove(f.light);
        f.light.dispose();
        return false;
      }
      return true;
    });
  }

  dispose() {
    this.smoke.dispose();
    this.glow.dispose();
    for (const f of this.flashes) f.light.dispose();
  }
}
