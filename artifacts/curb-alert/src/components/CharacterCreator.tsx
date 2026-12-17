"use client";

import { useState } from "react";
import CharacterPreview from "./CharacterPreview";
import {
  BACKS,
  BOTTOM_ORDER,
  BUILDS,
  CLOTH_COLORS,
  EARRINGS,
  FACIALS,
  GENDERS,
  GLASSES,
  HAIR_COLORS,
  HAIR_ORDER,
  HATS,
  LABELS,
  MAKEUPS,
  SKIN_TONES,
  TOP_ORDER,
  randomLook,
  type Look,
} from "@/lib/game/look";

type Tab = "body" | "hair" | "top" | "bottom" | "extras";

const TABS: { id: Tab; icon: string; label: string }[] = [
  { id: "body", icon: "🧍", label: "Body" },
  { id: "hair", icon: "💇", label: "Hair & Face" },
  { id: "top", icon: "👕", label: "Top" },
  { id: "bottom", icon: "👖", label: "Pants & Kicks" },
  { id: "extras", icon: "🧢", label: "Hats & Gear" },
];

const ICONS: Record<string, string> = {
  skinny: "🦴", average: "🧍", chunky: "🍔",
  bald: "🥚", buzz: "✂️", messy: "🌪️", mohawk: "🦔", long: "💁", mullet: "🦅",
  ponytail: "🐴", bun: "🍩", pigtails: "🎀", bob: "💇", braids: "🪢", afro: "☁️",
  none: "🚫", stubble: "🧔", mustache: "🥸", goatee: "🐐", beard: "🧙",
  hoodie: "🧥", tshirt: "👕", tank: "🎽", jacket: "🧥", flannel: "🪵", crop: "👚", tube: "🩱",
  jeans: "👖", ripped: "🩹", sweats: "🏃", cargo: "🪖", shorts: "🩳", skirt: "👗", leggings: "🧘",
  beanie: "🧶", cap: "🧢", backwards: "🔄", bucket: "🪣", tinfoil: "👽",
  shades: "🕶️", nerd: "🤓", sack: "🗑️", backpack: "🎒",
  nude: "🤎", pink: "💗", red: "💋", berry: "💜", goth: "🖤",
  studs: "💎", hoops: "⭕",
};

const PANTS_COLOR_LABEL: Partial<Record<Look["bottom"], string>> = {
  skirt: "Skirt color",
  shorts: "Jorts color",
  leggings: "Leggings color",
  sweats: "Sweats color",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-400">{title}</div>
      {children}
    </div>
  );
}

