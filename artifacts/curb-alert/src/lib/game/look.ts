export const SKIN_TONES = ["#ffe0c4", "#f1c27d", "#e0ac69", "#c68642", "#a5694f", "#8d5524", "#5c3a21", "#3b2417"];
export const HAIR_COLORS = ["#0f0f0f", "#3f2a1a", "#6b4423", "#a16207", "#e5c07b", "#d6d3d1", "#b91c1c", "#ec4899", "#22c55e", "#3b82f6"];
export const CLOTH_COLORS = [
  "#6b7280", "#27272a", "#f8fafc", "#b91c1c", "#ea580c", "#facc15", "#16a34a", "#0d9488", "#2563eb", "#4c1d95",
  "#db2777", "#78350f", "#4d5d2a", "#a3a3a3", "#0ea5e9", "#be123c",
];

export const GENDERS = ["male", "female"] as const;
export const BUILDS = ["skinny", "average", "chunky"] as const;
export const HAIRS = ["bald", "buzz", "messy", "mohawk", "long", "mullet", "ponytail", "bun", "pigtails", "bob", "braids", "afro"] as const;
export const FACIALS = ["none", "stubble", "mustache", "goatee", "beard"] as const;
export const TOPS = ["hoodie", "tshirt", "tank", "jacket", "flannel", "crop", "tube"] as const;
export const BOTTOMS = ["jeans", "ripped", "sweats", "cargo", "shorts", "skirt", "leggings"] as const;
export const HATS = ["none", "beanie", "cap", "backwards", "bucket", "tinfoil"] as const;
export const GLASSES = ["none", "shades", "nerd"] as const;
export const BACKS = ["none", "sack", "backpack"] as const;
export const MAKEUPS = ["none", "nude", "pink", "red", "berry", "goth"] as const;
export const EARRINGS = ["none", "studs", "hoops"] as const;

type Gender = (typeof GENDERS)[number];
type Hair = (typeof HAIRS)[number];
type Top = (typeof TOPS)[number];
type Bottom = (typeof BOTTOMS)[number];
type Makeup = (typeof MAKEUPS)[number];

/** Lip colour for each makeup look; `null` keeps the natural lip. */
export const MAKEUP_LIPS: Record<Makeup, string | null> = {
  none: null,
  nude: "#b9776a",
  pink: "#e0528c",
  red: "#b3122e",
  berry: "#7a1f45",
  goth: "#1c1418",
};

/**
 * Display order per character. Every option stays available to everyone; the
 * styles most people reach for on that body are simply listed first.
 */
export const HAIR_ORDER: Record<Gender, readonly Hair[]> = {
  female: ["long", "ponytail", "bun", "pigtails", "bob", "braids", "afro", "messy", "mohawk", "mullet", "buzz", "bald"],
  male: ["messy", "buzz", "bald", "mohawk", "mullet", "long", "afro", "braids", "ponytail", "bun", "bob", "pigtails"],
};
export const TOP_ORDER: Record<Gender, readonly Top[]> = {
  female: ["crop", "tube", "tank", "tshirt", "hoodie", "jacket", "flannel"],
  male: ["hoodie", "tshirt", "tank", "jacket", "flannel", "crop", "tube"],
};
export const BOTTOM_ORDER: Record<Gender, readonly Bottom[]> = {
  female: ["jeans", "ripped", "skirt", "leggings", "shorts", "sweats", "cargo"],
  male: ["jeans", "ripped", "sweats", "cargo", "shorts", "leggings", "skirt"],
};

export interface Look {
  gender: Gender;
  skin: string;
  build: (typeof BUILDS)[number];
  hair: Hair;
  hairColor: string;
  facial: (typeof FACIALS)[number];
  top: Top;
  topColor: string;
  bottom: Bottom;
  pantsColor: string;
  shoesColor: string;
  hat: (typeof HATS)[number];
  hatColor: string;
  glasses: (typeof GLASSES)[number];
  back: (typeof BACKS)[number];
  chain: boolean;
  makeup: Makeup;
  earrings: (typeof EARRINGS)[number];
}

export const LABELS: Record<string, string> = {
  male: "Male", female: "Female",
  skinny: "Skinny", average: "Average", chunky: "Chunky",
  bald: "Bald", buzz: "Buzzed", messy: "Messy", mohawk: "Mohawk", long: "Long", mullet: "Mullet",
  ponytail: "Ponytail", bun: "Bun", pigtails: "Pigtails", bob: "Bob", braids: "Braids", afro: "Afro",
  none: "None", stubble: "Stubble", mustache: "Mustache", goatee: "Goatee", beard: "Beard",
  hoodie: "Hoodie", tshirt: "T-Shirt", tank: "Tank Top", jacket: "Jacket", flannel: "Flannel", crop: "Crop Top", tube: "Tube Top",
  jeans: "Jeans", ripped: "Ripped Jeans", sweats: "Sweatpants", cargo: "Cargos", shorts: "Jorts", skirt: "Skirt", leggings: "Leggings",
  beanie: "Beanie", cap: "Cap", backwards: "Backwards Cap", bucket: "Bucket Hat", tinfoil: "Tinfoil Hat",
  shades: "Shades", nerd: "Nerd Specs",
  sack: "Trash Sack", backpack: "Backpack",
  nude: "Nude", pink: "Pink", red: "Red", berry: "Berry", goth: "Goth",
  studs: "Studs", hoops: "Hoops",
};

