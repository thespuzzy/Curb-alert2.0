import { WORLD_EVENT_INFO, type Engine } from "@/lib/game/engine";

const STREET_LABEL = "Street event:";
const WORLD_LABEL = "Event:";

/** The current event's waypoint target, or null when nothing is worth routing to. */
function eventTarget(e: Engine) {
  const s = e.streetEvent;
  if (s) {
    const point = s.gates[s.gateIndex] ?? s;
    return { key: `s:${s.id}:${s.gateIndex}`, point, label: `${STREET_LABEL} ${s.title}`, radius: 40 };
  }
  const w = e.worldEvent;
  if (w && w.kind !== "crackdown") return { key: `w:${w.id}`, point: { x: w.x, y: w.y }, label: `${WORLD_LABEL} ${WORLD_EVENT_INFO[w.kind].title}`, radius: 30 };
  return null;
}

const isEventRoute = (label: string) => label.startsWith(STREET_LABEL) || label.startsWith(WORLD_LABEL);

/**
 * Puts a minimap waypoint on each new event (and each new race gate) automatically.
 * A mission or home route the player chose is left alone; the event still shows as a marker.
 */
export function syncEventWaypoint(e: Engine, last: { current: string }) {
  const target = eventTarget(e);
  const nav = e.navigation;
  if (!target) {
    if (last.current && nav.active && isEventRoute(nav.label)) nav.cancel();
    last.current = "";
    return;
  }
  if (target.key === last.current) return;
  last.current = target.key;
  if (nav.active && !isEventRoute(nav.label)) return;
  nav.start(e.world, e, target.point, target.label, target.radius);
}

/** Small top-of-screen event name with its countdown. No buttons, nothing to dismiss. */
export function EventBanner({ engine }: { engine: Engine }) {
  const s = engine.streetEvent, w = engine.worldEvent;
  if (!s && !w) return null;
  const crackdown = !s && w?.kind === "crackdown";
  const title = s ? s.title : `${WORLD_EVENT_INFO[w!.kind].emoji} ${WORLD_EVENT_INFO[w!.kind].title}`;
  const left = Math.max(0, Math.ceil((s ? s.expiresAt : w!.endsAt) - engine.time));
  const gate = s?.gates.length ? ` · Gate ${s.gateIndex + 1}/${s.gates.length}` : "";
  return (
    <div
      role="status"
      className={`pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top)+5.5rem)] z-20 flex max-w-[60vw] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border bg-black/70 px-3 py-1 text-[11px] font-black uppercase tracking-wide shadow backdrop-blur ${crackdown ? "border-red-400/50 text-red-200" : "border-cyan-300/40 text-cyan-100"}`}
    >
      <span className="truncate">{title}</span>
      <span className="tabular-nums font-bold text-zinc-300">{left}s{gate}</span>
    </div>
  );
}