function Swatches({ colors, value, onChange }: { colors: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {colors.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          aria-label={c}
          className={`h-9 w-9 rounded-full shadow-inner transition active:scale-90 ${value === c ? "ring-4 ring-yellow-300 ring-offset-2 ring-offset-zinc-900" : "ring-1 ring-white/20"}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

function Chips<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          aria-pressed={value === o}
          className={`flex flex-col items-center rounded-xl px-2 py-2 text-xs font-bold transition active:scale-95 ${
            value === o ? "bg-yellow-300 text-zinc-900 shadow-[0_0_20px_rgba(250,204,21,0.35)]" : "bg-white/5 text-zinc-200 ring-1 ring-white/10 hover:bg-white/10"
          }`}
        >
          <span className="text-xl leading-none">{ICONS[o] ?? "•"}</span>
          <span className="mt-1">{LABELS[o] ?? o}</span>
        </button>
      ))}
    </div>
  );
}

export default function CharacterCreator({
  initial,
  name,
  onDone,
  onBack,
  doneLabel = "SAVE LOOK",
  busy = false,
  error,
}: {
  initial: Look;
  name?: string;
  onDone: (look: Look) => void;
  onBack?: () => void;
  doneLabel?: string;
  busy?: boolean;
  error?: string;
}) {
  const [look, setLook] = useState<Look>(initial);
  const [tab, setTab] = useState<Tab>("body");
  const set = <K extends keyof Look>(k: K, v: Look[K]) => setLook((l) => ({ ...l, [k]: v }));
  const female = look.gender === "female";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-zinc-950 text-white md:flex-row">
      {/* preview */}
      <div className="relative h-[42%] shrink-0 bg-[radial-gradient(circle_at_50%_35%,#3b0764_0%,#09090b_70%)] md:h-full md:w-1/2">
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          {onBack ? (
            <button onClick={onBack} className="pointer-events-auto rounded-full bg-black/50 px-3 py-1.5 text-sm font-bold backdrop-blur">
              ← Back
            </button>
          ) : (
            <span />
          )}
          <button
            onClick={() => setLook(randomLook(look.gender))}
            className="pointer-events-auto rounded-full bg-fuchsia-600 px-4 py-1.5 text-sm font-black shadow-lg active:scale-95"
          >
            🎲 Randomize
          </button>
        </div>
        <CharacterPreview look={look} focus={tab === "hair" ? "head" : tab === "bottom" ? "legs" : "body"} className="h-full w-full" />
        <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center">
          {name && <div className="text-2xl font-black text-yellow-300 drop-shadow-[0_2px_0_#000]">{name}</div>}
          <div className="text-[11px] text-zinc-400">Drag to spin</div>
        </div>
      </div>

      {/* controls */}
      <div className="flex min-h-0 flex-1 flex-col md:w-1/2">
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 bg-zinc-900/80 p-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-black transition ${
                tab === t.id ? "bg-white text-zinc-900" : "text-zinc-300 hover:bg-white/10"
              }`}
            >
              <span>{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === "body" && (
            <>
              <Section title="Character">
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Character gender">
                  {GENDERS.map((gender) => (
                    <button
                      key={gender}
                      type="button"
                      aria-pressed={look.gender === gender}
                      onClick={() =>
                        setLook((current) => ({
                          ...current,
                          gender,
                          // Facial hair is a male option and makeup a female one; clear whichever no longer applies.
                          ...(gender === "female" ? { facial: "none" as const } : { makeup: "none" as const }),
                        }))
                      }
                      className={`rounded-xl px-3 py-3 text-sm font-black transition active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300 ${
                        look.gender === gender
                          ? "bg-yellow-300 text-zinc-900 shadow-[0_4px_0_#a16207]"
                          : "bg-white/5 text-zinc-200 ring-1 ring-white/10 hover:bg-white/10"
                      }`}
                    >
                      {LABELS[gender] ?? (gender === "male" ? "Male" : "Female")}
                    </button>
                  ))}
                </div>
              </Section>
              <Section title="Skin tone">
                <Swatches colors={SKIN_TONES} value={look.skin} onChange={(c) => set("skin", c)} />
              </Section>
              <Section title="Build">
                <Chips options={BUILDS} value={look.build} onChange={(v) => set("build", v)} />
              </Section>
            </>
          )}
          {tab === "hair" && (
            <>
              <Section title="Hairstyle">
                <Chips options={HAIR_ORDER[look.gender]} value={look.hair} onChange={(v) => set("hair", v)} />
              </Section>
              <Section title="Hair color">
                <Swatches colors={HAIR_COLORS} value={look.hairColor} onChange={(c) => set("hairColor", c)} />
              </Section>
              {female ? (
                <Section title="Makeup">
                  <Chips options={MAKEUPS} value={look.makeup} onChange={(v) => set("makeup", v)} />
                </Section>
              ) : (
                <Section title="Facial hair">
                  <Chips options={FACIALS} value={look.facial} onChange={(v) => set("facial", v)} />
                </Section>
              )}
              <Section title="Earrings">
                <Chips options={EARRINGS} value={look.earrings} onChange={(v) => set("earrings", v)} />
              </Section>
              <Section title="Eyewear">
                <Chips options={GLASSES} value={look.glasses} onChange={(v) => set("glasses", v)} />
              </Section>
            </>
          )}
          {tab === "top" && (
            <>
              <Section title="Top">
                <Chips options={TOP_ORDER[look.gender]} value={look.top} onChange={(v) => set("top", v)} />
              </Section>
              <Section title="Color">
                <Swatches colors={CLOTH_COLORS} value={look.topColor} onChange={(c) => set("topColor", c)} />
              </Section>
              <Section title="Bling">
                <div className="grid grid-cols-2 gap-2">
                  {[false, true].map((v) => (
                    <button
                      key={String(v)}
                      onClick={() => set("chain", v)}
                      className={`rounded-xl px-3 py-2 text-xs font-bold ${look.chain === v ? "bg-yellow-300 text-zinc-900" : "bg-white/5 ring-1 ring-white/10"}`}
                    >
                      {v ? "📿 Gold chain" : "🚫 No chain"}
                    </button>
                  ))}
                </div>
              </Section>
            </>
          )}
          {tab === "bottom" && (
            <>
              <Section title="Style">
                <Chips options={BOTTOM_ORDER[look.gender]} value={look.bottom} onChange={(v) => set("bottom", v)} />
              </Section>
              <Section title={PANTS_COLOR_LABEL[look.bottom] ?? "Pants color"}>
                <Swatches colors={CLOTH_COLORS} value={look.pantsColor} onChange={(c) => set("pantsColor", c)} />
              </Section>
              <Section title="Kicks">
                <Swatches colors={CLOTH_COLORS} value={look.shoesColor} onChange={(c) => set("shoesColor", c)} />
              </Section>
            </>
          )}
          {tab === "extras" && (
            <>
              <Section title="Headwear">
                <Chips options={HATS} value={look.hat} onChange={(v) => set("hat", v)} />
              </Section>
              {look.hat !== "none" && look.hat !== "tinfoil" && (
                <Section title="Hat color">
                  <Swatches colors={CLOTH_COLORS} value={look.hatColor} onChange={(c) => set("hatColor", c)} />
                </Section>
              )}
              <Section title="On your back">
                <Chips options={BACKS} value={look.back} onChange={(v) => set("back", v)} />
              </Section>
            </>
          )}
        </div>
        <div className="shrink-0 border-t border-white/10 bg-zinc-900/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && <p className="mb-2 text-center text-sm text-red-400">{error}</p>}
          <button
            disabled={busy}
            onClick={() => onDone(look)}
            className="w-full rounded-2xl bg-yellow-300 py-3.5 text-lg font-black text-zinc-900 shadow-[0_6px_0_#a16207] transition active:translate-y-1 active:shadow-[0_2px_0_#a16207] disabled:opacity-50"
          >
            {busy ? "…" : doneLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
