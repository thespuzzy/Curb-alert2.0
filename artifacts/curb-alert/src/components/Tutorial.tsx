"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronRight, HeartPulse, Home, Search, Star, Store } from "lucide-react";
import { TUTORIAL_STEPS } from "@/lib/game/tutorial";

type TutorialProps = {
  step: number;
  busy: boolean;
  error: string;
  onAdvance: () => void;
};

// Fixed practice order for the dig demo (no randomness, no real rewards).
const DIG_DEMO = [
  { name: "Copper wire", val: 14 },
  { name: "Screwdriver", val: 20 },
  { name: "Cracked phone", val: 22 },
  { name: "Busted console", val: 55 },
  { name: "Sedan keys", val: 75 },
];
const DISTRICT_NAMES = ["Skid Row", "Downtown", "Eastside", "Industrial", "Pinewood", "Maple Heights", "Uptown"];
const DIRS = [
  { label: "N", deg: 0 },
  { label: "E", deg: 90 },
  { label: "S", deg: 180 },
  { label: "W", deg: 270 },
];

function Bench({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-zinc-950/60 p-3">
      <div className="mb-2 text-xs font-black text-white">{title}</div>
      {children}
    </div>
  );
}

export default function Tutorial({ step, busy, error, onAdvance }: TutorialProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const currentStep = Math.min(TUTORIAL_STEPS.length - 1, Math.max(0, Math.floor(step)));
  const content = TUTORIAL_STEPS[currentStep];
  const isFinalStep = currentStep === TUTORIAL_STEPS.length - 1;

  const [stickDeg, setStickDeg] = useState<number | null>(null);
  const [digs, setDigs] = useState(0);
  const [district, setDistrict] = useState(0);
  const [hp, setHp] = useState(40);
  const [stars, setStars] = useState(1);

  useEffect(() => {
    headingRef.current?.focus();
  }, [currentStep]);

  const looted = DIG_DEMO.slice(0, digs).reverse();

  return (
    <main aria-busy={busy} className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-zinc-950 text-white">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(168,85,247,0.2),transparent_58%)]" />
      <div className="pointer-events-none fixed inset-0 bg-[linear-gradient(135deg,rgba(250,204,21,0.035),transparent_42%,rgba(217,70,239,0.04))]" />

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-lg flex-col justify-center px-5 py-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <header className="mb-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.28em] text-fuchsia-300">Curb Alert / Field guide</p>
            <p className="mt-1 text-xs text-zinc-400">Required orientation, hands on</p>
          </div>
          <div className="shrink-0 rounded-full border border-yellow-300/25 bg-yellow-300/10 px-3 py-1.5 font-mono text-xs font-bold text-yellow-200">
            {String(currentStep + 1).padStart(2, "0")} <span className="text-yellow-200/50">/ {String(TUTORIAL_STEPS.length).padStart(2, "0")}</span>
          </div>
        </header>

        <section className="overflow-hidden rounded-[1.75rem] border border-white/10 bg-zinc-900/90 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur">
          <div className="border-b border-white/10 px-5 pt-5 sm:px-7 sm:pt-7">
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${TUTORIAL_STEPS.length}, minmax(0, 1fr))` }}
              role="progressbar"
              aria-label="Orientation progress"
              aria-valuemin={1}
              aria-valuemax={TUTORIAL_STEPS.length}
              aria-valuenow={currentStep + 1}
              aria-valuetext={`Lesson ${currentStep + 1} of ${TUTORIAL_STEPS.length}`}
            >
              {TUTORIAL_STEPS.map((_, i) => (
                <span key={i} aria-hidden="true" className={`h-1.5 rounded-full transition-colors duration-300 ${i <= currentStep ? "bg-yellow-300" : "bg-white/10"}`} />
              ))}
            </div>

            <div className="pb-5 pt-5 sm:pb-6">
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.24em] text-zinc-500">
                <span className="h-px w-5 bg-fuchsia-400/70" />
                Lesson {currentStep + 1} of {TUTORIAL_STEPS.length}
              </div>
              <h1
                ref={headingRef}
                tabIndex={-1}
                data-testid="text-tutorial-title"
                className="text-3xl font-black leading-[1.05] tracking-tight text-yellow-300 outline-none [text-shadow:0_3px_0_rgba(120,53,15,0.55)] sm:text-4xl"
              >
                {content.title}
              </h1>
              <p className="mt-3 text-[15px] leading-7 text-zinc-200">{content.body}</p>
            </div>
          </div>

          <div className="border-b border-white/10 bg-black/40 px-5 py-4 sm:px-7">
            <div className="mb-2 flex items-center justify-between text-[10px] font-black uppercase tracking-[0.2em]">
              <span className="text-cyan-300">Practice bench</span>
              <span className="text-zinc-600">No rewards. Just reps.</span>
            </div>

            {currentStep === 0 && (
              <Bench title="Casper's Hot Dogs, Skid Row">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-yellow-300/15 text-yellow-300">
                    <Home className="h-5 w-5" />
                  </span>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Your base. Stash box inside, dumpster out back, starter rides on the curb, pawn shops a block away.
                  </p>
                </div>
              </Bench>
            )}

            {currentStep === 1 && (
              <Bench title="Joystick and swipe look">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex gap-1.5">
                    {DIRS.map((d) => (
                      <button
                        key={d.label}
                        type="button"
                        data-testid={`button-demo-dir-${d.label}`}
                        onClick={() => setStickDeg(d.deg)}
                        className={`h-9 w-9 rounded-lg font-mono text-xs font-black active:scale-95 ${stickDeg === d.deg ? "bg-cyan-300 text-zinc-950" : "bg-white/10 text-zinc-200"}`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 border-cyan-400/50 bg-cyan-950/40">
                    <span className="transition-transform duration-200" style={{ transform: `rotate(${(stickDeg ?? 0) - 90}deg)` }}>
                      <ArrowRight className="h-6 w-6 text-cyan-200" />
                    </span>
                    <span className="absolute -bottom-1 rounded bg-zinc-950 px-1 font-mono text-[9px] font-bold text-cyan-300">
                      {stickDeg === null ? "READY" : `${stickDeg}°`}
                    </span>
                  </div>
                </div>
              </Bench>
            )}

            {currentStep === 2 && (
              <Bench title="Dumpster practice">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-zinc-400">Each dig turns something up. Real loot varies.</p>
                  <button
                    type="button"
                    data-testid="button-demo-dig"
                    disabled={digs >= DIG_DEMO.length}
                    onClick={() => setDigs((n) => n + 1)}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-yellow-300 px-3 py-1.5 text-xs font-black text-zinc-950 active:scale-95 disabled:opacity-40"
                  >
                    <Search className="h-3.5 w-3.5" /> Dig
                  </button>
                </div>
                <div className="mt-2 flex min-h-8 flex-wrap gap-1.5">
                  {looted.length === 0 ? (
                    <span className="text-[11px] italic text-zinc-600">Bin untouched.</span>
                  ) : (
                    looted.map((it) => (
                      <span key={it.name} className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px]">
                        {it.name} <span className="font-mono font-bold text-emerald-400">${it.val}</span>
                      </span>
                    ))
                  )}
                </div>
              </Bench>
            )}

            {currentStep === 3 && (
              <Bench title="Seven districts, one pawn economy">
                <div className="flex flex-wrap gap-1">
                  {DISTRICT_NAMES.map((n, i) => (
                    <button
                      key={n}
                      type="button"
                      data-testid={`button-demo-district-${i}`}
                      onClick={() => setDistrict(i)}
                      className={`rounded-md px-2 py-1 text-[11px] font-bold ${district === i ? "bg-orange-400 text-zinc-950" : "bg-white/10 text-zinc-300"}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Store className="h-3.5 w-3.5 text-orange-300" />
                  Richer districts hold better loot, and more eyes watching.
                </p>
              </Bench>
            )}

            {currentStep === 4 && (
              <Bench title="Health and food">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="flex items-center gap-1 text-zinc-400"><HeartPulse className="h-3.5 w-3.5 text-emerald-300" /> HP</span>
                  <span className="font-bold text-emerald-300">{hp}/100</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full origin-left bg-emerald-400 transition-transform duration-300" style={{ transform: `scaleX(${hp / 100})` }} />
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    data-testid="button-demo-eat"
                    disabled={hp >= 100}
                    onClick={() => setHp((h) => Math.min(100, h + 25))}
                    className="flex-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 py-1.5 text-xs font-black text-emerald-200 disabled:opacity-40"
                  >
                    Eat a hot dog (+25 HP)
                  </button>
                  <button type="button" data-testid="button-demo-hurt" onClick={() => setHp(40)} className="rounded-lg bg-white/10 px-3 text-xs text-zinc-400">
                    Reset
                  </button>
                </div>
              </Bench>
            )}

            {currentStep === 5 && (
              <Bench title="Wanted stars and line of sight">
                <div className="flex items-center justify-between">
                  <div className="flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button key={s} type="button" data-testid={`button-demo-star-${s}`} onClick={() => setStars(s)} aria-label={`${s} stars`} className="p-0.5 active:scale-110">
                        <Star className={`h-5 w-5 ${s <= stars ? "fill-amber-300 text-amber-300" : "text-white/20"}`} />
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[11px] text-zinc-400">{stars >= 4 ? "Heat is on. Hide." : stars >= 2 ? "Break line of sight." : "Low profile."}</span>
                </div>
              </Bench>
            )}
          </div>

          <div className="px-5 py-5 sm:px-7 sm:py-6">
            <div className="rounded-2xl border border-fuchsia-300/20 bg-fuchsia-400/[0.07] p-4">
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-fuchsia-300">
                <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-300" />
                Street tip
              </div>
              <p className="text-sm leading-6 text-zinc-200">{content.tip}</p>
            </div>

            <p className="mt-5 text-center text-xs leading-5 text-zinc-400">All six lessons are required before you play. Progress saves as you go.</p>

            {error ? (
              <div className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm leading-5 text-red-200" role="alert" aria-live="assertive" data-testid="text-tutorial-error">
                {error}
              </div>
            ) : (
              <div className="mt-4" aria-live="polite" aria-atomic="true" />
            )}

            <button
              type="button"
              data-testid="button-tutorial-advance"
              onClick={onAdvance}
              disabled={busy}
              className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-yellow-300 px-5 py-4 text-base font-black tracking-wide text-zinc-950 shadow-[0_5px_0_#a16207] transition-transform duration-150 hover:bg-yellow-200 active:translate-y-1 active:shadow-[0_1px_0_#a16207] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-yellow-200 disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? (
                <>
                  <span className="h-4 w-4 animate-pulse rounded-full border-2 border-zinc-950/30 border-t-zinc-950" aria-hidden="true" />
                  Saving progress
                </>
              ) : (
                <>
                  {isFinalStep ? "Finish orientation" : "Next lesson"}
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
