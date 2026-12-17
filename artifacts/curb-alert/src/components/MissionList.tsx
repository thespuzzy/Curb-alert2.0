"use client";

import { useEffect, useState } from "react";
import { Engine } from "@/lib/game/engine";
import { DISTRICTS, type DistrictId } from "@/lib/game/world";
import { MISSIONS, missionUnlocked } from "@/lib/game/types";

type MissionControls = {
  activeMissionId: string | null;
  selectMission: (id: string) => boolean;
  cancelMission: () => void;
  missionInstruction: () => string;
};

const DISTRICT_ORDER: DistrictId[] = ["skidrow", "downtown", "eastside", "industrial", "pinewood", "maple", "uptown"];

export default function MissionList({ engine, onClose }: { engine: Engine; onClose: () => void }) {
  const [, setRevision] = useState(0);
  const missionEngine = engine as Engine & MissionControls;
  const state = engine.state;

  useEffect(() => {
    const timer = window.setInterval(() => setRevision((revision) => revision + 1), 500);
    return () => window.clearInterval(timer);
  }, []);

  const activeMissionId = missionEngine.activeMissionId;
  const instruction = activeMissionId ? missionEngine.missionInstruction() : "";

  return (
    <div className="space-y-3 text-zinc-100">
      <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-3">
        <p className="text-xs leading-relaxed text-zinc-300">
          Jobs are tied to their neighborhood or a specific dealer. Progress counts automatically; track one for guidance and turn its waypoint on or off. Some objectives use a neighborhood waypoint rather than an exact target.
        </p>
        {activeMissionId && (
          <div className="mt-3 rounded-lg border border-sky-300/30 bg-black/30 p-3" aria-live="polite">
            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-sky-300">
              <span className="h-2 w-2 rounded-full bg-sky-300" />
              Currently tracking
            </div>
            <p className="mt-1 font-bold text-white">
              {MISSIONS.find((mission) => mission.id === activeMissionId)?.title ?? "Mission"}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-zinc-300">{instruction || "Keep moving—the next step will appear here."}</p>
            <button
              type="button"
              aria-pressed={engine.missionWaypointEnabled}
              onClick={() => {
                engine.setMissionWaypoint(!engine.missionWaypointEnabled);
                setRevision((revision) => revision + 1);
              }}
              className="mt-3 min-h-11 w-full rounded-xl border border-sky-300/30 bg-sky-400/10 px-3 py-2 text-sm font-black text-sky-100"
            >
              {engine.missionWaypointEnabled ? "Waypoint: On" : "Waypoint: Off"}
            </button>
            <button
              type="button"
              onClick={() => {
                missionEngine.cancelMission();
                setRevision((revision) => revision + 1);
              }}
              className="mt-3 min-h-11 w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm font-black text-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              Stop tracking
            </button>
          </div>
        )}
      </div>

      {DISTRICT_ORDER.map((district) => {
        const districtMissions = MISSIONS.filter((mission) => mission.district === district);
        if (!districtMissions.length) return null;
        const isHere = district === engine.district;

        return (
          <section
            key={district}
            aria-labelledby={`mission-district-${district}`}
            className={`rounded-xl p-3 ${isHere ? "bg-yellow-300/10 ring-1 ring-yellow-300/50" : "bg-white/5"}`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id={`mission-district-${district}`} className="font-black text-white">
                {DISTRICTS[district].name}
              </h3>
              {isHere && <span className="shrink-0 text-[10px] font-black tracking-wide text-yellow-300">YOU ARE HERE</span>}
            </div>

            <div className="space-y-2">
              {districtMissions.map((mission) => {
                const completed = state.done.includes(mission.id);
                const progress = Math.min(mission.count, Math.max(0, state.missions[mission.id] ?? 0));
                const percent = (progress / mission.count) * 100;
                const isActive = activeMissionId === mission.id;
                const locked = !completed && !missionUnlocked(mission, state);
                const dealerName = mission.dealerId ? engine.world.dealers.find((d) => d.id === mission.dealerId)?.name ?? "the dealer" : "";

                return (
                  <article
                    key={mission.id}
                    className={`rounded-lg border p-3 ${
                      isActive ? "border-sky-300/50 bg-sky-950/35" : completed ? "border-green-400/20 bg-green-500/5" : "border-white/5 bg-black/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className={`text-sm font-black ${completed ? "text-green-300 line-through decoration-green-300/60" : "text-zinc-100"}`}>
                          {mission.title}
                        </h4>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-400">{mission.desc}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-black text-green-400">${mission.reward}</div>
                        <div className="text-[10px] font-bold text-zinc-500">+{mission.xp} XP</div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-[11px] font-bold">
                      <span className={completed ? "text-green-300" : "text-zinc-400"}>
                        {completed ? "COMPLETE" : "PROGRESS"}
                      </span>
                      <span className="tabular-nums text-zinc-300">
                        {progress} / {mission.count}
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10"
                      role="progressbar"
                      aria-label={`${mission.title} progress`}
                      aria-valuemin={0}
                      aria-valuemax={mission.count}
                      aria-valuenow={progress}
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${completed ? "bg-green-400" : isActive ? "bg-sky-300" : "bg-yellow-300"}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>

                    <div className="mt-3">
                      {completed ? (
                        <div className="flex min-h-11 items-center justify-center rounded-xl bg-green-500/10 px-3 text-xs font-black uppercase tracking-wide text-green-300">
                          Job complete
                        </div>
                      ) : locked ? (
                        <div className="flex min-h-11 items-center justify-center rounded-xl bg-white/5 px-3 text-center text-xs font-black uppercase tracking-wide text-zinc-400">
                          🔒 Reach loyalty {mission.minLoyalty} with {dealerName}
                        </div>
                      ) : isActive ? (
                        <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-sky-400/10 px-3 text-xs font-black uppercase tracking-wide text-sky-200">
                          <span className="h-2 w-2 rounded-full bg-sky-300" />
                          Tracking this mission
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (missionEngine.selectMission(mission.id)) onClose();
                            else setRevision((revision) => revision + 1);
                          }}
                          className="min-h-11 w-full rounded-xl bg-yellow-300 px-3 py-2 text-sm font-black text-zinc-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-200"
                          aria-label={`${activeMissionId ? "Track" : "Accept"} mission: ${mission.title}`}
                        >
                          {activeMissionId ? "Track mission" : "Accept mission"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
