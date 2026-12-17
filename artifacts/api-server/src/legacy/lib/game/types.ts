import type { DistrictId } from "./world";
import { sanitizeSkills, skillBonus, type Skills } from "./skills";
import { CAR_MODELS, type CarModelId } from "./vehicles";
import { sanitizeTrashProgress, type TrashProgress } from "./trash-cooldowns";
import { sanitizeEquippedWeapon, sanitizeWeapons, type WeaponId } from "./weapons";
import { sanitizeVehicleCustom, vehicleStatMultipliers, type VehicleCustomization } from "./vehicle-custom";
import type { CrewPerkId } from "./crews";

export interface StoredVehicle {
  id: string;
  buildingId: number;
  model: CarModelId;
  color: string;
  hp: number;
  custom?: VehicleCustomization;
}

export interface HouseBox { id: number; x: number; y: number; items: Record<string, number> }
export const HOUSE_BOX_LIMIT = 5;
export const HOUSE_BOX_CAPACITY = 200;

export interface PlayerStats {
  trash: number;
  curbs: number;
  pickpockets: number;
  breakins: number;
  cars: number;
  kills: number;
  cops: number;
  busts: number;
  deaths: number;
  ods: number;
  chops: number;
  mods: number;
  bounties: number;
  races: number;
  coopOps: number;
}

export interface PlayerState extends TrashProgress {
  crewId: string | null;
  crewTag: string | null;
  crewColor: string | null;
  crewPerks: CrewPerkId[];
  trainingStep: number;
  trainingProgress: number;
  skills: Skills;
  cash: number;
  health: number;
  tweak: number;
  meth: number;
  laced: number;
  product: number;
  narcan: number;
  ammo: number;
  weapons: WeaponId[];
  equippedWeapon: WeaponId;
  stars: number;
  xp: number;
  inventory: Record<string, number>;
  loyalty: Record<string, number>;
  missions: Record<string, number>;
  done: string[];
  stats: PlayerStats;
  storage: Storage;
  houseBoxes: Record<string, HouseBox[]>;
  upgrades: string[];
  cartEquipped: boolean;
  homeSecurity: Record<string, number>;
  homeCameras: Record<string, number>;
  ownedClothes: string[];
  garage: StoredVehicle[];
  vehicleModel: CarModelId | null;
  activeVehicleCustom: VehicleCustomization | null;
}

export interface Storage {
  items: Record<string, number>;
  cash: number;
  meth: number;
  product: number;
  ammo: number;
}

export function defaultState(): PlayerState {
  return {
    crewId: null, crewTag: null, crewColor: null, crewPerks: [],
    trainingStep: 6,
    trainingProgress: 0,
    skills: sanitizeSkills(null),
    cash: 40,
    health: 100,
    tweak: 50,
    meth: 0,
    laced: 0,
    product: 0,
    narcan: 0,
    ammo: 0,
    weapons: ["fists"],
    equippedWeapon: "fists",
    stars: 0,
    xp: 0,
    inventory: {},
    loyalty: {},
    missions: {},
    done: [],
    stats: {
      trash: 0,
      curbs: 0,
      pickpockets: 0,
      breakins: 0,
      cars: 0,
      kills: 0,
      cops: 0,
      busts: 0,
      deaths: 0,
      ods: 0,
      chops: 0,
      mods: 0,
      bounties: 0,
      races: 0,
      coopOps: 0,
    },
    storage: { items: {}, cash: 0, meth: 0, product: 0, ammo: 0 },
    houseBoxes: {},
    upgrades: [],
    cartEquipped: false,
    homeSecurity: {},
    homeCameras: {},
    ownedClothes: [],
    garage: [],
    vehicleModel: null,
    activeVehicleCustom: null,
    trashClock: 0,
    trashCooldowns: {},
  };
}

