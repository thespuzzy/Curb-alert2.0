import type { Engine } from "./engine";
import { STREET_EVENT_DEFS, rollStreetEvent, flashDropSpot, eventSpotNear, eventGates, FLASH_DROP_ITEMS, GATE_RADIUS, PICKUP_RADIUS, SPEED_TRAP_MIN, MUGGER_HP, type StreetEvent } from "./random-events";
import { gameMath as Math, gameUuid } from "./simulation-random";

export function trackStreetEvent(e: Engine) {
  const event = e.streetEvent;
  if (!event) return;
  const target = event.gates[event.gateIndex] ?? event;
  e.navigation.start(e.world, e, target, `Street event: ${event.title}`, 40);
}

export function tickStreetEvents(e: Engine, dt: number) {
  const finish = (won: boolean) => {
    const event = e.streetEvent!;
    if (event.curbId) e.curbs = e.curbs.filter(c => c.id !== event.curbId);
    if (event.npcId !== null) e.npcs = e.npcs.filter(n => n.id !== event.npcId);
    e.streetEventKind = event.kind;
    e.streetEventCd = STREET_EVENT_DEFS[event.kind].cooldown + Math.random() * 95;
    // Leave breathing room before a world event can pop right after a street event.
    if (e.nextEventAt < e.time + 90) e.nextEventAt = e.time + 90;
    e.streetEvent = null;
    if (e.navigation.label.startsWith("Street event:")) e.navigation.cancel();
    if (won) {
      e.state.cash += event.reward; e.state.xp += 20;
      e.cb.toast(`${event.title} complete! +$${event.reward} · +20 XP`, "good");
    } else e.cb.toast(`${event.title} expired.`, "info");
  };
  if (!e.streetEvent) {
    if (e.inTutorial || e.worldEvent) return;
    e.streetEventCd = Math.max(0, e.streetEventCd - dt);
    if (e.streetEventCd || e.heist || e.breaking || e.hotwire) return;
    const kind = rollStreetEvent(Math.random, e.streetEventKind), def = STREET_EVENT_DEFS[kind];
    const event: StreetEvent = {
      id: gameUuid(), kind, title: def.title, desc: def.desc, x: e.x, y: e.y,
      startedAt: e.time, expiresAt: e.time + def.duration, reward: def.reward,
      done: false, gates: [], gateIndex: 0, npcId: null, dealerId: null, curbId: null,
    };
    if (kind === "curb_flash") {
      Object.assign(event, flashDropSpot(e.world, e.x, e.y));
      event.curbId = `flash-${event.id}`;
      e.curbs.push({ id: event.curbId, x: event.x, y: event.y, charity: false, items: FLASH_DROP_ITEMS.filter(k => k !== "cash") });
    } else if (kind === "street_race" || kind === "police_checkpoint") {
      event.gates = eventGates(e.x, e.y, kind === "street_race" ? 3 : 2);
      Object.assign(event, event.gates[0]);
    } else if (kind === "dealer_flash") {
      const d = e.world.dealers[Math.floor(Math.random() * e.world.dealers.length)];
      event.x = d.x; event.y = d.y; event.dealerId = d.id;
    } else {
      Object.assign(event, eventSpotNear(e.x, e.y, 0, 2));
      if (kind === "mugging") {
        event.npcId = e.nextId++;
        e.npcs.push({ id: event.npcId, kind: "ped", x: event.x, y: event.y, dir: 0, hp: MUGGER_HP,
          color: "#b91c1c", skin: "#8d5524", mode: "chase", timer: 2, deadAt: 0, atkCd: 0.5, robbed: true });
      }
    }
    // The HUD shows the event name up top and routes a minimap waypoint; no pop-up.
    e.streetEvent = event;
    return;
  }
  const event = e.streetEvent;
  if (e.time >= event.expiresAt) { finish(false); return; }
  const near = (x: number, y: number, r: number) => Math.hypot(e.x - x, e.y - y) <= r;
  if (event.kind === "curb_flash") {
    if (event.curbId && e.curbTaken.has(event.curbId)) finish(true);
  } else if (event.kind === "lost_wallet") {
    if (near(event.x, event.y, PICKUP_RADIUS)) finish(true);
  } else if (event.kind === "dealer_flash") {
    if (near(event.x, event.y, 60)) { e.state.meth++; finish(true); }
  } else if (event.kind === "mugging") {
    const npc = e.npcs.find(n => n.id === event.npcId);
    // Despawning is not proof of a takedown.
    if (npc?.mode === "dead") finish(true);
    else if (!npc) finish(false);
  } else {
    const gate = event.gates[event.gateIndex];
    if (gate && e.car && near(gate.x, gate.y, GATE_RADIUS) &&
        (event.kind !== "police_checkpoint" || Math.abs(e.car.speed) >= SPEED_TRAP_MIN)) {
      event.gateIndex++;
      if (event.gateIndex >= event.gates.length) finish(true);
      else {
        e.float(`Gate ${event.gateIndex}/${event.gates.length}`, "#67e8f9");
        if (e.navigation.label.startsWith("Street event:")) trackStreetEvent(e);
      }
    }
  }
}
