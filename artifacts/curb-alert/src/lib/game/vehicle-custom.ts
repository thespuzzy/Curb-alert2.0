export type PaintFinish = "gloss" | "matte" | "metallic" | "chrome" | "pearlescent";
export type RimStyle = "stock" | "gold" | "black" | "chrome" | "neon";
export type SpoilerStyle = "none" | "lip" | "gt" | "drag";
export type StripeStyle = "none" | "twin" | "offset" | "side";
export type WindowTint = "clear" | "smoke" | "limo" | "gold";
export type UpgradeStage = 0 | 1 | 2;

export interface VehicleCustomization {
  finish: PaintFinish;
  rims: RimStyle;
  rimColor: string;
  spoiler: SpoilerStyle;
  stripe: StripeStyle;
  stripeColor: string;
  underglow: string;
  tint: WindowTint;
  plate: string;
  engineStage: UpgradeStage;
  tiresStage: UpgradeStage;
  armorStage: UpgradeStage;
}

export const CUSTOM_PAINT_COLORS: { name: string; hex: string }[] = [
  { name: "Midnight Black", hex: "#0b0f17" },
  { name: "Stealth Gunmetal", hex: "#334155" },
  { name: "Pearl White", hex: "#f8fafc" },
  { name: "Candy Crimson", hex: "#dc2626" },
  { name: "Electric Cyan", hex: "#06b6d4" },
  { name: "Toxic Lime", hex: "#84cc16" },
  { name: "Royal Violet", hex: "#7c3aed" },
  { name: "Sunset Gold", hex: "#eab308" },
  { name: "Miami Pink", hex: "#ec4899" },
  { name: "Cobalt Blue", hex: "#2563eb" },
  { name: "Burnt Copper", hex: "#ea580c" },
  { name: "Racing Green", hex: "#15803d" },
  { name: "Blood Wine", hex: "#7f1d1d" },
  { name: "Desert Sand", hex: "#d6b88d" },
  { name: "Ice Silver", hex: "#cbd5e1" },
  { name: "Deep Indigo", hex: "#1e1b4b" },
];

export const UNDERGLOW_OPTIONS: { name: string; value: string }[] = [
  { name: "Off", value: "none" },
  { name: "Electric Cyan", value: "#22d3ee" },
  { name: "Hot Magenta", value: "#ec4899" },
  { name: "Toxic Lime", value: "#a3e635" },
  { name: "Street Gold", value: "#facc15" },
  { name: "Blood Red", value: "#ef4444" },
  { name: "Ultraviolet", value: "#a855f7" },
];

export const PAINT_FINISHES: { id: PaintFinish; name: string; price: number }[] = [
  { id: "gloss", name: "Factory Gloss", price: 60 },
  { id: "matte", name: "Satin Matte", price: 140 },
  { id: "metallic", name: "Deep Metallic", price: 180 },
  { id: "pearlescent", name: "Pearlescent", price: 240 },
  { id: "chrome", name: "Mirror Chrome", price: 420 },
];

export const RIM_STYLES: { id: RimStyle; name: string; price: number }[] = [
  { id: "stock", name: "Stock Alloy", price: 0 },
  { id: "black", name: "Murdered Black", price: 120 },
  { id: "chrome", name: "Deep Chrome", price: 200 },
  { id: "gold", name: "24K Gold Spoke", price: 320 },
  { id: "neon", name: "Anodized Neon", price: 260 },
];

export const SPOILER_STYLES: { id: SpoilerStyle; name: string; price: number; desc: string }[] = [
  { id: "none", name: "Clean Deck", price: 0, desc: "Factory rear profile" },
  { id: "lip", name: "Ducktail Lip", price: 160, desc: "+4% cornering grip" },
  { id: "gt", name: "Carbon GT Wing", price: 320, desc: "+7% high-speed grip" },
  { id: "drag", name: "Pro-Street Wing", price: 280, desc: "+6% high-speed stability" },
];

export const STRIPE_STYLES: { id: StripeStyle; name: string; price: number }[] = [
  { id: "none", name: "No Stripes", price: 0 },
  { id: "twin", name: "Twin Racing", price: 140 },
  { id: "offset", name: "Tuner Offset", price: 130 },
  { id: "side", name: "Rocker Side", price: 120 },
];

export const TINT_STYLES: { id: WindowTint; name: string; price: number; desc: string }[] = [
  { id: "clear", name: "Factory Tint", price: 0, desc: "Standard glass" },
  { id: "smoke", name: "Street Smoke", price: 90, desc: "-8% witness notice inside" },
  { id: "limo", name: "5% Limo Black", price: 180, desc: "-18% witness notice inside" },
  { id: "gold", name: "Reflective Gold", price: 240, desc: "Flashy VIP mirror glass" },
];