export function sanitizeState(raw: unknown): PlayerState {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<PlayerState>;
  const num = (v: unknown, d: number, min = 0, max = 1e12) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
  const rec = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (typeof val === "number" && Number.isFinite(val) && k.length < 40) out[k] = val;
      }
    }
    return out;
  };
  const stats = { ...base.stats };
  if (r.stats && typeof r.stats === "object") {
    for (const k of Object.keys(stats) as (keyof PlayerStats)[]) {
      stats[k] = num((r.stats as unknown as Record<string, unknown>)[k], 0);
    }
  }
  const st = (r.storage && typeof r.storage === "object" ? r.storage : {}) as Partial<Storage>;
  const houseBoxes: Record<string, HouseBox[]> = {};
  if (r.houseBoxes && typeof r.houseBoxes === "object" && !Array.isArray(r.houseBoxes)) {
    for (const [building, rawBoxes] of Object.entries(r.houseBoxes).slice(0, 500)) {
      if (!/^\d+$/.test(building) || !Array.isArray(rawBoxes)) continue;
      const ids = new Set<number>();
      const boxes: HouseBox[] = [];
      for (const box of rawBoxes) {
        if (!box || typeof box !== "object" || !Number.isSafeInteger(box.id) || box.id < 0 || box.id >= HOUSE_BOX_LIMIT || ids.has(box.id) || !Number.isFinite(box.x) || !Number.isFinite(box.y) || box.x < 5 || box.x > 95 || box.y < 10 || box.y > 90) continue;
        const items: Record<string, number> = {};
        for (const [key, value] of Object.entries(rec(box.items))) {
          if (Object.hasOwn(ITEMS, key) && Number.isSafeInteger(value) && value > 0 && value <= 1000000) items[key] = value;
        }
        ids.add(box.id); boxes.push({ id: box.id, x: box.x, y: box.y, items });
        if (boxes.length === HOUSE_BOX_LIMIT) break;
      }
      if (boxes.length) houseBoxes[building] = boxes;
    }
  }
  const weapons = sanitizeWeapons(r.weapons);
  return {
    ...sanitizeTrashProgress(raw),
    crewId: typeof r.crewId === "string" ? r.crewId.slice(0, 64) : null,
    crewTag: typeof r.crewTag === "string" ? r.crewTag.slice(0, 5) : null,
    crewColor: typeof r.crewColor === "string" && /^#[a-f\d]{6}$/i.test(r.crewColor) ? r.crewColor : null,
    crewPerks: Array.isArray(r.crewPerks) ? [...new Set(r.crewPerks.filter(p => ["respect", "chop", "convoy", "bounties"].includes(p)))] : [],
    trainingStep: Math.floor(num(r.trainingStep, 6, 0, 6)),
    trainingProgress: num(r.trainingProgress, 0, 0, 360),
    skills: sanitizeSkills(r.skills),
    houseBoxes,
    storage: {
      items: rec(st.items),
      cash: Math.floor(num(st.cash, 0)),
      meth: Math.floor(num(st.meth, 0)),
      product: Math.floor(num(st.product, 0)),
      ammo: Math.floor(num(st.ammo, 0)),
    },
    upgrades: Array.isArray(r.upgrades) ? r.upgrades.filter((u): u is string => typeof u === "string" && Object.hasOwn(UPGRADES, u)) : [],
    // Previously purchased carts were always active. Missing flags retain that
    // capacity, including for old saves already carrying more than a bag holds.
    cartEquipped: Array.isArray(r.upgrades) && r.upgrades.includes("cart") && r.cartEquipped !== false,
    homeSecurity: Object.fromEntries(Object.entries(rec(r.homeSecurity)).filter(([k, v]) => /^\d+$/.test(k) && Number.isInteger(v) && v >= 1 && v <= 3)),
    homeCameras: Object.fromEntries(Object.entries(rec(r.homeCameras)).filter(([k, v]) => /^\d+$/.test(k) && v === 1)),
    ownedClothes: Array.isArray(r.ownedClothes) ? [...new Set(r.ownedClothes.filter((v): v is string => typeof v === "string" && v.length < 40))].slice(0, 100) : [],
    vehicleModel: typeof r.vehicleModel === "string" && Object.hasOwn(CAR_MODELS, r.vehicleModel) ? r.vehicleModel : null,
    activeVehicleCustom: r.activeVehicleCustom && typeof r.activeVehicleCustom === "object" ? sanitizeVehicleCustom(r.activeVehicleCustom) : null,
    garage: Array.isArray(r.garage) ? r.garage.filter((v): v is StoredVehicle =>
      !!v && typeof v === "object" && typeof v.id === "string" && v.id.length < 80 &&
      Number.isInteger(v.buildingId) && typeof v.model === "string" && Object.hasOwn(CAR_MODELS, v.model) &&
      typeof v.color === "string" && /^#[0-9a-f]{6}$/i.test(v.color) &&
      Number.isFinite(v.hp) && v.hp > 0
    ).slice(0, 60).map(v => {
      const custom = v.custom ? sanitizeVehicleCustom(v.custom) : undefined;
      const maxHp = Math.round(CAR_MODELS[v.model].hp * vehicleStatMultipliers(custom).hpMul);
      return { id: v.id, buildingId: v.buildingId, model: v.model, color: v.color, hp: Math.min(v.hp, maxHp), ...(custom ? { custom } : {}) };
    }) : [],
    cash: Math.floor(num(r.cash, base.cash)),
    health: num(r.health, 100, 0, 100),
    tweak: num(r.tweak, 50, 0, 100),
    meth: Math.floor(num(r.meth, 0)),
    laced: Math.floor(num(r.laced, 0)),
    product: Math.floor(num(r.product, 0)),
    narcan: Math.floor(num(r.narcan, 0)),
    ammo: Math.floor(num(r.ammo, 0)),
    weapons,
    equippedWeapon: sanitizeEquippedWeapon(r.equippedWeapon, weapons),
    stars: Math.floor(num(r.stars, 0, 0, 5)),
    xp: Math.floor(num(r.xp, 0)),
    inventory: rec(r.inventory),
    loyalty: rec(r.loyalty),
    missions: rec(r.missions),
    done: Array.isArray(r.done) ? r.done.filter((d): d is string => typeof d === "string").slice(0, 200) : [],
    stats,
  };
}

