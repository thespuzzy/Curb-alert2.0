import { NextResponse } from "next/server";
import { Engine, type Owned } from "@/lib/game/engine";
import { sanitizeState } from "@/lib/game/types";
import { canonical, InvalidGameplay, replayInputs, simulationOf } from "@/lib/game/simulation";
import type { PlayerRow } from "./players";
import { GameplayCompatibilityError, REPLAY_VERSION, RUNTIME_VERSION, requireReplayVersion } from "@/lib/game/replay-version";
import { tutorialRequired, tutorialStep } from "@/lib/game/tutorial";

export function compatibilityResponse(error: unknown) {
  if (!(error instanceof GameplayCompatibilityError)) throw error;
  return NextResponse.json({
    error: error.message, code: error.code,
    replayVersion: REPLAY_VERSION, runtimeVersion: RUNTIME_VERSION,
  }, { status: 409 });
}

export function validateGameplay(saved: PlayerRow, body: { state?: unknown; inputs?: unknown; replayVersion?: unknown }, owned: Owned[]) {
  if (tutorialRequired(tutorialStep(saved.state))) {
    return NextResponse.json({ code: "TUTORIAL_REQUIRED", error: "Complete the new-character tutorial before playing." }, { status: 403 });
  }
  if (!body.state || typeof body.state !== "object" || Array.isArray(body.state)) {
    return NextResponse.json({ error: "Missing player snapshot" }, { status: 400 });
  }
  try {
    // Check before constructing the engine or interpreting a single input.
    // Version fields inside body.state/_simulation never confer authority.
    requireReplayVersion(body.replayVersion);
    const engine = new Engine(saved.id, sanitizeState(saved.state), saved.x, saved.y, {
      toast() {}, modal() {}, died() {}, busted() {}, heist() {},
    }, simulationOf(saved));
    engine.owned = new Map(owned.map(o => [o.buildingId, o]));
    const simulation = replayInputs(engine, body.inputs ?? [], Date.now(), saved.lastSeen.getTime());
    const state = sanitizeState(engine.state);
    const submitted = sanitizeState(body.state);
    const mismatch = (Object.keys(state) as (keyof typeof state)[])
      .find(key => canonical(submitted[key]) !== canonical(state[key]));
    if (mismatch) {
      throw new InvalidGameplay(`Player snapshot does not match verified gameplay (${mismatch})`);
    }
    return { state, simulation, x: engine.x, y: engine.y, angle: engine.angle, inCar: !!engine.car };
  } catch (error) {
    if (error instanceof GameplayCompatibilityError) return compatibilityResponse(error);
    if (!(error instanceof InvalidGameplay)) throw error;
    return NextResponse.json({
      error: `${error.message}. Reload to continue from the verified save.`,
      code: "INVALID_GAMEPLAY",
    }, { status: 422 });
  }
}
