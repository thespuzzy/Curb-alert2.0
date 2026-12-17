import { getWorld } from "@/lib/game/world";
import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { nextWipeAt } from "@/lib/season";
import { sanitizeLook } from "@/lib/game/look";
import { stateOf, type PlayerRow } from "./players";
import { saveVersion } from "./save-version";
import { simulationOf } from "@/lib/game/simulation";
import { db } from "@/db";
import { players, properties } from "@/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { compatibilityResponse } from "./gameplay";
import { securityLevel, hasSecurityCameras } from "@/lib/game/commerce";
import { tutorialStep } from "@/lib/game/tutorial";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [algo, saltHex, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function newToken() {
  return randomUUID() + randomUUID();
}

export function cleanName(raw: unknown) {
  return String(raw ?? "")
    .trim()
    .replace(/[^\w\- ]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 16);
}

export function validatePassword(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < 6) return "Password must be at least 6 characters";
  if (pw.length > 100) return "Password is too long";
  return null;
}

/** Simple in-memory brute-force limiter per key (name or IP). */
const attempts = new Map<string, { n: number; until: number }>();
export function rateLimited(key: string): boolean {
  const a = attempts.get(key);
  return !!a && a.n >= 8 && a.until > Date.now();
}
export function recordFail(key: string) {
  const a = attempts.get(key) ?? { n: 0, until: 0 };
  a.n = a.until < Date.now() ? 1 : a.n + 1;
  a.until = Date.now() + 5 * 60_000;
  attempts.set(key, a);
}
export function clearFails(key: string) {
  attempts.delete(key);
}

export async function sessionPayload(p: PlayerRow, wiped = false) {
  const simulation = simulationOf(p);
  // Ownership affects targets, break-ins and garage access on the first frame,
  // before the periodic sync has returned.
  const deeds = await db.select({
    buildingId: properties.buildingId, ownerId: properties.ownerId, ownerName: players.name,
    lab: properties.lab, labCollectedAt: properties.labCollectedAt, ownerState: players.state,
  }).from(properties).innerJoin(players, eq(players.id, properties.ownerId))
    .where(eq(properties.season, p.season));
  return {
    token: p.token,
    id: p.id,
    name: p.name,
    state: stateOf(p),
    saveVersion: saveVersion(p.state),
    tutorialStep: tutorialStep(p.state),
    simulation,
    owned: deeds.map(({ ownerState, ...d }) => ({ ...d, security: securityLevel(ownerState, d.buildingId), cameras: hasSecurityCameras(ownerState, getWorld().buildings[d.buildingId]), labCollectedAt: d.labCollectedAt?.getTime() ?? null })),
    look: sanitizeLook(p.look),
    hasLook: !!p.look,
    hasPassword: !!p.passwordHash,
    x: p.x,
    y: p.y,
    season: p.season,
    wipeAt: nextWipeAt(),
    wiped,
  };
}

/** Unknown saved formats must return a useful error, not an HTTP 500 or a
 * destructive bootstrap. Session reads/migrations never write a save revision. */
export async function sessionResponse(p: PlayerRow, wiped = false) {
  try { return NextResponse.json(await sessionPayload(p, wiped)); }
  catch (error) { return compatibilityResponse(error); }
}