export interface ItemDef {
  name: string;
  emoji: string;
  value: number;
  /** weight units — your bag has limited capacity */
  w: number;
}

export const FOOD = {
  apple: { name: "Fresh apple", price: 4, heal: 15, w: 1, emoji: "🍎" },
  sandwich: { name: "Deli sandwich", price: 10, heal: 40, w: 1, emoji: "🥪" },
  meal: { name: "Hot meal", price: 20, heal: 75, w: 2, emoji: "🍱" },
} as const;

export function carriedFood(key: string) {
  const id = key.startsWith("food_") ? key.slice(5) : "";
  return Object.hasOwn(FOOD, id) ? FOOD[id as keyof typeof FOOD] : undefined;
}
export const isFood = (key: string) => key === "hotdog" || !!carriedFood(key);

export const ITEMS: Record<string, ItemDef> = {
  ...Object.fromEntries(Object.entries(FOOD).map(([id, food]) =>
    [`food_${id}`, { name: food.name, emoji: food.emoji, value: 0, w: food.w }])),
  screwdriver: { name: "Screwdriver", emoji: "🪛", value: 20, w: 1 },
  jiggler: { name: "Car Jiggler", emoji: "🔧", value: 90, w: 1 },
  ...Object.fromEntries(Object.values(CAR_MODELS).filter(m => m.id !== "bicycle").map(m =>
    [`keys_${m.id}`, { name: `${m.name} Keys`, emoji: "🔑", value: 75, w: 1 }]
  )),
  copper: { name: "Copper Wire", emoji: "🧵", value: 14, w: 2 },
  spool: { name: "Copper Spool", emoji: "🌀", value: 120, w: 8 },
  phone: { name: "Cracked Phone", emoji: "📱", value: 22, w: 1 },
  bikeparts: { name: "Bike Parts", emoji: "🚲", value: 18, w: 3 },
  xbox: { name: "Busted Xbox", emoji: "🎮", value: 55, w: 3 },
  console: { name: "Game Console", emoji: "🕹️", value: 280, w: 3 },
  cans: { name: "Bag of Cans", emoji: "🥫", value: 6, w: 1 },
  shoes: { name: "One Shoe", emoji: "👟", value: 3, w: 1 },
  sneakers: { name: "Fresh Sneakers", emoji: "👟", value: 120, w: 2 },
  toaster: { name: "Toaster", emoji: "🍞", value: 12, w: 3 },
  microwave: { name: "Microwave", emoji: "📦", value: 40, w: 5 },
  lotto: { name: "Scratch Tickets", emoji: "🎟️", value: 25, w: 1 },
  couch: { name: "Stained Couch", emoji: "🛋️", value: 70, w: 15 },
  fridge: { name: "Mini Fridge", emoji: "🧊", value: 110, w: 12 },
  tv: { name: "Flat Screen TV", emoji: "📺", value: 160, w: 8 },
  lamp: { name: "Lamp", emoji: "💡", value: 25, w: 3 },
  chair: { name: "Office Chair", emoji: "🪑", value: 40, w: 5 },
  treadmill: { name: "Treadmill", emoji: "🏃", value: 160, w: 18 },
  toys: { name: "Box of Toys", emoji: "🧸", value: 45, w: 3 },
  clothes: { name: "Bag of Clothes", emoji: "👕", value: 30, w: 2 },
  jewelry: { name: "Jewelry Box", emoji: "💍", value: 220, w: 1 },
  laptop: { name: "Laptop", emoji: "💻", value: 300, w: 2 },
  tablet: { name: "Tablet", emoji: "📲", value: 150, w: 1 },
  wallet: { name: "Wallet", emoji: "👛", value: 35, w: 1 },
  watch: { name: "Fancy Watch", emoji: "⌚", value: 400, w: 1 },
  speaker: { name: "Bluetooth Speaker", emoji: "🔊", value: 60, w: 2 },
  painting: { name: "Oil Painting", emoji: "🖼️", value: 650, w: 6 },
  vase: { name: "Antique Vase", emoji: "🏺", value: 380, w: 5 },
  silverware: { name: "Silverware", emoji: "🍴", value: 160, w: 3 },
  golfclubs: { name: "Golf Clubs", emoji: "🏌️", value: 220, w: 8 },
  guitar: { name: "Guitar", emoji: "🎸", value: 180, w: 5 },
  drone: { name: "Drone", emoji: "🛸", value: 250, w: 3 },
  perfume: { name: "Perfume", emoji: "🧴", value: 80, w: 1 },
  piggybank: { name: "Piggy Bank", emoji: "🐷", value: 45, w: 2 },
  smokes: { name: "Carton of Smokes", emoji: "🚬", value: 70, w: 2 },
  energy: { name: "Energy Drinks", emoji: "🥤", value: 15, w: 2 },
  monitor: { name: "Monitor", emoji: "🖥️", value: 120, w: 5 },
  printer: { name: "Printer", emoji: "🖨️", value: 35, w: 6 },
  espresso: { name: "Espresso Machine", emoji: "☕", value: 200, w: 6 },
  harddrive: { name: "Hard Drive", emoji: "💾", value: 90, w: 1 },
  powertools: { name: "Power Tools", emoji: "🔧", value: 260, w: 6 },
  generator: { name: "Generator", emoji: "⚙️", value: 420, w: 16 },
  pills: { name: "Pill Bottles", emoji: "💊", value: 120, w: 1 },
  goldchain: { name: "Gold Chain", emoji: "📿", value: 500, w: 1 },
  hotdog: { name: "Casper's Hot Dog", emoji: "🌭", value: 0, w: 1 },
};

