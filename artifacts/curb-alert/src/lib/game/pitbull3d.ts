import * as THREE from "three";

/** Remy's light-brown pitbull. Presentation only: never touches gameplay state or random streams. */
export interface Pitbull {
  root: THREE.Group;
  head: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Object3D[];
  chest: THREE.Mesh;
}

type MatFn = (color: string, opts?: Partial<THREE.MeshStandardMaterialParameters>) => THREE.Material;

const FAWN = "#b9814c";
const CREAM = "#e2c49a";
const NOSE = "#2a1d18";

/** Built facing local +z, standing on y = 0, sized next to a ~36-unit tall avatar. */
export function buildPitbull(mat: MatFn): Pitbull {
  const coat = mat(FAWN, { roughness: 0.82 });
  const light = mat(CREAM, { roughness: 0.85 });
  const dark = mat(NOSE, { roughness: 0.45 });
  const eye = mat("#130d0a", { roughness: 0.2 });
  const collar = mat("#141414", { roughness: 0.6 });
  const stud = mat("#f2b632", { metalness: 1, roughness: 0.25 });
  const tongue = mat("#d9636e", { roughness: 0.6 });

  const root = new THREE.Group();
  root.name = "pitbull";
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    parent.add(o);
    return o;
  };

  // Stocky barrel body: broad chest, tucked waist.
  const body = mesh(new THREE.CapsuleGeometry(3.6, 7.5, 6, 12), coat, root, 0, 8.6, -0.6);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1.12, 1, 0.95);
  const chest = mesh(new THREE.SphereGeometry(3.4, 14, 10), light, root, 0, 7.6, 3.4);
  chest.scale.set(1.05, 1.05, 0.75);
  const shoulders = mesh(new THREE.SphereGeometry(3.9, 14, 10), coat, root, 0, 9.2, 2.6);
  shoulders.scale.set(1.12, 0.95, 0.9);

  // Short, thick legs with pale paws.
  const legGeo = new THREE.CapsuleGeometry(1.15, 3.6, 4, 8).translate(0, -2.4, 0);
  const pawGeo = new THREE.SphereGeometry(1.35, 10, 8);
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-2.2, 3.4], [2.2, 3.4], [-2.2, -4.4], [2.2, -4.4]] as const) {
    const hip = new THREE.Group();
    hip.position.set(x, 6.6, z);
    root.add(hip);
    mesh(legGeo, coat, hip, 0, 0, 0);
    const paw = mesh(pawGeo, light, hip, 0, -5.9, 0.5);
    paw.scale.set(1, 0.6, 1.25);
    legs.push(hip);
  }

  // Blocky head with the wide pitbull jaw and cheeks.
  const head = new THREE.Group();
  head.position.set(0, 12.2, 5.6);
  root.add(head);
  const skull = mesh(new THREE.SphereGeometry(3.2, 16, 12), coat, head, 0, 0.6, 0);
  skull.scale.set(1.22, 1, 1.05);
  for (const s of [-1, 1]) {
    const cheek = mesh(new THREE.SphereGeometry(1.9, 12, 10), coat, head, s * 2.1, -0.5, 1.1);
    cheek.scale.set(1, 0.95, 1.05);
  }
  const muzzle = mesh(new THREE.BoxGeometry(4, 2.5, 3), light, head, 0, -0.7, 3);
  muzzle.scale.set(1, 1, 1);
  mesh(new THREE.SphereGeometry(0.85, 10, 8), dark, head, 0, 0.35, 4.55).scale.set(1.3, 0.85, 0.8);
  const tng = mesh(new THREE.BoxGeometry(1.4, 0.3, 1.6), tongue, head, 0, -2.05, 3.6);
  tng.rotation.x = 0.35;
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.48, 8, 6), eye, head, s * 1.35, 1.35, 2.75);
    // Rose ears folded back.
    const ear = mesh(new THREE.ConeGeometry(1.1, 1.9, 4), coat, head, s * 2.35, 3.2, -0.4);
    ear.rotation.set(-0.6, 0, s * 0.9);
    ear.scale.set(1, 1, 0.5);
  }
  // Black studded collar, gold studs to match Remy's chain.
  const ring = mesh(new THREE.TorusGeometry(2.9, 0.55, 8, 20), collar, root, 0, 10.8, 4.1);
  ring.rotation.x = Math.PI / 2 - 0.55;
  ring.scale.set(1.15, 1, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const st = mesh(new THREE.SphereGeometry(0.34, 6, 5), stud, ring, Math.cos(a) * 2.9, Math.sin(a) * 2.9, 0.4);
    st.castShadow = false;
  }

  // Short whip tail.
  const tail = new THREE.Group();
  tail.position.set(0, 10, -8.3);
  root.add(tail);
  const t = mesh(new THREE.ConeGeometry(0.7, 4.4, 8).translate(0, 2.2, 0), coat, tail, 0, 0, 0);
  t.rotation.x = -0.9;

  return { root, head, tail, legs, chest };
}

/** Idle loop: breathing, tail wag, glances. `time` is presentation clock in seconds. */
export function animatePitbull(dog: Pitbull, time: number, alert: boolean) {
  const wag = alert ? 14 : 6;
  dog.tail.rotation.z = Math.sin(time * wag) * (alert ? 0.75 : 0.35);
  const breathe = 1 + Math.sin(time * (alert ? 7 : 3.2)) * 0.035;
  dog.chest.scale.set(1.05 * breathe, 1.05 * breathe, 0.75);
  dog.head.rotation.y = alert ? 0 : Math.sin(time * 0.45) * 0.45;
  dog.head.rotation.x = alert ? -0.12 : Math.sin(time * 0.3) * 0.08;
}
