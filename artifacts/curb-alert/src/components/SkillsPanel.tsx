"use client";

import type { Engine } from "@/lib/game/engine";
import { SKILLS, SKILL_CAP, SKILL_IDS, skillBonus, skillLevel, skillThreshold } from "@/lib/game/skills";

export default function SkillsPanel({ engine }: { engine: Engine }) {
  const skills = engine.state.skills;

  return (
    <section aria-labelledby="skills-heading" className="min-w-0 space-y-3 text-white">
      <header className="overflow-hidden rounded-2xl border border-yellow-300/25 bg-gradient-to-br from-amber-300/15 via-zinc-800 to-zinc-950 p-4 shadow-lg">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-yellow-200/75">Lifetime character progression</p>
            <h2 id="skills-heading" className="mt-1 text-2xl font-black leading-tight text-yellow-200">
              Street skills
            </h2>
            <p className="mt-1 max-w-prose text-xs leading-relaxed text-zinc-300">
              Your character gets better by doing the work. Skills are permanent through monthly resets, death, and arrest, and follow your character across devices.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-yellow-200/20 bg-black/30 px-3 py-2 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Skills tracked</div>
            <div className="font-black tabular-nums text-yellow-200">{SKILL_IDS.length} / {SKILL_IDS.length}</div>
          </div>
        </div>
      </header>

      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        {SKILL_IDS.map((id, index) => {
          const definition = SKILLS[id];
          const xp = Math.max(0, skills?.[id] ?? 0);
          const level = skillLevel(xp);
          const capped = level >= SKILL_CAP;
          const floor = level === 0 ? 0 : skillThreshold(level);
          const target = capped ? skillThreshold(SKILL_CAP) : skillThreshold(level + 1);
          const earnedThisLevel = Math.max(0, xp - floor);
          const neededThisLevel = Math.max(1, target - floor);
          const progress = capped ? 100 : Math.max(0, Math.min(100, (earnedThisLevel / neededThisLevel) * 100));
          const bonusPercent = skillBonus(skills, id) * 100;

          return (
            <article
              key={id}
              className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-800/85 p-3 shadow-[0_3px_0_rgba(0,0,0,0.28)]"
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-zinc-500">
                    Skill {String(index + 1).padStart(2, "0")}
                  </p>
                  <h3 className="truncate text-lg font-black leading-tight text-white">{definition.name}</h3>
                </div>
                <div className="shrink-0 rounded-lg bg-yellow-300 px-2.5 py-1 text-center text-zinc-950">
                  <span className="block text-[9px] font-black uppercase tracking-wider">Level</span>
                  <span className="block text-xl font-black leading-none tabular-nums">{level}</span>
                </div>
              </div>

              <div className="mt-3 flex min-w-0 items-baseline justify-between gap-2 text-xs">
                <span className="text-zinc-400">Lifetime XP</span>
                <span className="truncate font-bold tabular-nums text-zinc-100">{Math.floor(xp).toLocaleString()}</span>
              </div>
              <div className="mt-1.5">
                <div
                  className="h-2.5 overflow-hidden rounded-full border border-black/20 bg-black/40"
                  role="progressbar"
                  aria-label={`${definition.name} progress to ${capped ? "maximum level" : `level ${level + 1}`}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                  aria-valuetext={
                    capped
                      ? `Maximum level ${SKILL_CAP}`
                      : `${Math.floor(xp).toLocaleString()} of ${target.toLocaleString()} lifetime XP for level ${level + 1}`
                  }
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-200 transition-[width] duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-1 flex min-w-0 justify-between gap-2 text-[10px] font-semibold text-zinc-500">
                  <span className="truncate">
                    {capped ? `MAX · level ${SKILL_CAP}` : `${earnedThisLevel.toLocaleString()} / ${neededThisLevel.toLocaleString()} XP this level`}
                  </span>
                  <span className="shrink-0 tabular-nums">{capped ? "MAX" : `${Math.round(progress)}%`}</span>
                </div>
              </div>

              <div className="mt-3 flex min-w-0 items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-2">
                <span className="min-w-0 text-[10px] font-bold uppercase tracking-wider text-zinc-400">Current bonus</span>
                <span className="shrink-0 text-sm font-black tabular-nums text-green-300">+{bonusPercent.toFixed(1)}%</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-zinc-300">
                <span className="font-bold text-zinc-100">Trains by:</span> {definition.training}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                Improves {definition.bonus}.
              </p>
            </article>
          );
        })}
      </div>

      <aside className="rounded-xl border border-sky-300/20 bg-sky-950/25 px-3 py-2.5">
        <h3 className="text-xs font-black uppercase tracking-wider text-sky-200">Your progress stays yours</h3>
        <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
          Skills belong to this character, not the current run or device. Monthly resets, getting killed, and getting arrested do not erase lifetime skill XP.
        </p>
      </aside>
    </section>
  );
}
