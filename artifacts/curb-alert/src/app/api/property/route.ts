import { NextResponse } from "next/server";
import { db } from "@/db";
import { players, properties } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { currentSeason } from "@/lib/season";
import { getWorld } from "@/lib/game/world";
import { LAB_CAP, LAB_COST, LAB_INTERVAL_MS } from "@/lib/game/types";
import { getPlayerByToken } from "@/lib/server/players";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { validateGameplay } from "@/lib/server/gameplay";
import { purchase, securityLevel, hasSecurityCameras } from "@/lib/game/commerce";
import { sanitizeLook } from "@/lib/game/look";
import { tutorialMetadata } from "@/lib/game/tutorial";
import { tradeLocks, tradeOf, tradeHistoryMetadata } from "@/lib/game/trading";
import { safetyMetadata } from "@/lib/server/trade-safety";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    token?: string; action?: string; buildingId?: number; state?: unknown; saveVersion?: number; inputs?: unknown; replayVersion?: unknown;
  };
  if (typeof body.action !== "string") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const season = currentSeason();
  const world = getWorld();
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

  // All mutations lock player first, then properties. A purchase, deduction,
  // lab timestamp and product credit either commit together or not at all.
  return db.transaction(async (tx) => {
    const [me] = await tx.select().from(players).where(eq(players.id, found.player.id)).for("update");
    const conflict = saveConflict(me, body.saveVersion);
    if (conflict) return conflict;
    if (tradeLocks(me.state, me.id)) return NextResponse.json({
      code: "TRADE_LOCKED", error: "Finish or cancel your trade in Friends before shopping.",
    }, { status: 409 });
    const deeds = await tx.select({ deed: properties, ownerState: players.state }).from(properties)
      .innerJoin(players, eq(players.id, properties.ownerId)).where(eq(properties.season, season));
    const verified = validateGameplay(me, body, deeds.map(({ deed: p, ownerState }) => ({
      ...p, security: securityLevel(ownerState, p.buildingId), cameras: hasSecurityCameras(ownerState, getWorld().buildings[p.buildingId]), ownerName: "", labCollectedAt: p.labCollectedAt?.getTime() ?? null,
    })));
    if (verified instanceof Response) return verified;
    const { state, simulation } = verified;
    if (state.trainingStep < 6) return fail("Finish training before using city properties.", 403);
    let cost = 0, amount = 0;
    let look = sanitizeLook(me.look);
    const now = Date.now();
    const collect = async (prop: typeof properties.$inferSelect) => {
      const last = prop.labCollectedAt?.getTime() ?? now;
      const produced = Math.max(0, Math.min(LAB_CAP, Math.floor((now - last) / LAB_INTERVAL_MS)));
      if (produced > 0) {
        const next = produced >= LAB_CAP ? now : last + produced * LAB_INTERVAL_MS;
        await tx.update(properties).set({ labCollectedAt: new Date(next) }).where(eq(properties.id, prop.id));
      }
      amount += produced;
    };
    if (body.action === "collectAll") {
      const mine = await tx.select().from(properties).where(and(
        eq(properties.season, season), eq(properties.ownerId, me.id), eq(properties.lab, true),
      )).orderBy(properties.id).for("update");
      for (const prop of mine) await collect(prop);
    } else {
      const b = typeof body.buildingId === "number" ? world.buildings[body.buildingId] : undefined;
      if (!b) return fail("Unknown building");
      if (body.action === "security" || body.action === "security_camera" || body.action?.startsWith("carry:") || body.action?.startsWith("food:") || body.action?.startsWith("clothes:")) {
        if (verified.inCar || Math.hypot(verified.x - b.doorX, verified.y - b.doorY) > 110) return fail("Walk up to the shop or home entrance.");
        const mine = deeds.some(p => p.deed.buildingId === b.id && p.deed.ownerId === me.id);
        try {
          const result = purchase(state, b, body.action, mine);
          cost = result.cost;
          if (result.clothing) look = sanitizeLook({ ...look, ...result.clothing });
        } catch (error) {
          return fail(error instanceof Error ? error.message : "Purchase failed.");
        }
      } else if (body.action === "buy") {
        if (!b.purchasable) return fail("The cops won't sell you their HQ.");
        if (state.cash < b.price) return fail("Not enough cash");
        const inserted = await tx.insert(properties).values({ season, buildingId: b.id, ownerId: me.id })
          .onConflictDoNothing().returning();
        if (!inserted.length) return fail("Someone already owns this", 409);
        cost = b.price;
      } else {
        const [prop] = await tx.select().from(properties)
          .where(and(eq(properties.season, season), eq(properties.buildingId, b.id))).for("update");
        if (!prop || prop.ownerId !== me.id) return fail("You don't own this", 403);
        if (body.action === "lab") {
          if (prop.lab) return fail("Already has a lab");
          if (state.cash < LAB_COST) return fail("Not enough cash");
          await tx.update(properties).set({ lab: true, labCollectedAt: new Date(now) }).where(eq(properties.id, prop.id));
          cost = LAB_COST;
        } else if (body.action === "collect") {
          if (!prop.lab) return fail("No lab here");
          await collect(prop);
        } else return fail("Unknown action");
      }
    }
    state.cash -= cost;
    state.product += amount;
    const version = saveVersion(me.state) + 1;
    await tx.update(players).set({
      state: { ...state, ...tutorialMetadata(me.state), ...safetyMetadata(me.state), ...tradeHistoryMetadata(me.state), _trade: tradeOf(me.state), _saveVersion: version, _simulation: simulation },
      look,
      x: verified.x, y: verified.y, angle: verified.angle, inCar: verified.inCar, lastSeen: new Date(),
    }).where(eq(players.id, me.id));
    return NextResponse.json({ ok: true, cost, amount, state, look, saveVersion: version });
  });
}
