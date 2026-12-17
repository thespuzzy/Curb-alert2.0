"use client";
import HouseInterior from "./HouseInterior";
import { HOST_STATE_EVENT, hostIsActive } from "@/lib/mobile-host";

import { useCallback, useEffect, useRef, useState } from "react";
import { Engine, type ModalReq } from "@/lib/game/engine";
import { CAR_MODELS } from "@/lib/game/vehicles";
import { sanitizeState, type PlayerState } from "@/lib/game/types";
import { seasonLabel } from "@/lib/season";
import { BuildingModal, DealerModal, PanelModal, type PanelKind } from "./Panels";
import { Renderer3D, type Quality } from "@/lib/game/renderer3d";
import type { Heist } from "@/lib/game/heist";
import Interior from "./Interior";
import CharacterCreator from "./CharacterCreator";
import { sanitizeLook, type Look } from "@/lib/game/look";
import CityMap from "./CityMap";
import { RouteGuide } from "@/lib/game/route-guide";
import ControlSettings from "./ControlSettings";
import { CONTROL_STORAGE_KEY, STICK_RADIUS, cameraDragGain, joystickInput, joystickKnob, movementStickAxis, pedalSteering, sanitizeControls } from "@/lib/game/controls";
import { GAMEPAD_STORAGE_KEY, DEFAULT_GAMEPAD_BINDINGS, sanitizeGamepadBindings, readGamepad, deadzone, type GamepadBindings } from "@/lib/game/gamepad";
import { DriveAssist } from "@/lib/game/drive-assist";
import { CAMERA_VIEW_STORAGE_KEY, sanitizeCameraView, type CameraView } from "@/lib/game/camera-view";
import { MOVEMENT_KEYS, WalkingInput, keyboardMovement } from "@/lib/game/third-person-controls";
import CameraJoystick from "./CameraJoystick";
import { usePortraitControls } from "./usePortraitControls";
import GameMenu from "./GameMenu";
import DrivingPedals from "./DrivingPedals";
import VehicleCustomizer from "./VehicleCustomizer";
import { WEAPONS } from "@/lib/game/weapons";
import { PlayerSaves, type SaveStatus } from "@/lib/game/player-saves";
import Tutorial from "./Tutorial";
import { TUTORIAL_LENGTH } from "@/lib/game/tutorial";
import { useGameAudio } from "./GameAudioProvider";
import GameHud from "./GameHud";
import InteractiveTutorialHud from "./InteractiveTutorialHud";
import { clearPoliceSight } from "@/lib/game/hiding";
import { EventBanner, syncEventWaypoint } from "./EventBanner";

function attackWithRivals(engine: Engine, vehicle = false) {
  const before = engine.lastStrike?.serial;
  if (vehicle) engine.driveByAttack(); else engine.attack();
  const strike = engine.lastStrike;
  if (!strike || strike.serial === before) return;
  const weapon = WEAPONS[strike.weapon];
  const target = [...engine.others.values()].filter(o => {
    const a = Math.atan2(o.y - strike.y, o.x - strike.x) - strike.angle;
    return Math.hypot(o.x - strike.x, o.y - strike.y) <= weapon.range &&
      Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= 0.95 &&
      !(o.crewTag && o.crewTag === engine.state.crewTag) &&
      clearPoliceSight(engine.world, engine, o);
  }).sort((a, b) => Math.hypot(a.x - strike.x, a.y - strike.y) - Math.hypot(b.x - strike.x, b.y - strike.y))[0];
  if (target) void engine.saves.street("hit", { targetId: target.id }).then(d => {
    if (d.message) engine.cb.toast(d.message, "good");
  }).catch(e => engine.cb.toast(e instanceof Error ? e.message : "Street hit could not be confirmed.", "bad"));
}

export interface Session {
  token: string;
  id: number;
  name: string;
  state: PlayerState;
  saveVersion: number;
  simulation: import("@/lib/game/simulation").Simulation;
  owned: import("@/lib/game/engine").Owned[];
  x: number;
  y: number;
  season: string;
  wipeAt: number;
  wiped: boolean;
  look: Look;
  hasLook: boolean;
  hasPassword: boolean;
  tutorialStep?: number | null;
}

interface Toast {
  id: number;
  msg: string;
  kind: "good" | "bad" | "info";
}

function formatCountdown(ms: number) {
  if (ms <= 0) return "now";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
}