export const BASE_CAPACITY = 30;

export const UPGRADES: Record<string, { name: string; emoji: string; price: number; desc: string }> = {
  duffel: { name: "Duffel Bag", emoji: "👜", price: 350, desc: "+25 carry capacity" },
  cart: { name: "Shopping Cart", emoji: "🛒", price: 900, desc: "+60 capacity while equipped; uses your carried inventory" },
  crowbar: { name: "Crowbar", emoji: "🪛", price: 250, desc: "Break into places 40% faster, fewer alarms" },
  gloves: { name: "Burglar Gloves", emoji: "🧤", price: 500, desc: "Grab loot 30% faster, longer before cops show" },
};

export function capacityOf(s: { upgrades: string[]; skills?: Skills; cartEquipped?: boolean }) {
  const base = BASE_CAPACITY + (s.upgrades.includes("duffel") ? 25 : 0) + (s.upgrades.includes("cart") && s.cartEquipped !== false ? 60 : 0);
  return base * (1 + skillBonus(s.skills, "scavenging"));
}

export function weightOf(items: Record<string, number>) {
  let w = 0;
  for (const [k, n] of Object.entries(items)) w += (ITEMS[k]?.w ?? 1) * n;
  return w;
}

export type GameEventType =
  | "trash"
  | "curb"
  | "charity"
  | "pickpocket"
  | "breakin"
  | "steal"
  | "attack"
  | "cop"
  | "buy"
  | "dealer_trade"
  | "dealer_product"
  | "sell"
  | "escape"
  | "chop"
  | "weapon_ko"
  | "mod_car"
  | "player_bounty"
  | "player_race"
  | "player_coop"
  | "player_tag"
  | "player_breakin";

