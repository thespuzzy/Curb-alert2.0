import { NextResponse } from "next/server";
import { db } from "@/db";
import { players, properties } from "@/db/schema";
import { eq } from "drizzle-orm";
import { currentSeason, nextWipeAt } from "@/lib/season";
import { sanitizeState } from "@/lib/game/types";
import { getWorld } from "@/lib/game/world";

export const dynamic = "force-dynamic";

export async function GET() {
  const season = currentSeason();
  const world = getWorld();
  const [ps, props] = await Promise.all([
    db.select({ id: players.id, name: players.name, state: players.state }).from(players).where(eq(players.season, season)),
    db.select({ ownerId: properties.ownerId, buildingId: properties.buildingId, lab: properties.lab }).from(properties).where(eq(properties.season, season)),
  ]);
  const propVal = new Map<number, { value: number; count: number }>();
  for (const p of props) {
    const b = world.buildings[p.buildingId];
    const cur = propVal.get(p.ownerId) ?? { value: 0, count: 0 };
    cur.value += (b?.price ?? 0) + (p.lab ? 5000 : 0);
    cur.count += 1;
    propVal.set(p.ownerId, cur);
  }
  const rows = ps
    .map((p) => {
      const s = sanitizeState(p.state);
      const pv = propVal.get(p.id) ?? { value: 0, count: 0 };
      return { name: p.name, cash: s.cash + s.storage.cash, properties: pv.count, netWorth: s.cash + s.storage.cash + pv.value, xp: s.xp };
    })
    .sort((a, b) => b.netWorth - a.netWorth)
    .slice(0, 25);
  return NextResponse.json({ season, wipeAt: nextWipeAt(), rows });
}