export function defaultLook(): Look {
  return {
    gender: "male",
    skin: SKIN_TONES[2],
    build: "skinny",
    hair: "messy",
    hairColor: HAIR_COLORS[1],
    facial: "stubble",
    top: "hoodie",
    topColor: "#6b7280",
    bottom: "jeans",
    pantsColor: "#27272a",
    shoesColor: "#f8fafc",
    hat: "beanie",
    hatColor: "#b91c1c",
    glasses: "none",
    back: "sack",
    chain: false,
    makeup: "none",
    earrings: "none",
  };
}


const FEMALE_HAIR: readonly Hair[] = ["long", "ponytail", "bun", "pigtails", "bob", "braids", "afro", "messy"];
const MALE_HAIR: readonly Hair[] = ["bald", "buzz", "messy", "mohawk", "long", "mullet", "afro", "braids"];
const FEMALE_TOPS: readonly Top[] = ["crop", "tube", "tank", "tshirt", "hoodie", "jacket", "flannel"];
const MALE_TOPS: readonly Top[] = ["hoodie", "tshirt", "tank", "jacket", "flannel"];
const FEMALE_BOTTOMS: readonly Bottom[] = ["jeans", "ripped", "skirt", "leggings", "shorts", "sweats", "cargo"];
const MALE_BOTTOMS: readonly Bottom[] = ["jeans", "ripped", "sweats", "cargo", "shorts"];

/**
 * Random outfit. Simulation callers (rookie bots) must pass the seeded game
 * random source so authoritative server replay produces identical looks.
 */
export function randomLook(gender?: Look["gender"], random: () => number = Math.random): Look {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(random() * a.length)];
  gender ??= pick(GENDERS);
  const female = gender === "female";
  return {
    gender,
    skin: pick(SKIN_TONES),
    build: pick(BUILDS),
    hair: pick(female ? FEMALE_HAIR : MALE_HAIR),
    hairColor: pick(HAIR_COLORS),
    facial: female ? "none" : pick(FACIALS),
    top: pick(female ? FEMALE_TOPS : MALE_TOPS),
    topColor: pick(CLOTH_COLORS),
    bottom: pick(female ? FEMALE_BOTTOMS : MALE_BOTTOMS),
    pantsColor: pick(CLOTH_COLORS),
    shoesColor: pick(CLOTH_COLORS),
    hat: female && random() < 0.55 ? "none" : pick(HATS),
    hatColor: pick(CLOTH_COLORS),
    glasses: random() < 0.6 ? "none" : pick(GLASSES),
    back: pick(BACKS),
    chain: random() < 0.25,
    makeup: female ? pick(MAKEUPS) : "none",
    earrings: female ? (random() < 0.75 ? pick(["studs", "hoops"] as const) : "none") : random() < 0.2 ? "studs" : "none",
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

export function sanitizeLook(raw: unknown): Look {
  const d = defaultLook();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const color = (v: unknown, fb: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fb);
  const oneOf = <T extends string>(v: unknown, opts: readonly T[], fb: T): T => (typeof v === "string" && (opts as readonly string[]).includes(v) ? (v as T) : fb);
  return {
    gender: oneOf(r.gender, GENDERS, d.gender),
    skin: color(r.skin, d.skin),
    build: oneOf(r.build, BUILDS, d.build),
    hair: oneOf(r.hair, HAIRS, d.hair),
    hairColor: color(r.hairColor, d.hairColor),
    facial: oneOf(r.facial, FACIALS, d.facial),
    top: oneOf(r.top, TOPS, d.top),
    topColor: color(r.topColor, d.topColor),
    bottom: oneOf(r.bottom, BOTTOMS, d.bottom),
    pantsColor: color(r.pantsColor, d.pantsColor),
    shoesColor: color(r.shoesColor, d.shoesColor),
    hat: oneOf(r.hat, HATS, d.hat),
    hatColor: color(r.hatColor, d.hatColor),
    glasses: oneOf(r.glasses, GLASSES, d.glasses),
    back: oneOf(r.back, BACKS, d.back),
    chain: r.chain === true,
    makeup: oneOf(r.makeup, MAKEUPS, d.makeup),
    earrings: oneOf(r.earrings, EARRINGS, d.earrings),
  };
}

export function lookKey(l: Look) {
  return JSON.stringify(l);
}