export const ENGINE_STAGES: { stage: UpgradeStage; name: string; price: number; desc: string }[] = [
  { stage: 0, name: "Stock Block", price: 0, desc: "Factory speed & acceleration" },
  { stage: 1, name: "Street Intake & ECU", price: 450, desc: "+12% top speed · +18% accel" },
  { stage: 2, name: "Twin-Turbo Kit", price: 1100, desc: "+24% top speed · +38% accel · exhaust flames" },
];

export const TIRES_STAGES: { stage: UpgradeStage; name: string; price: number; desc: string }[] = [
  { stage: 0, name: "Used Street Rubber", price: 0, desc: "Standard cornering" },
  { stage: 1, name: "Sport Coilovers", price: 320, desc: "+18% steering grip" },
  { stage: 2, name: "Semi-Slick Race Kit", price: 780, desc: "+35% steering grip" },
];

export const ARMOR_STAGES: { stage: UpgradeStage; name: string; price: number; desc: string }[] = [
  { stage: 0, name: "Sheet Metal", price: 0, desc: "Factory durability" },
  { stage: 1, name: "Reinforced Chassis", price: 380, desc: "+35% max HP · heavier impacts" },
  { stage: 2, name: "Heavy Steel Ram Bar", price: 920, desc: "+75% max HP · 3D front bullbar · +45% ram power" },
];

export function defaultVehicleCustom(): VehicleCustomization {
  return {
    finish: "gloss",
    rims: "stock",
    rimColor: "#22d3ee",
    spoiler: "none",
    stripe: "none",
    stripeColor: "#f8fafc",
    underglow: "none",
    tint: "clear",
    plate: "7CURB9",
    engineStage: 0,
    tiresStage: 0,
    armorStage: 0,
  };
}

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const isStage = (v: unknown): v is UpgradeStage => v === 0 || v === 1 || v === 2;

export function cleanPlate(raw: unknown): string {
  if (typeof raw !== "string") return "7CURB9";
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9 -]/g, "").trim().slice(0, 7);
  return cleaned || "7CURB9";
}

/** The active paint is read from the server-verified runtime, never a sync hint. */
export function savedVehicleColor(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const sim = (raw as { _simulation?: { runtime?: { carId?: unknown; cars?: unknown } } })._simulation;
  const runtime = sim?.runtime;
  if (!runtime || !Array.isArray(runtime.cars) || !Number.isSafeInteger(runtime.carId)) return null;
  const active = runtime.cars.find((car: unknown) =>
    !!car && typeof car === "object" && (car as { id?: unknown }).id === runtime.carId);
  const color = (active as { color?: unknown } | undefined)?.color;
  return isHex(color) ? color.toLowerCase() : null;
}

export function sanitizeVehicleCustom(raw: unknown): VehicleCustomization {
  const base = defaultVehicleCustom();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const r = raw as Partial<VehicleCustomization>;
  return {
    finish: PAINT_FINISHES.some((f) => f.id === r.finish) ? r.finish! : base.finish,
    rims: RIM_STYLES.some((s) => s.id === r.rims) ? r.rims! : base.rims,
    rimColor: isHex(r.rimColor) ? r.rimColor.toLowerCase() : base.rimColor,
    spoiler: SPOILER_STYLES.some((s) => s.id === r.spoiler) ? r.spoiler! : base.spoiler,
    stripe: STRIPE_STYLES.some((s) => s.id === r.stripe) ? r.stripe! : base.stripe,
    stripeColor: isHex(r.stripeColor) ? r.stripeColor.toLowerCase() : base.stripeColor,
    underglow: r.underglow === "none" ? "none" : isHex(r.underglow) ? r.underglow.toLowerCase() : "none",
    tint: TINT_STYLES.some((t) => t.id === r.tint) ? r.tint! : base.tint,
    plate: cleanPlate(r.plate),
    engineStage: isStage(r.engineStage) ? r.engineStage : 0,
    tiresStage: isStage(r.tiresStage) ? r.tiresStage : 0,
    armorStage: isStage(r.armorStage) ? r.armorStage : 0,
  };
}

export function vehicleCustomKey(color: string, custom?: VehicleCustomization | null): string {
  const c = custom ?? defaultVehicleCustom();
  return `${color}|${c.finish}|${c.rims}|${c.rimColor}|${c.spoiler}|${c.stripe}|${c.stripeColor}|${c.underglow}|${c.tint}|${c.plate}|${c.armorStage}`;
}

export function isCustomized(custom?: VehicleCustomization | null): boolean {
  if (!custom) return false;
  const d = defaultVehicleCustom();
  return (
    custom.finish !== d.finish ||
    custom.rims !== d.rims ||
    custom.spoiler !== d.spoiler ||
    custom.stripe !== d.stripe ||
    custom.underglow !== d.underglow ||
    custom.tint !== d.tint ||
    custom.plate !== d.plate ||
    custom.engineStage > 0 ||
    custom.tiresStage > 0 ||
    custom.armorStage > 0
  );
}

