"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildAvatar, type AvatarParts } from "@/lib/game/avatar3d";
import { batchAvatarParts } from "@/lib/game/city-art";
import { lookKey, type Look } from "@/lib/game/look";

/** Camera framing per focus: [camera height, distance, look-at height]. */
const FRAMING = { body: [26, 110, 22], head: [40, 66, 34], legs: [15, 78, 11] } as const;

export default function CharacterPreview({ look, className = "", focus = "body" }: { look: Look; className?: string; focus?: "body" | "head" | "legs" }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lookRef = useRef(look);
  const focusRef = useRef(focus);
  lookRef.current = look;
  focusRef.current = focus;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.5;
    pmrem.dispose();
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);

    scene.add(new THREE.HemisphereLight(0xd5e6e4, 0x453c35, 1.05));
    const key = new THREE.DirectionalLight(0xffedcf, 2.2);
    key.position.set(40, 90, 70);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -40, right: 40, top: 60, bottom: -10 });
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x75d6ce, 1.15);
    rim.position.set(-60, 50, -60);
    scene.add(rim);
    const rim2 = new THREE.DirectionalLight(0xf2a85b, 0.85);
    rim2.position.set(60, 30, -50);
    scene.add(rim2);

    // pedestal
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(19, 21, 3, 48),
      new THREE.MeshStandardMaterial({ color: "#35434a", roughness: 0.44, metalness: 0.34 }),
    );
    ped.position.y = -1.5;
    ped.receiveShadow = true;
    scene.add(ped);
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(20, 0.5, 8, 64),
      new THREE.MeshBasicMaterial({ color: "#d6b77c" }),
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.y = 0.05;
    scene.add(glow);
    const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(19, 32), new THREE.ShadowMaterial({ opacity: 0.4 }));
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = 0.02;
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    let avatar: AvatarParts | null = null;
    let avatarOwnedGeometries: THREE.BufferGeometry[] = [];
    let currentKey = "";
    const turntable = new THREE.Group();
    scene.add(turntable);

    const rebuild = () => {
      if (avatar) {
        turntable.remove(avatar.root);
        avatarOwnedGeometries.forEach((geometry) => geometry.dispose());
        avatarOwnedGeometries = [];
      }
      avatar = buildAvatar(lookRef.current, true);
      avatarOwnedGeometries = batchAvatarParts(avatar.root);
      turntable.add(avatar.root);
      currentKey = lookKey(lookRef.current);
      pop = 1;
    };

    let yaw = 0.5;
    let vel = 0.35;
    let dragging = false;
    let lastX = 0;
    let pop = 0;
    let camY = 26;
    let camZ = 110;
    let lookY = 22;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      yaw += dx * 0.012;
      vel = dx * 0.6;
    };
    const onUp = () => {
      dragging = false;
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    const resize = () => {
      const w = wrap.clientWidth || 300;
      const h = wrap.clientHeight || 400;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let nextTwitch = 2;
    let twitch = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      if (lookKey(lookRef.current) !== currentKey) rebuild();
      if (!dragging) {
        vel += (0.35 - vel) * Math.min(1, dt * 1.5);
        yaw += vel * dt;
      }
      turntable.rotation.y = yaw;
      // pop scale on change
      pop = Math.max(0, pop - dt * 4);
      const s = 1 + Math.sin(pop * Math.PI) * 0.06;
      turntable.scale.setScalar(s);
      // idle animation: breathing, shifty eyes, twitching
      if (avatar) {
        const breath = Math.sin(t * 1.65);
        avatar.body.position.y = Math.sin(t * 1.1) * 0.28;
        avatar.torso.scale.y = 1 + breath * 0.012;
        avatar.torso.rotation.z = Math.sin(t * 0.72) * 0.012;
        avatar.armL.rotation.x = Math.sin(t * 0.78 + 0.5) * 0.055;
        avatar.armR.rotation.x = -Math.sin(t * 0.78 + 0.5) * 0.055;
        avatar.armL.rotation.z = -0.07 + Math.sin(t * 0.8) * 0.018;
        avatar.armR.rotation.z = 0.07 - Math.sin(t * 0.8) * 0.018;
        nextTwitch -= dt;
        if (nextTwitch <= 0) {
          twitch = 1;
          nextTwitch = 1.5 + Math.random() * 3;
        }
        twitch = Math.max(0, twitch - dt * 3);
        avatar.head.rotation.y = Math.sin(t * 0.42) * 0.13 + (twitch > 0 ? Math.sin(t * 60) * 0.08 * twitch : 0);
        avatar.head.rotation.z = Math.sin(t * 0.56) * 0.018 + (twitch > 0 ? Math.sin(t * 45) * 0.04 * twitch : 0);
        avatar.legL.rotation.x = Math.max(0, Math.sin(t * 3.4)) * 0.055;
        avatar.legR.rotation.x = Math.max(0, Math.sin(t * 3.4 + 2.4)) * 0.035;
      }
      const [targetY, targetZ, targetLook] = FRAMING[focusRef.current];
      camY += (targetY - camY) * Math.min(1, dt * 4);
      camZ += (targetZ - camZ) * Math.min(1, dt * 4);
      lookY += (targetLook - lookY) * Math.min(1, dt * 4);
      camera.position.set(0, camY, camZ);
      camera.lookAt(0, lookY, 0);
      glow.scale.setScalar(1 + Math.sin(t * 2) * 0.01);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      ped.geometry.dispose();
      (ped.material as THREE.Material).dispose();
      glow.geometry.dispose();
      (glow.material as THREE.Material).dispose();
      shadowCatcher.geometry.dispose();
      (shadowCatcher.material as THREE.Material).dispose();
      avatarOwnedGeometries.forEach((geometry) => geometry.dispose());
      environment.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing" />
    </div>
  );
}
