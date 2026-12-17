import { NextResponse } from "next/server";
import { sanitizeState } from "@/lib/game/types";
import type { PlayerRow } from "./players";

// Metadata lives beside gameplay fields in JSONB so pre-version saves need no
// migration. Never trust a revision embedded in a client's state.
export function saveVersion(raw: unknown): number {
  const v = (raw as { _saveVersion?: unknown } | null)?._saveVersion;
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0;
}

export function saveConflict(player: PlayerRow, expected: unknown) {
  if (typeof expected === "number" && Number.isSafeInteger(expected) &&
      expected >= 0 && expected === saveVersion(player.state)) return null;
  return NextResponse.json({
    error: "Progress changed in another request or tab. Reload to use the latest save.",
    code: "SAVE_CONFLICT",
    saveVersion: saveVersion(player.state),
    state: sanitizeState(player.state),
    x: player.x, y: player.y,
  }, { status: 409 });
}