export function vehicleStatMultipliers(custom?: VehicleCustomization | null) {
  const c = custom ?? defaultVehicleCustom();
  const spoilerGrip = c.spoiler === "gt" ? 0.07 : c.spoiler === "drag" ? 0.06 : c.spoiler === "lip" ? 0.04 : 0;
  return {
    speedMul: 1 + (c.engineStage === 2 ? 0.24 : c.engineStage === 1 ? 0.12 : 0),
    accelMul: 1 + (c.engineStage === 2 ? 0.38 : c.engineStage === 1 ? 0.18 : 0),
    gripMul: 1 + (c.tiresStage === 2 ? 0.35 : c.tiresStage === 1 ? 0.18 : 0) + spoilerGrip,
    hpMul: 1 + (c.armorStage === 2 ? 0.75 : c.armorStage === 1 ? 0.35 : 0),
    ramMul: 1 + (c.armorStage === 2 ? 0.45 : c.armorStage === 1 ? 0.15 : 0),
    stealthMul: c.tint === "limo" ? 0.82 : c.tint === "smoke" ? 0.92 : 1,
  };
}

/** Total resale / chop value added by installed custom parts. */
export function vehicleModValue(custom?: VehicleCustomization | null): number {
  if (!custom) return 0;
  let v = 0;
  const fin = PAINT_FINISHES.find((f) => f.id === custom.finish);
  if (fin && fin.id !== "gloss") v += Math.round(fin.price * 0.5);
  const rim = RIM_STYLES.find((r) => r.id === custom.rims);
  if (rim) v += Math.round(rim.price * 0.5);
  const sp = SPOILER_STYLES.find((s) => s.id === custom.spoiler);
  if (sp) v += Math.round(sp.price * 0.5);
  const st = STRIPE_STYLES.find((s) => s.id === custom.stripe);
  if (st) v += Math.round(st.price * 0.45);
  if (custom.underglow !== "none") v += 100;
  const ti = TINT_STYLES.find((t) => t.id === custom.tint);
  if (ti) v += Math.round(ti.price * 0.45);
  v += Math.round((ENGINE_STAGES[custom.engineStage]?.price ?? 0) * 0.55);
  v += Math.round((TIRES_STAGES[custom.tiresStage]?.price ?? 0) * 0.55);
  v += Math.round((ARMOR_STAGES[custom.armorStage]?.price ?? 0) * 0.55);
  return v;
}

/** Compute exact street shop bill for switching from `prevColor/prev` to `nextColor/next`. */
export function customizationQuote(
  prevColor: string,
  prevRaw: VehicleCustomization | null | undefined,
  nextColor: string,
  nextRaw: VehicleCustomization,
  isBicycle: boolean,
): number {
  const prev = sanitizeVehicleCustom(prevRaw);
  const next = sanitizeVehicleCustom(nextRaw);
  const scale = isBicycle ? 0.35 : 1;
  let cost = 0;
  if (prevColor.toLowerCase() !== nextColor.toLowerCase()) cost += 80;
  if (prev.finish !== next.finish) {
    cost += PAINT_FINISHES.find((f) => f.id === next.finish)?.price ?? 0;
  }
  if (prev.rims !== next.rims || (next.rims === "neon" && prev.rimColor !== next.rimColor)) {
    cost += RIM_STYLES.find((r) => r.id === next.rims)?.price ?? 0;
  }
  if (!isBicycle) {
    if (prev.spoiler !== next.spoiler) {
      cost += SPOILER_STYLES.find((s) => s.id === next.spoiler)?.price ?? 0;
    }
    if (prev.stripe !== next.stripe || (next.stripe !== "none" && prev.stripeColor !== next.stripeColor)) {
      cost += STRIPE_STYLES.find((s) => s.id === next.stripe)?.price ?? 0;
    }
    if (prev.underglow !== next.underglow && next.underglow !== "none") {
      cost += 220;
    }
    if (prev.tint !== next.tint) {
      cost += TINT_STYLES.find((t) => t.id === next.tint)?.price ?? 0;
    }
    if (prev.plate !== next.plate) {
      cost += 65;
    }
  }
  if (next.engineStage > prev.engineStage) {
    cost += ENGINE_STAGES[next.engineStage].price - ENGINE_STAGES[prev.engineStage].price;
  }
  if (next.tiresStage > prev.tiresStage) {
    cost += TIRES_STAGES[next.tiresStage].price - TIRES_STAGES[prev.tiresStage].price;
  }
  if (next.armorStage > prev.armorStage) {
    cost += ARMOR_STAGES[next.armorStage].price - ARMOR_STAGES[prev.armorStage].price;
  }
  return Math.round(cost * scale);
}