export interface MissionDef {
  multiplayer?: boolean;
  dealerId?: string;
  /** Dealer errands: hidden until this loyalty is reached, then count city-wide. */
  minLoyalty?: number;
  id: string;
  district: DistrictId;
  title: string;
  desc: string;
  type: GameEventType;
  count: number;
  reward: number;
  xp: number;
}

export const MISSIONS: MissionDef[] = [
  { id: "dealer_mustang_connect", dealerId: "bigdee", district: "skidrow", title: "Mustang Mike: Solid Connection", desc: "Buy from Mustang Mike in three transactions", type: "buy", count: 3, reward: 300, xp: 45 },
  { id: "dealer_scott_trade", dealerId: "spooky", district: "skidrow", title: "Scott: Street Barter", desc: "Make two eligible item trades with Scott", type: "dealer_trade", count: 2, reward: 350, xp: 55 },
  { id: "dealer_remy_product", dealerId: "tweety", district: "downtown", title: "Remy: Lab Connection", desc: "Sell your lab-made product to Remy", type: "dealer_product", count: 1, reward: 500, xp: 75 },
  { id: "remy_errand_runner", dealerId: "tweety", minLoyalty: 5, district: "downtown", title: "Remy: Errand Runner", desc: "Remy trusts you now. Steal 2 cars for his crew", type: "steal", count: 2, reward: 650, xp: 80 },
  { id: "remy_house_call", dealerId: "tweety", minLoyalty: 5, district: "downtown", title: "Remy: House Call", desc: "Break into 2 places Remy pointed out to you", type: "breakin", count: 2, reward: 800, xp: 100 },
  { id: "remy_strip_it", dealerId: "tweety", minLoyalty: 8, district: "downtown", title: "Remy: Strip It Down", desc: "Chop 2 stolen cars so Remy's crew can move the parts", type: "chop", count: 2, reward: 1200, xp: 150 },
  { id: "mp1", district: "skidrow", title: "Street Bounty Hunter", desc: "Drop two wanted rival players in verified street combat", type: "player_bounty", count: 2, reward: 750, xp: 110, multiplayer: true },
  { id: "mp2", district: "downtown", title: "Pink Slip Fever", desc: "Win two accepted head-to-head checkpoint races", type: "player_race", count: 2, reward: 900, xp: 130, multiplayer: true },
  { id: "mp3", district: "eastside", title: "Crew Up & Eat", desc: "Complete three street handoffs with other players", type: "player_coop", count: 3, reward: 550, xp: 85, multiplayer: true },
  { id: "mp4", district: "industrial", title: "Trap House Takeover", desc: "Complete two break-ins at a property owned by another player", type: "player_breakin", count: 2, reward: 800, xp: 120, multiplayer: true },
  { id: "mp5", district: "industrial", title: "Road Rage Rivalry", desc: "Land three verified weapon hits on rival players", type: "player_tag", count: 3, reward: 600, xp: 90, multiplayer: true },
  { id: "sr5", district: "skidrow", title: "Armed & Dangerous", desc: "Drop four targets on Skid Row using a weapon", type: "weapon_ko", count: 4, reward: 380, xp: 55 },
  { id: "dt5", district: "downtown", title: "Midnight Club", desc: "Customize a vehicle with paint, aero, neon or upgrades", type: "mod_car", count: 1, reward: 420, xp: 60 },
  { id: "dt1", district: "downtown", title: "Lunch Rush", desc: "Pickpocket 5 suits in Downtown", type: "pickpocket", count: 5, reward: 300, xp: 50 },
  { id: "dt2", district: "downtown", title: "Dumpster Diva", desc: "Dig through 8 trash bins in Downtown", type: "trash", count: 8, reward: 150, xp: 30 },
  { id: "dt3", district: "downtown", title: "Hot Wheels", desc: "Steal 2 cars in Downtown", type: "steal", count: 2, reward: 400, xp: 60 },
  { id: "sr1", district: "skidrow", title: "Welcome to the Row", desc: "Dig through 5 trash bins on Skid Row", type: "trash", count: 5, reward: 80, xp: 20 },
  { id: "sr2", district: "skidrow", title: "Make a Connect", desc: "Buy from a Skid Row dealer 3 times", type: "buy", count: 3, reward: 120, xp: 30 },
  { id: "sr3", district: "skidrow", title: "Street Cred", desc: "Throw hands 5 times on Skid Row", type: "attack", count: 5, reward: 150, xp: 40 },
  { id: "es1", district: "eastside", title: "Block Party", desc: "Pickpocket 4 people on the Eastside", type: "pickpocket", count: 4, reward: 220, xp: 40 },
  { id: "es2", district: "eastside", title: "Scrapper", desc: "Sell junk at an Eastside pawn shop 3 times", type: "sell", count: 3, reward: 200, xp: 40 },
  { id: "es4", district: "eastside", title: "Chop Shop Hustle", desc: "Sell 2 stolen cars to an Eastside chop shop", type: "chop", count: 2, reward: 600, xp: 80 },
  { id: "dt4", district: "downtown", title: "Valet Service", desc: "Chop a stolen car Downtown", type: "chop", count: 1, reward: 400, xp: 60 },
  { id: "sr4", district: "skidrow", title: "Parts Is Parts", desc: "Chop a car on Skid Row", type: "chop", count: 1, reward: 250, xp: 40 },
  { id: "up4", district: "uptown", title: "Luxury Liberation", desc: "Steal 2 cars in Uptown", type: "steal", count: 2, reward: 700, xp: 90 },
  { id: "pw4", district: "pinewood", title: "Driveway Shopping", desc: "Steal 2 cars in Pinewood", type: "steal", count: 2, reward: 450, xp: 60 },
  { id: "es3", district: "eastside", title: "Joyride", desc: "Steal 3 cars on the Eastside", type: "steal", count: 3, reward: 500, xp: 70 },
  { id: "in1", district: "industrial", title: "Copper Fever", desc: "Dig through 10 bins in the Industrial zone", type: "trash", count: 10, reward: 250, xp: 40 },
  { id: "in2", district: "industrial", title: "Night Shift", desc: "Break into 2 warehouses", type: "breakin", count: 2, reward: 600, xp: 80 },
  { id: "in3", district: "industrial", title: "Pig Problem", desc: "Punch 3 cops in the Industrial zone", type: "cop", count: 3, reward: 500, xp: 80 },
  { id: "up1", district: "uptown", title: "Rich Pickings", desc: "Break into 3 Uptown mansions", type: "breakin", count: 3, reward: 1500, xp: 150 },
  { id: "up2", district: "uptown", title: "Fancy Curbs", desc: "Grab 4 Uptown curb alerts", type: "curb", count: 4, reward: 400, xp: 60 },
  { id: "up3", district: "uptown", title: "The Great Escape", desc: "Lose a 2+ star wanted level in Uptown", type: "escape", count: 1, reward: 800, xp: 100 },
  { id: "pw1", district: "pinewood", title: "Curb Crawler", desc: "Grab 5 curb alerts in Pinewood", type: "curb", count: 5, reward: 300, xp: 50 },
  { id: "pw2", district: "pinewood", title: "Unholy", desc: "Swipe a charity curb alert in Pinewood", type: "charity", count: 1, reward: 250, xp: 50 },
  { id: "pw3", district: "pinewood", title: "Porch Pirate", desc: "Break into 2 Pinewood houses", type: "breakin", count: 2, reward: 500, xp: 70 },
  { id: "mh1", district: "maple", title: "Garage Sale Season", desc: "Grab 6 curb alerts in Maple Heights", type: "curb", count: 6, reward: 350, xp: 60 },
  { id: "mh2", district: "maple", title: "Soccer Mom Panic", desc: "Pickpocket 3 people in Maple Heights", type: "pickpocket", count: 3, reward: 250, xp: 50 },
  { id: "mh3", district: "maple", title: "Neighborhood Watch", desc: "Lose a 2+ star wanted level in Maple Heights", type: "escape", count: 1, reward: 700, xp: 90 },
];

/** Loyalty-gated dealer errands stay locked (not countable or trackable) until earned. */
export function missionUnlocked(m: MissionDef, state: Pick<PlayerState, "loyalty">): boolean {
  return !m.minLoyalty || !m.dealerId || (state.loyalty[m.dealerId] ?? 0) >= m.minLoyalty;
}

export const LAB_COST = 5000;
export const LAB_INTERVAL_MS = 45000;
export const LAB_CAP = 30;