export default function Game({
  session,
  onLogout,
  onSessionChange,
}: {
  session: Session;
  onLogout: () => void;
  onSessionChange: (s: Session) => void;
}) {
  const { sound, open: audioOpen, setOpen: setAudioOpen } = useGameAudio();
  const [wardrobe, setWardrobe] = useState(false);
  const [tutorialReplay, setTutorialReplay] = useState<number | null>(null);
  const [trainingReview, setTrainingReview] = useState(false);
  const tutorialOpen = tutorialReplay !== null;
  useEffect(() => {
    if (!tutorialOpen || !engineRef.current) return;
    const engine = engineRef.current;
    const wasPaused = engine.paused;
    engine.paused = true;
    return () => { if (!engine.saves.blocked) engine.paused = wasPaused; };
  }, [tutorialOpen]);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const attackHeld = useRef(false);
  const [controls, setControls] = useState(() => {
    try { return sanitizeControls(JSON.parse(localStorage.getItem(CONTROL_STORAGE_KEY) ?? "null")); }
    catch { return sanitizeControls(null); }
  });
  const [gamepadBindings, setGamepadBindings] = useState<GamepadBindings>(() => {
    try { return sanitizeGamepadBindings(JSON.parse(localStorage.getItem(GAMEPAD_STORAGE_KEY) ?? "null")); }
    catch { return { ...DEFAULT_GAMEPAD_BINDINGS }; }
  });
  const bindingsRef = useRef(gamepadBindings);
  bindingsRef.current = gamepadBindings;
  const previousButtons = useRef(new Set<number>());
  const gamepadIndex = useRef<number | null>(null);
  const controllerLooking = useRef(false);
  const closeControls = useCallback(() => setControlsOpen(false), []);
  const controlsRef = useRef(controls);
  controlsRef.current = controls;
  const movementKeys = useRef(new Set<string>());
  const stickInput = useRef({x:0,y:0});
  const pedals = useRef({gas:false,brake:false});
  const reverseRef = useRef(false);
  const [reverse,setReverse] = useState(false);
  const activeVehicle = useRef<number | null>(null);
  const stickPointer = useRef<{id:number;ox:number;oy:number} | null>(null);
  const cameraStick = useRef({x:0,y:0});
  const lookHeld = useRef(false);
  const walking = useRef(new WalkingInput());
  const driveAssist = useRef(new DriveAssist());
  const clearMovement = useCallback(() => {
    movementKeys.current.clear();
    stickInput.current = {x:0,y:0};
    pedals.current = {gas:false,brake:false};
    stickPointer.current = null;
    cameraStick.current = {x:0,y:0};
    lookHeld.current = false;
    attackHeld.current = false;
    walking.current.reset();
    driveAssist.current.release();
    if (engineRef.current) {
      engineRef.current.input = {x:0,y:0};
      engineRef.current.vehicleControls = null;
      engineRef.current.keys.clear();
    }
    setStick(null);
  }, []);
  const portraitControls = usePortraitControls(clearMovement);
  useEffect(() => {
    if (!controlsOpen) return;
    const engine = engineRef.current;
    if (!engine) return;
    const wasPaused = engine.paused;
    engine.paused = true;
    clearMovement();
    return () => {
      engine.paused = wasPaused;
      engine.keys.clear();
      engine.input = { x: 0, y: 0 };
    };
  }, [controlsOpen, clearMovement]);
  const [savingLook, setSavingLook] = useState(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const healthRef = useRef<HTMLDivElement>(null);
  const energyRef = useRef<HTMLDivElement>(null);
  const miniZoomRef = useRef(1);
  const [miniZoom, setMiniZoom] = useState(1);
  const engineRef = useRef<Engine | null>(null);
  const savesRef = useRef<{ token: string; saves: PlayerSaves } | null>(null);
  const [, setTick] = useState(0);
  const [pinFeedback, setPinFeedback] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<ModalReq | null>(null);
  const [panel, setPanel] = useState<PanelKind | null>(null);
  const [menuOpen,setMenuOpen] = useState(false);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const [mapOpen, setMapOpen] = useState(false);
  const closeMap = useCallback(() => setMapOpen(false), []);
  const [overlay, setOverlay] = useState<{ title: string; msg: string; reload?: boolean } | null>(null);
  const [online, setOnline] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saving");
  const [offline, setOffline] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const loggingOutRef = useRef(false);
  const saveOutage = useRef(false);
  const tradeInviteRef = useRef<string | null>(null);
  const [season, setSeason] = useState({ season: session.season, wipeAt: session.wipeAt });
  const [stick, setStick] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);
  const toastId = useRef(0);
  const [heist, setHeist] = useState<Heist | null>(null);
  const [houseInterior, setHouseInterior] = useState<import("@/lib/game/world").Building | null>(null);
  const closeHouseInterior = useCallback(() => setHouseInterior(null), []);
  const inputBlockedRef = useRef(false);
  inputBlockedRef.current = Boolean(audioOpen || menuOpen || controlsOpen || customizerOpen || mapOpen || panel || modal || wardrobe || overlay || heist || houseInterior || loggingOut || tutorialOpen);
  useEffect(() => {
    sound.current?.setMenu(Boolean(audioOpen || menuOpen || controlsOpen || customizerOpen || mapOpen || panel || modal || wardrobe || tutorialOpen));
  }, [sound, audioOpen, menuOpen, controlsOpen, customizerOpen, mapOpen, panel, modal, wardrobe, tutorialOpen]);
  useEffect(() => {
    if (!audioOpen) return;
    const engine = engineRef.current;
    if (!engine) return;
    const wasPaused = engine.paused;
    engine.paused = true;
    clearMovement();
    return () => { if (!engine.saves.blocked) engine.paused = wasPaused; };
  }, [audioOpen, clearMovement]);
  useEffect(() => {
    if (!menuOpen) return;
    const engine=engineRef.current;
    if (!engine) return;
    const wasPaused=engine.paused;
    engine.paused=true;
    clearMovement();
    return () => {if (!engine.saves.blocked) engine.paused=wasPaused;};
  }, [menuOpen,clearMovement]);
  const overlayRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<Renderer3D | null>(null);
  const [cameraView, setCameraView] = useState<CameraView>(() => {
    if (typeof window === "undefined") return "third";
    try { return sanitizeCameraView(localStorage.getItem(CAMERA_VIEW_STORAGE_KEY)); }
    catch { return "third"; }
  });
  const cameraViewRef = useRef(cameraView);
  useEffect(() => {
    cameraViewRef.current = cameraView;
    rendererRef.current?.setCameraView(cameraView);
  }, [cameraView]);
  const toggleCameraView = () => {
    const next = cameraView === "third" ? "first" : "third";
    clearMovement();
    rendererRef.current?.setCameraView(next);
    setCameraView(next);
    try { localStorage.setItem(CAMERA_VIEW_STORAGE_KEY, next); }
    catch { toast("Camera changed, but this device could not save the preference.", "bad"); }
  };
  const [worldRevision, setWorldRevision] = useState(0);
  const [quality, setQuality] = useState<Quality>(() => {
    if (typeof window === "undefined") return "medium";
    const saved = localStorage.getItem("tweaker_quality") as Quality | null;
    if (saved === "low" || saved === "medium" || saved === "high") return saved;
    const touch = "ontouchstart" in window;
    return touch ? "medium" : "high";
  });
  const cycleQuality = () => {
    const next: Quality = quality === "high" ? "low" : quality === "low" ? "medium" : "high";
    localStorage.setItem("tweaker_quality", next);
    setQuality(next);
    toast(`Graphics: ${next.toUpperCase()}`, "info");
  };

  const toast = useCallback((msg: string, kind: Toast["kind"] = "info") => {
    if (kind === "good" || kind === "bad") sound.current?.play(kind);
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, [sound]);

  const routeHome = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const found = engine.navigation.start(engine.world, { x: engine.x, y: engine.y });
    toast(engine.navigation.arrived ? "You’re already home at Casper’s."
      : found ? "Home route highlighted on the map and streets."
      : "No clear route here. Move into an open area to recalculate.", found ? "info" : "bad");
  }, [toast]);

  const syncNow = useCallback(async () => {
    const e = engineRef.current;
    if (!e) return;
    try {
      const d = await e.saves.sync();
      if (d.tradeInviteName && tradeInviteRef.current !== d.tradeInviteName) {
        toast(`${d.tradeInviteName} invited you to trade. Open Friends to respond.`, "info");
      }
      tradeInviteRef.current = d.tradeInviteName ?? null;
      if (d.wiped) {
        e.state = sanitizeState(d.state);
        e.x = d.x;
        e.y = d.y;
        setOverlay({ title: "🧹 SEASON WIPE", msg: "A new month means a fresh start. Reload to start the new season.", reload: true });
      } else {
        e.applyTrashSync(d.trashProgress);
        e.applySync(d);
        setOnline(d.others.length);
      }
      setSeason({ season: d.season, wipeAt: d.wipeAt });
    } catch {
      // The coordinator reports failures; keep the session and retry next tick.
    }
  }, [session.token]);

  const logoutSafely = useCallback(async () => {
    const e = engineRef.current;
    if (!e || loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);
    const wasPaused = e.paused;
    e.paused = true;
    e.keys.clear();
    e.input = { x: 0, y: 0 };
    try {
      if (!e.saves.blocked) {
        await syncNow();
        // A coalesced in-flight request may predate the last gameplay change.
        if (e.saves.hasUnsavedChanges) await syncNow();
      }
      if (!e.saves.hasUnsavedChanges || window.confirm(
        "Your latest progress has NOT reached the server. Logging out now may lose it. Log out anyway? Keep playing to retry saving automatically.",
      )) onLogout();
    } finally {
      if (!e.saves.blocked) e.paused = wasPaused;
      loggingOutRef.current = false;
      setLoggingOut(false);
    }
  }, [syncNow, onLogout]);

  const syncNowRef = useRef(syncNow);
  useEffect(() => { syncNowRef.current = syncNow; }, [syncNow]);

  // init engine
  useEffect(() => {
    const callbacks: import("@/lib/game/engine").EngineCallbacks = {
      searchedTrash: () => { sound.current?.play("rustle"); void syncNowRef.current(); },
      sound: (effect) => sound.current?.play(effect),
      toast,
      heist: (h) => setHeist(h),
      modal: (m) => setModal(m),
      died: (reason) => setOverlay({ title: "💀 WASTED", msg: `${reason} You lost half your cash and your stash. Respawned at St. Mercy.` }),
      busted: () => setOverlay({ title: "🚔 BUSTED", msg: "The cops took 30% of your cash, your stash, and all your junk. Released from Police HQ." }),
    };
    const engine = savesRef.current?.token === session.token
      ? savesRef.current.saves.currentEngine
      : new Engine(session.id, sanitizeState(session.state), session.x, session.y, callbacks, session.simulation);
    if (savesRef.current?.token !== session.token) {
      engine.owned = new Map(session.owned.map(o => [o.buildingId, o]));
      engine.computeTarget();
    }
    engine.cb = callbacks;
    if (engine.heist) setHeist(engine.heist);
    engine.look = sanitizeLook(sessionRef.current.look);
    if (!savesRef.current || savesRef.current.token !== session.token) {
      savesRef.current = {
        token: session.token,
        saves: new PlayerSaves(engine, session.token, sessionRef.current.saveVersion, (reason) => {
          setOverlay({
            title: "RELOAD REQUIRED",
            msg: reason ?? "Your progress could not be verified against the latest save. This tab has stopped saving to protect it. Reload to continue from the server's saved progress.",
            reload: true,
          });
        }, (status) => {
          setSaveStatus(status);
          if (status === "error" || status === "unauthorized") {
            if (!saveOutage.current) toast(
              status === "unauthorized"
                ? "Session expired — progress is not saving. Stay here or log in again."
                : "Progress is not saving. Keep this game open; we'll retry automatically.",
              "bad",
            );
            saveOutage.current = true;
          } else if (status === "saved" && saveOutage.current) {
            saveOutage.current = false;
            toast("Connection restored — progress saved to the server.", "good");
          }
        }),
      };
    }
    engine.saves = savesRef.current.saves;
    engine.saves.attach(engine);
    engineRef.current = engine;
    (window as unknown as { __game?: Engine }).__game = engine;
    if (session.wiped) setOverlay({ title: "🧹 SEASON WIPE", msg: "A new month began. Everyone starts fresh. The streets are yours to take again." });
    else toast(`Welcome back, ${session.name}. Find trash, find a dealer, stay alive.`, "info");
    if (!sessionRef.current.hasPassword) {
      setTimeout(() => toast("🔐 Set a password under ❓ → Account so you can log in on other devices.", "info"), 4000);
    }
    if (!localStorage.getItem("tweaker_tips_v2")) {
      localStorage.setItem("tweaker_tips_v2", "1");
      setTimeout(() => toast("🌭 You live behind Casper's Hot Dogs. Dig the dumpster out back!", "info"), 2500);
      setTimeout(() => toast("Find a screwdriver, jiggler or matching keys to steal parked cars. Bicycles need no tools.", "info"), 7000);
      setTimeout(() => toast("🔓 Walk up to any house door and Break In to loot it.", "info"), 11500);
    }

    const hud = setInterval(() => {
      setTick((x) => x + 1);
      const m = miniRef.current;
      const ctx = m?.getContext("2d");
      if (m && ctx) engine.renderMinimap(ctx, m.width, miniZoomRef.current, undefined, true);
    }, 150);

    const down = (ev: KeyboardEvent) => {
      if (engine.saves.blocked) return;
      // Interior owns E/Escape while looting. Do not also journal a street
      // interaction/attack/drug use from that same bubbling keyboard event.
      if (engine.heist) return;
      if (inputBlockedRef.current || engine.paused) return;
      if ((ev.target as HTMLElement)?.tagName === "INPUT") return;
      const k = ev.key.toLowerCase();
      if (MOVEMENT_KEYS.includes(k)) {
        movementKeys.current.add(k);
        if (k.startsWith("arrow")) ev.preventDefault();
        return;
      }
      engine.keys.add(k);
      if (k === "tab") {
        ev.preventDefault();
        if (!ev.repeat) toast(engine.cycleWeapon(), "info");
        return;
      }
      if (k === "v" && engine.car) {
        attackWithRivals(engine, true);
        return;
      }
      if (k === "e") {
        if (engine.breaking) setPinFeedback(engine.pickLock());
        else engine.interact();
      }
      if (k === "f" || k === " ") {
        if (!engine.car) attackHeld.current = true;
        attackWithRivals(engine);
      }
      if (k === "q") engine.useMeth();
      if (k === "g" && engine.car) engine.exitCar();
      if (k.startsWith("arrow") || k === " ") ev.preventDefault();
    };
    const up = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      if (k === "f" || k === " ") attackHeld.current = false;
      movementKeys.current.delete(k);
      engine.keys.delete(k);
    };
    const hidden = () => { if (document.hidden || !hostIsActive()) clearMovement(); };
    window.addEventListener(HOST_STATE_EVENT, hidden);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clearMovement);
    document.addEventListener("visibilitychange", hidden);

    return () => {
      clearInterval(hud);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clearMovement);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener(HOST_STATE_EVENT, hidden);
      clearMovement();
    };
  }, [session.id, session.token, toast]);

  // 3D renderer + main loop (recreated when graphics quality changes)
  useEffect(() => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    const overlayEl = overlayRef.current;
    const fx = fxRef.current;
    if (!engine || !canvas || !overlayEl || !fx) return;
    const renderedWorld = engine.world;
    let r3: Renderer3D;
    try {
      r3 = new Renderer3D(canvas, overlayEl, fx, engine, quality);
      r3.setCameraView(cameraViewRef.current);
    } catch (err) {
      console.error(err);
      toast("Your device couldn't start 3D graphics. Try Low quality.", "bad");
      return;
    }
    rendererRef.current = r3;
    const routeGuide = new RouteGuide(r3.scene);
    const eventRouteKey = { current: "" };
    const resize = () => r3.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    resize();
    window.addEventListener("resize", resize);
    let raf = 0;
    let last = performance.now();
    let lastHealth = engine.state.health;
    const loop = (t: number) => {
      if (!hostIsActive()) {
        gamepadIndex.current = null;
        controllerLooking.current = false;
        last = t;
        raf = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.max(0, Math.min(0.1, (t - last) / 1000));
      last = t;
      const vehicleId=engine.car?.id ?? null;
      if (activeVehicle.current !== vehicleId) {
        clearMovement();
        driveAssist.current.reset();
        activeVehicle.current=vehicleId;
        reverseRef.current=false;
        setReverse(false);
      }
      for (const key of MOVEMENT_KEYS) engine.keys.delete(key);
      const pad = readGamepad();
      const held = new Set<number>();
      if (pad) pad.buttons.forEach((button, index) => { if (button.pressed || button.value > 0.5) held.add(index); });
      const changedPad = (pad?.index ?? null) !== gamepadIndex.current;
      if (changedPad) { gamepadIndex.current = pad?.index ?? null; previousButtons.current = new Set(held); }
      const pressed = (index: number) => held.has(index) && !previousButtons.current.has(index);
      const binding = bindingsRef.current;
      let controllerMenu = false;
      if (pad && pressed(binding.menu) && !engine.saves.blocked && (menuOpenRef.current || (!inputBlockedRef.current && !engine.paused))) {
        clearMovement(); setMenuOpen(!menuOpenRef.current); controllerMenu = true;
      }
      controllerLooking.current = false;
      if (inputBlockedRef.current || engine.paused || engine.saves.blocked || controllerMenu) {
        clearMovement();
        engine.input = {x:0,y:0};
      } else {
        // Look input works in every orientation: a resting finger pins the
        // view, and focused arrow keys turn it at a steady rate.
        const lookX = pad ? deadzone(pad.axes[2] ?? 0) : 0;
        const lookY = pad ? deadzone(pad.axes[3] ?? 0) : 0;
        controllerLooking.current = Math.hypot(lookX, lookY) > 0.01;
        if (lookHeld.current || controllerLooking.current) r3.thirdPersonLook.hold();
        r3.thirdPersonLook.stick({ x: cameraStick.current.x + lookX, y: cameraStick.current.y + lookY },dt,controlsRef.current.camera);
        const keyboard = keyboardMovement(movementKeys.current);
        const screenInput = {
          x:stickInput.current.x + keyboard.x + (pad ? deadzone(pad.axes[0] ?? 0) : 0),
          y:stickInput.current.y + keyboard.y + (pad ? deadzone(pad.axes[1] ?? 0) : 0),
        };
        if (pad) {
          if (pressed(binding.interact)) {
            if (engine.breaking) setPinFeedback(engine.pickLock()); else engine.interact();
          }
          if (pressed(binding.exit) && engine.car) engine.exitCar();
          if (pressed(binding.use)) engine.useMeth();
          if (pressed(binding.cycle)) toast(engine.cycleWeapon(), "info");
          if (pressed(binding.map)) { clearMovement(); setMapOpen(true); }
          if (held.has(binding.attack) && engine.attackCd <= 0) attackWithRivals(engine, !!engine.car);
        }
        const car = engine.car;
        if (car) {
          walking.current.reset();
          engine.input={x:0,y:0};
          // Raw thumb and pedal state is shaped into smooth, speed-aware
          // vehicle input before the engine journals it.
          engine.vehicleControls=driveAssist.current.update({
            steer:pedalSteering(screenInput.x,controlsRef.current.driving),
            gas:pedals.current.gas || keyboard.y<0 || held.has(binding.gas),
            brake:pedals.current.brake || keyboard.y>0 || held.has(binding.brake),
          },car.speed,CAR_MODELS[car.model].maxSpeed,dt);
          if (driveAssist.current.reverse !== reverseRef.current) {
            reverseRef.current=driveAssist.current.reverse;
            setReverse(reverseRef.current);
          }
        } else {
          engine.vehicleControls=null;
          // The stick is always read against the view on screen.
          engine.input=walking.current.update(screenInput,r3.movementHeading,dt);
        }
      }
      previousButtons.current = held;
      if (!engine.saves.blocked) {
        engine.update(dt);
        if (attackHeld.current && !engine.car && !engine.paused && !inputBlockedRef.current && engine.attackCd <= 0) {
          attackWithRivals(engine);
        }
      }
      if (engine.world !== renderedWorld) {
        setWorldRevision(v => v + 1);
        return;
      }
      const wasNavigating = engine.navigation.active;
      engine.navigation.update(engine.world, { x: engine.x, y: engine.y }, engine.time);
      if (wasNavigating && engine.navigation.arrived) toast(`You’ve reached ${engine.navigation.label === "Home" ? "Casper’s" : engine.navigation.label}.`, "good");
      routeGuide.update(engine);
      syncEventWaypoint(engine, eventRouteKey);
      const siren = engine.state.stars > 0 ? engine.cars.reduce((level, car) => {
        if (!car.police || car.mode !== "chase") return level;
        return Math.max(level, 1 - Math.hypot(car.x - engine.x, car.y - engine.y) / 700);
      }, 0) : 0;
      sound.current?.update({
        x: engine.x, y: engine.y,
        paused: engine.paused || inputBlockedRef.current || engine.saves.blocked || Boolean(engine.heist),
        vehicle: engine.car ? engine.car.model === "bicycle" ? "bicycle" : "car" : null,
        speed: engine.car?.speed ?? 0, siren,
        alarm: Boolean(engine.car && engine.car.alarmUntil > engine.time),
        health: engine.state.health, swing: engine.swing,
      });
      if (!engine.paused && !inputBlockedRef.current) {
        for (const event of engine.fx) {
          if (Math.hypot(event.x - engine.x, event.y - engine.y) > 320) continue;
          if (event.kind === "boom" || event.kind === "glass") sound.current?.play(event.kind);
          else if (event.kind === "spark") sound.current?.play("crash");
        }
      }
      r3.render(dt);
      const anchor = r3.playerHealthAnchor();
      const healthEl = healthRef.current;
      if (healthEl) {
        healthEl.style.display = anchor && !engine.heist ? "" : "none";
        if (anchor) healthEl.style.transform = `translate3d(${anchor[0]}px,${anchor[1]}px,0) translateX(-50%)`;
      }
      const energyEl = energyRef.current;
      if (energyEl) {
        energyEl.style.display = anchor && !engine.heist ? "" : "none";
        // Stacked to the right of the HP bar so both float beside the player.
        if (anchor) energyEl.style.transform = `translate3d(${anchor[0] - 26}px,${anchor[1] + 12}px,0) translateX(-50%)`;
      }
      if (engine.state.health < lastHealth - 4) navigator.vibrate?.(60);
      lastHealth = engine.state.health;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      routeGuide.dispose();
      r3.dispose();
      rendererRef.current = null;
      if (healthRef.current) healthRef.current.style.display = "none";
      if (energyRef.current) energyRef.current.style.display = "none";
    };
  }, [quality, session.id, session.token, toast, worldRevision]);

  // sync loop
  useEffect(() => {
    syncNow();
    const iv = setInterval(syncNow, 1000);
    const flush = () => {
      const e = engineRef.current;
      if (!e) return;
      e.saves.flush();
    };
    const resume = (ev: PageTransitionEvent) => { if (ev.persisted) window.location.reload(); };
    const disconnected = () => { setOffline(true); };
    // A temporary background transition retains this writer. Beacon flush is
    // reserved for page destruction: it intentionally blocks an unknown revision.
    // Normal sync tracks the acknowledgement even if the OS delays the response.
    const hostState = () => { void syncNow(); };
    const connected = () => { setOffline(false); void syncNow(); };
    setOffline(!navigator.onLine);
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", connected);
    window.addEventListener("pagehide", flush);
    window.addEventListener(HOST_STATE_EVENT, hostState);
    window.addEventListener("pageshow", resume);
    return () => {
      clearInterval(iv);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener(HOST_STATE_EVENT, hostState);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", connected);
    };
  }, [syncNow, session.token]);

  const engine = engineRef.current;
  const s = engine?.state;

  // joystick
  const onStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inputBlockedRef.current || engineRef.current?.paused || engineRef.current?.saves.blocked ||
        stickPointer.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    // Android Chrome/WebView otherwise interprets a horizontal thumb drag as
    // page panning and cancels pointer input before the player can turn.
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointer.current = {id:e.pointerId,ox:e.clientX,oy:e.clientY};
    setStick({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 });
  };
  const onStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = stickPointer.current;
    if (!origin || origin.id !== e.pointerId || !engineRef.current || inputBlockedRef.current) return;
    e.preventDefault();
    const inVehicle = Boolean(engineRef.current.car);
    const axis = movementStickAxis(inVehicle);
    const travelOf = (x: number, y: number) => axis === "horizontal" ? Math.abs(x) : Math.hypot(x, y);
    let dx = e.clientX - origin.ox;
    let dy = e.clientY - origin.oy;
    // The stick follows a thumb that runs past its rim, so changing direction
    // never means dragging all the way back across the stick first.
    const travel = travelOf(dx, dy);
    const leash = STICK_RADIUS * 1.3;
    if (travel > leash) {
      const pull = (travel - leash) / travel;
      origin.ox += dx * pull;
      if (axis !== "horizontal") origin.oy += dy * pull;
      dx = e.clientX - origin.ox;
      dy = e.clientY - origin.oy;
    }
    // A resting thumb is not a command.
    stickInput.current = travelOf(dx, dy) < 5 ? {x:0,y:0}
      : joystickInput(dx, dy, inVehicle ? 100 : controls.movement, axis);
    setStick({ox:origin.ox,oy:origin.oy,...joystickKnob(dx,dy,axis)});
  };
  const onStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointer.current?.id !== e.pointerId) return;
    stickPointer.current = null;
    // Releasing the stick lets the character ease to a stop on its own.
    stickInput.current = {x:0,y:0};
    setStick(null);
  };

  const label = engine?.actionLabel() ?? "";
  const trashRefilling = engine?.target?.type === "trash"
    && engine.trashCooldownRemaining(engine.target.bin) > 0;

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-black touch-none">
      <canvas key={quality} ref={canvasRef} aria-label="Game world. Use the left joystick to move in any direction. Drag open space on the right half to look around; the camera follows you when you let go."
        className="absolute inset-0 block h-full w-full touch-none" />
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      <div ref={fxRef} className="pointer-events-none absolute inset-0" />
      {s && <div data-testid="player-health" role="progressbar" aria-label="Health and energy"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.health)}
        className="pointer-events-none absolute left-0 top-0 z-10 inline-flex w-20 flex-col">
        <div ref={healthRef} style={{display:"none"}} className="absolute left-0 top-0 w-20">
          <div className="mb-0.5 text-center text-[9px] font-bold leading-none text-white [text-shadow:0_1px_3px_#000]">
            HP {Math.round(s.health)}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full border border-black/70 bg-black/70 shadow">
            <div className={`h-full transition-[width] ${s.health<25 ? "bg-red-500" : "bg-emerald-400"}`}
              style={{width:`${Math.max(0,Math.min(100,s.health))}%`}} />
          </div>
        </div>
        {/* Energy sits vertically to the right of the player, matching the HP bar. */}
        <div ref={energyRef} style={{display:"none"}} className="absolute left-0 top-0 w-20">
          <div className={`mb-0.5 text-center text-[9px] font-bold leading-none [text-shadow:0_1px_3px_#000] ${s.tweak<15 ? "animate-pulse text-red-300" : s.tweak<60 ? "text-amber-200" : "text-cyan-200"}`}>
            ⚡ {Math.round(Math.max(0, Math.min(100, s.tweak)))}
          </div>
          <div className={`h-1.5 overflow-hidden rounded-full border border-black/70 bg-black/70 shadow ${s.tweak<15 ? "animate-pulse" : ""}`}>
            <div className={`h-full transition-[width] ${s.tweak<15 ? "bg-red-500" : s.tweak<60 ? "bg-amber-400" : "bg-cyan-300"}`}
              style={{width:`${Math.max(0,Math.min(100,s.tweak))}%`}} />
          </div>
          {s.tweak<15 && <div className="mt-0.5 animate-pulse text-center text-[9px] font-black leading-none text-red-300 [text-shadow:0_1px_3px_#000]">LOW</div>}
        </div>
      </div>}

      {/* Top HUD */}
      {engine && <GameHud engine={engine} playerName={session.name} saveStatus={saveStatus}
        offline={offline} loggingOut={loggingOut} miniRef={miniRef} mapOpen={mapOpen}
        onMapOpen={() => {clearMovement();setMapOpen(true);}}
        miniZoom={miniZoom} onMiniZoom={value => {miniZoomRef.current=value;setMiniZoom(value);}}
        onInventory={() => {clearMovement();setPanel("stash");}}
        seasonText={seasonLabel(season.season)} wipeText={`wipe in ${formatCountdown(season.wipeAt-Date.now())}`}
        timeText={rendererRef.current?.timeText ?? ""} isNight={rendererRef.current?.isNight ?? false}
        viewHeading={rendererRef.current?.thirdPersonLook.heading ?? 0}
        online={online} onLogout={() => {void logoutSafely();}} />}

      {/* Menu */}
      {engine && <InteractiveTutorialHud engine={engine} menuOpen={menuOpen} review={trainingReview}
        onClose={() => setTrainingReview(false)}
        cameraYaw={() => rendererRef.current?.thirdPersonLook.heading ?? 0}
        cameraActive={() => lookHeld.current || controllerLooking.current} />}
      <GameMenu open={menuOpen} onOpenChange={(open) => {
        if (open && inputBlockedRef.current) return;
        clearMovement();
        setMenuOpen(open);
      }} items={[
        {id:"friends",label:"Friends",onSelect:()=>setPanel("friends")},
        {id:"crews",label:"Street Crews",onSelect:()=>setPanel("crews")},
        {id:"rivals",label:"Street Rivals",onSelect:()=>setPanel("rivals")},
        {id:"training",label:"Review street training",onSelect:()=>setTrainingReview(true)},
        {id:"wardrobe",label:"Customize character",onSelect:()=>setWardrobe(true)},
        {id:"graphics",label:"Graphics quality",detail:`Current: ${quality.toUpperCase()} (${quality === "high" ? "HD PBR + bloom + 2K shadows" : quality === "medium" ? "PBR + soft shadows · mobile" : "Fast · battery saver"}) · tap to change`,onSelect:cycleQuality},
        {id:"camera",label:"Camera view",detail:`Current: ${cameraView === "first" ? "First person" : "Third person"} · tap to switch`,onSelect:toggleCameraView},
        {id:"controls",label:"Controls & button mapping",onSelect:()=>setControlsOpen(true)},
        {id:"audio",label:"Audio settings",onSelect:()=>setAudioOpen(true)},
        {id:"home",label:"Route home",detail:engine?.navigation.active ? "Navigation is active" : "Find the route to your home",onSelect:routeHome},
        {id:"missions",label:"Missions",onSelect:()=>setPanel("missions")},
        {id:"customizer",label:"Customize vehicle",detail:engine?.nearbyModShop() && engine?.nearbyCustomizableCar() ? "Ready in the mechanic bay" : "Visit a 🔧 Mechanic shop or Garage",onSelect:()=>{
          if (!engine?.nearbyModShop()) { toast("Pull up to a 🔧 Mechanic shop, Casper's, or an owned Garage first.", "info"); return; }
          if (!engine?.nearbyCustomizableCar()) { toast("Bring a car or bicycle to the shop, or open My properties to mod a stored car.", "info"); return; }
          setCustomizerOpen(true);
        }},
        {id:"skills",label:"Skills",onSelect:()=>setPanel("skills")},
        {id:"stash",label:"Inventory & Weapons",onSelect:()=>setPanel("stash")},
        {id:"properties",label:"My properties",onSelect:()=>setPanel("properties")},
        {id:"leaderboard",label:"Leaderboard",onSelect:()=>setPanel("leaderboard")},
        {id:"help",label:"Help",onSelect:()=>setPanel("help")},
        {id:"logout",label:"Log out",onSelect:()=>{void logoutSafely();}},
      ]} />

      {/* Toasts */}
      {controlsOpen && <ControlSettings value={controls} bindings={gamepadBindings} onBindingsChange={value => {
        const next = sanitizeGamepadBindings(value); setGamepadBindings(next);
        try { localStorage.setItem(GAMEPAD_STORAGE_KEY, JSON.stringify(next)); } catch { toast("Could not save controller mapping on this device.", "bad"); }
      }} onClose={closeControls} onChange={value => {
        const next = sanitizeControls(value);
        setControls(next);
        try { localStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(next)); }
        catch { toast("Could not save control settings on this device.", "bad"); }
      }} />}
      <div className="pointer-events-none absolute left-1/2 top-[38%] flex w-[90%] max-w-md -translate-x-1/2 flex-col items-center gap-1">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-lg px-3 py-1.5 text-center text-sm font-bold shadow-lg ${
              t.kind === "good" ? "bg-green-600/90" : t.kind === "bad" ? "bg-red-700/90" : "bg-zinc-800/90"
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>

      {/* Joystick */}
      <div
        key={portraitControls ? "portrait-stick" : "landscape-stick"}
        data-testid="movement-joystick"
        className="absolute bottom-0 left-0 h-[45%] w-1/2 touch-none select-none"
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
        onLostPointerCapture={onStickUp}
      >
        {stick ? (
          <div className="pointer-events-none fixed" style={{ left: stick.ox - 55, top: stick.oy - 55 }}>
            <div className="h-[110px] w-[110px] rounded-full border-2 border-white/40 bg-white/10" />
            <div
              className="absolute h-12 w-12 rounded-full bg-white/70"
              style={{ left: 31 + stick.dx, top: 31 + stick.dy }}
            />
          </div>
        ) : (
          <div className="pointer-events-none absolute bottom-8 left-8 flex h-[110px] w-[110px] items-center justify-center rounded-full border-2 border-white/20 bg-white/5 text-[10px] text-white/40">
            {engine?.car ? "STEER" : "MOVE"}
          </div>
        )}
      </div>
      <CameraJoystick disabled={inputBlockedRef.current || Boolean(engine?.paused) || Boolean(engine?.saves.blocked)}
        onChange={input => {cameraStick.current=input;}}
        onHoldChange={held => {lookHeld.current=held;}}
        onLook={(dx,dy) => {
          const gain = cameraDragGain(controlsRef.current.camera);
          rendererRef.current?.thirdPersonLook.drag(dx*gain,dy*gain);
        }} />
      {engine?.car && <DrivingPedals
        onGasChange={(pressed) => {pedals.current.gas=pressed;}}
        onBrakeChange={(pressed) => {pedals.current.brake=pressed;}}
        reverse={reverse}
        disabled={inputBlockedRef.current || engine.paused || engine.saves.blocked}
      />}

      {engine && <EventBanner engine={engine} />}

      {/* Car HUD + hotwire */}
      {engine?.car && (
        <div className="pointer-events-none absolute bottom-[calc(10rem+env(safe-area-inset-bottom))] left-2 w-48 rounded-xl bg-black/65 px-3 py-2 text-center backdrop-blur">
          <div className="flex items-baseline justify-between text-xs font-bold">
            <span className="truncate">{CAR_MODELS[engine.car.model].name}</span>
            <span className="text-lg font-black tabular-nums text-yellow-300">
              {Math.round(Math.abs(engine.car.speed) * 0.22)}
              <span className="ml-0.5 text-[10px] text-zinc-400">MPH</span>
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/15">
            <div
              className={`h-full ${engine.car.fireAt > 0 ? "animate-pulse bg-orange-500" : engine.car.hp / engine.car.maxHp < 0.3 ? "bg-red-500" : "bg-emerald-400"}`}
              style={{ width: `${Math.max(2, (engine.car.hp / engine.car.maxHp) * 100)}%` }}
            />
          </div>
          <div className="mt-0.5 text-[10px] text-zinc-400">
            {engine.car.fireAt > 0 ? "🔥 ON FIRE — BAIL OUT!" : `Chop value ~$${engine.chopValue(engine.car)} at a 💰 Pawn & Chop`}
          </div>
          {engine.nearbyModShop() && (
            <button
              type="button"
              onPointerDown={(ev) => {
                ev.stopPropagation();
                clearMovement();
                setCustomizerOpen(true);
              }}
              className="pointer-events-auto mt-1.5 w-full rounded-lg bg-cyan-300 py-1 text-[11px] font-black text-zinc-950 shadow active:scale-95"
            >
              🛠️ Mechanic Bay
            </button>
          )}
        </div>
      )}
      {engine?.breaking && (
        <div className="pointer-events-auto absolute left-1/2 top-[26%] z-30 w-72 max-w-[90vw] -translate-x-1/2 rounded-xl border border-red-300/30 bg-black/90 p-4 text-center shadow-xl">
          <div className="text-sm font-black text-red-300">🔓 PICK THE LOCK</div>
          <div className="mt-1 text-xs text-zinc-300">{engine.breaking.b.name} · Stay still. Police can still find you.</div>
          <div className="relative mt-3 h-4 overflow-hidden rounded-full bg-zinc-700" aria-label="Lockpick timing meter">
            <div className="absolute inset-y-0 left-[32%] w-[36%] bg-emerald-500/70" />
            <div className="absolute inset-y-0 w-1 bg-white" style={{ left: `${engine.lockpickPosition() * 100}%` }} />
          </div>
          <div className="mt-2 text-xs font-bold text-white">Pins {engine.breaking.pins ?? 0} / {engine.breaking.required ?? 3} · {Math.max(0, engine.breaking.need - engine.breaking.t).toFixed(1)}s minimum</div>
          <button type="button" onPointerDown={(event) => {
            event.stopPropagation();
            setPinFeedback(engine.pickLock());
          }} onClick={(event) => {
            // Keyboard activation has no preceding pointer event.
            if (event.detail === 0) setPinFeedback(engine.pickLock());
          }} className="mt-3 min-h-11 w-full rounded-xl bg-yellow-300 font-black text-zinc-950">Set pin in green zone (E)</button>
          <p role="status" aria-live="polite" className="mt-2 min-h-5 text-xs font-bold text-yellow-200">{pinFeedback || "Press when the white marker is in green."}</p>
          <p className="mt-1 text-[10px] text-zinc-400">A slip can alert a neighbor. Move away to cancel.</p>
        </div>
      )}
      {engine?.hotwire && (
        <div className="pointer-events-none absolute left-1/2 top-[30%] w-56 -translate-x-1/2 rounded-xl bg-black/70 p-3 text-center backdrop-blur">
          <div className="text-sm font-black text-yellow-300">{engine.hotwire.tool.includes("keys") ? "UNLOCKING…" : "HOTWIRING…"}</div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-white/15">
            <div className="h-full bg-yellow-300 transition-[width] duration-150" style={{ width: `${Math.min(100, (engine.hotwire.t / engine.hotwire.need) * 100)}%` }} />
          </div>
          <div className="mt-1 text-[10px] text-zinc-400">{engine.hotwire.tool} · Don&apos;t move!</div>
        </div>
      )}

      {/* Action buttons */}
      <div className={`safe-bottom absolute right-4 z-20 flex flex-col items-end gap-2.5 ${engine?.car ? "bottom-40 [@media(max-height:499px)]:bottom-3 [@media(max-height:499px)]:right-48" : "bottom-6"}`}>
        {label && (
          <button
            onPointerDown={() => {
              const e = engineRef.current;
              if (!e) return;
              e.interact();
            }}
            title={trashRefilling ? "Refills during active play. Pausing the game pauses the refill timer." : undefined}
            className="rounded-full bg-yellow-300 px-5 py-3 text-sm font-black text-zinc-900 shadow-lg ring-4 ring-yellow-300/30 active:scale-95"
          >
            {trashRefilling ? (
              <>
                <span className="block text-xs">Picked clean</span>
                <span role="timer" aria-live="off" className="block whitespace-nowrap tabular-nums">{label}</span>
              </>
            ) : (
              <>{label} <span className="hidden opacity-60 sm:inline">[E]</span></>
            )}
          </button>
        )}
        {engine?.car && (engine.target?.type === "chop" || engine.target?.type === "garage") && (
          <button
            onPointerDown={() => engineRef.current?.exitCar()}
            className="rounded-full bg-zinc-800/90 px-4 py-2 text-xs font-black ring-1 ring-white/20 active:scale-95"
          >
            {engine.car.model === "bicycle" ? "Dismount bicycle" : "Exit Car"} <span className="hidden opacity-60 sm:inline">[G]</span>
          </button>
        )}
        {engine && !engine.car && engine.state.weapons.length > 1 && (
          <button
            type="button"
            aria-label="Switch weapon"
            onPointerDown={() => {
              const e = engineRef.current;
              if (e) toast(e.cycleWeapon(), "info");
            }}
            className="flex items-center gap-1.5 rounded-full border border-white/20 bg-zinc-900/90 px-3 py-1.5 text-xs font-black text-zinc-100 shadow backdrop-blur active:scale-95"
          >
            <span>{WEAPONS[engine.state.equippedWeapon].emoji}</span>
            <span>{WEAPONS[engine.state.equippedWeapon].shortName}</span>
            {WEAPONS[engine.state.equippedWeapon].kind === "ranged" && (
              <span className="rounded bg-yellow-300/20 px-1.5 text-[10px] text-yellow-300">
                {engine.state.ammo}
              </span>
            )}
            <span className="text-[10px] text-zinc-400">↻</span>
          </button>
        )}
        <div className="flex items-end gap-3">
          {engine?.car && WEAPONS[engine.state.equippedWeapon]?.kind === "ranged" && WEAPONS[engine.state.equippedWeapon]?.oneHanded && (
            <button
              type="button"
              onPointerDown={() => {
                const e = engineRef.current;
                if (!e) return;
                attackWithRivals(e, true);
              }}
              className="flex h-16 w-16 flex-col items-center justify-center rounded-full bg-amber-500/95 text-[10px] font-black text-zinc-950 shadow-lg active:scale-90"
            >
              <span className="text-xl">{WEAPONS[engine.state.equippedWeapon].emoji}</span>
              <span>SHOT·{engine.state.ammo}</span>
            </button>
          )}
          <button
            onPointerDown={() => engineRef.current?.useMeth()}
            className="flex h-16 w-16 flex-col items-center justify-center rounded-full bg-sky-500/90 text-xs font-black shadow-lg active:scale-90"
          >
            <span className="text-xl">⚡</span>
            {engine && engine.state.meth + engine.state.product > 0 ? `HIT ×${engine.state.meth + engine.state.product}` : "HIT"}
          </button>
          <button
            onPointerDown={(ev) => {
              ev.currentTarget.setPointerCapture?.(ev.pointerId);
              const e = engineRef.current;
              if (!e) return;
              if (!e.car) attackHeld.current = true;
              attackWithRivals(e);
            }}
            onPointerUp={() => { attackHeld.current = false; }}
            onPointerCancel={() => { attackHeld.current = false; }}
            onLostPointerCapture={() => { attackHeld.current = false; }}
            className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-red-600/90 text-xs font-black shadow-lg active:scale-90"
          >
            <span className="text-2xl">
              {engine?.car ? "📯" : WEAPONS[engine?.state.equippedWeapon ?? "fists"].emoji}
            </span>
            <span>
              {engine?.car?.model === "bicycle"
                ? "BELL"
                : engine?.car
                ? "HONK"
                : WEAPONS[engine?.state.equippedWeapon ?? "fists"].actionLabel}
            </span>
            {engine && !engine.car && WEAPONS[engine.state.equippedWeapon].kind === "ranged" && (
              <span className="text-[9px] text-yellow-200">{engine.state.ammo} RDS</span>
            )}
          </button>
        </div>
      </div>

      {customizerOpen && engine && (
        <div className="absolute inset-0 z-40 bg-zinc-950">
          <VehicleCustomizer
            engine={engine}
            targetId="active"
            toast={toast}
            sync={syncNow}
            onClose={() => setCustomizerOpen(false)}
          />
        </div>
      )}

      {mapOpen && engine && <CityMap engine={engine} onClose={closeMap} onHome={routeHome}
        onProperties={() => { setMapOpen(false); setPanel("properties"); }} />}
      {modal && engine && modal.type === "dealer" && (
        <DealerModal engine={engine} dealer={modal.dealer} onClose={() => setModal(null)} toast={toast} />
      )}
      {modal && engine && modal.type === "building" && (
        <BuildingModal
          engine={engine}
          building={modal.building}
          token={session.token}
          onClose={() => setModal(null)}
          onOpenCustomizer={() => { setModal(null); setCustomizerOpen(true); }}
          onEnterHouse={(b) => { setModal(null); setHouseInterior(b); }}
          toast={toast}
          sync={syncNow}
        />
      )}
      {panel && engine && (
        <PanelModal
          kind={panel}
          engine={engine}
          token={session.token}
          myName={session.name}
          onClose={() => setPanel(null)}
          toast={toast}
          sync={syncNow}
          onLogout={() => { void logoutSafely(); }}
          onTutorial={() => { setPanel(null); setTutorialReplay(0); }}
          session={session}
          onSessionChange={onSessionChange}
          openWardrobe={() => {
            setPanel(null);
            setWardrobe(true);
          }}
        />
      )}

      {wardrobe && engine && (
        <div className="absolute inset-0 z-[60]">
          <CharacterCreator
            initial={engine.look}
            name={session.name}
            onBack={() => setWardrobe(false)}
            doneLabel="SAVE LOOK"
            busy={savingLook}
            onDone={async (look) => {
              setSavingLook(true);
              try {
                const r = await fetch("/api/profile", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ token: session.token, look }),
                });
                if (!r.ok) throw new Error();
                engine.look = look;
                onSessionChange({ ...sessionRef.current, look, hasLook: true });
                toast("👕 Fresh fit. Lookin' crispy.", "good");
                setWardrobe(false);
              } catch {
                toast("Couldn't save your look. Try again.", "bad");
              } finally {
                setSavingLook(false);
              }
            }}
          />
        </div>
      )}
      {tutorialReplay !== null && <Tutorial step={tutorialReplay} busy={false} error="" onAdvance={() => {
        setTutorialReplay(tutorialReplay + 1 < TUTORIAL_LENGTH ? tutorialReplay + 1 : null);
      }} />}
      {houseInterior && engine && <HouseInterior engine={engine} building={houseInterior} onClose={closeHouseInterior} toast={toast} />}
      {heist && engine && (
        <Interior
          engine={engine}
          heist={heist}
          toast={toast}
          onExit={(timedOut) => {
            const msg = engine.endHeist(timedOut);
            setHeist(null);
            toast(msg, timedOut ? "bad" : "good");
            syncNow();
          }}
        />
      )}
      {overlay && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 p-6">
          <div className="max-w-sm text-center">
            <h2 className="text-5xl font-black text-red-500 drop-shadow-[0_3px_0_#000]">{overlay.title}</h2>
            <p className="mt-4 text-zinc-200">{overlay.msg}</p>
            <button
              onClick={() => overlay.reload ? window.location.reload() : setOverlay(null)}
              className="mt-6 rounded-xl bg-yellow-300 px-8 py-3 font-black text-zinc-900 active:scale-95"
            >
              {overlay.reload ? "RELOAD LATEST SAVE" : "CONTINUE"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
