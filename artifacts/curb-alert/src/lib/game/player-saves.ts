import type { Engine } from "./engine";
import type { PlayerState, HouseBox } from "./types";
import { pendingInputs, acknowledgeInputs } from "./simulation";
import { REPLAY_VERSION } from "./replay-version";
import type { Look } from "./look";
import type { TradeView, TradeHistoryPage } from "./trading";
import type { CrewDirectory } from "./crews";
import type { StreetDirectory } from "./street-rivals";

type SyncResult = Parameters<Engine["applySync"]>[0] & {
  saveVersion: number; wiped?: boolean; state?: PlayerState;
  x: number; y: number; season: string; wipeAt: number; trashProgress?: unknown;
  tradeInviteName?: string | null;
};
type PropertyResult = { saveVersion: number; cost: number; amount: number; state?: PlayerState; look?: Look };
export type SaveStatus = "saving" | "saved" | "error" | "conflict" | "unauthorized" | "trading";

/** One writer per running game. Never rebase a stale snapshot onto a new
 * revision: cash spending, inventory removals and garage transfers aren't
 * mergeable. A conflict requires a fresh session from the server. */
export class PlayerSaves {
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private syncing: Promise<SyncResult> | null = null;
  private acknowledged: string | null = null;
  status: SaveStatus = "saving";
  blocked = false;
  tradeHeld = false;
  private beforeTradePaused = false;
  get currentEngine() { return this.engine; }
  get pausedBeforeTrade() { return this.tradeHeld ? this.beforeTradePaused : this.engine.paused; }

  constructor(
    private engine: Engine,
    private token: string,
    private version: number,
    private onConflict: (reason?: string) => void,
    private onStatus: (status: SaveStatus) => void = () => {},
  ) {}

  private report(status: SaveStatus) {
    if (this.status === status) return;
    this.status = status;
    this.onStatus(status);
  }

  private holdTrade(hold: boolean) {
    if (hold === this.tradeHeld) return;
    this.tradeHeld = hold;
    if (hold) {
      this.beforeTradePaused = this.engine.paused;
      this.engine.paused = true;
      this.report("trading");
    } else if (!this.blocked) {
      this.engine.paused = this.beforeTradePaused;
      this.report("saved");
    }
  }

  private progress() {
    const { x, y, angle, inCar, state } = this.snapshot();
    return JSON.stringify({ x, y, angle, inCar, state });
  }

  get hasUnsavedChanges() {
    return this.status !== "saved" || this.progress() !== this.acknowledged;
  }

  // React can replay engine setup in development. Retain the writer/revision
  // across that replay, including any request already in flight.
  attach(engine: Engine) {
    this.engine = engine;
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    this.pending++;
    const result = this.tail.then(() => {
      if (this.blocked) throw new Error("Reload to use the latest save.");
      return work();
    });
    this.tail = result.catch(() => {});
    return result.finally(() => { this.pending--; });
  }

  private snapshot() {
    const e = this.engine;
    return { token: this.token, saveVersion: this.version,
      replayVersion: REPLAY_VERSION,
      x: e.x, y: e.y, angle: e.angle, inCar: !!e.car, state: e.state, inputs: pendingInputs(e) };
  }

  private async request<T extends { saveVersion: number }>(path: string, extra = {}): Promise<T> {
    const progress = this.progress();
    const snapshot = this.snapshot();
    const r = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...snapshot, ...extra }),
      // Startup can block the browser's main thread while WebGL compiles.
      // Do not abort a committed save merely because its response was delayed
      // behind renderer initialization, then retry with the old revision.
      signal: AbortSignal.timeout(120000),
    });
    // Error pages may be HTML or empty; an HTTP failure is never a saved game.
    const d = await r.json().catch(() => null);
    if (r.status === 401) {
      this.report("unauthorized");
      throw new Error("unauthorized");
    }
    if (!d && !r.ok) throw new Error(`Save failed (HTTP ${r.status})`);
    if (!d) throw new Error("Invalid save response");
    if (d.code === "TRADE_LOCKED") {
      this.holdTrade(true);
      throw new Error(d.error);
    }
    if (["SAVE_CONFLICT", "INVALID_GAMEPLAY", "CLIENT_REFRESH_REQUIRED", "SAVE_RUNTIME_INCOMPATIBLE"].includes(d.code)) {
      this.blocked = true;
      this.engine.paused = true;
      this.report("conflict");
      this.onConflict(d.error);
      // Even a malformed success response must never acknowledge blocked inputs.
      throw new Error(d.error ?? "Reload to continue from the verified save.");
    }
    if (!r.ok) throw new Error(d.error ?? `Save failed (HTTP ${r.status})`);
    if (!Number.isSafeInteger(d.saveVersion) || d.saveVersion < 0) throw new Error("Invalid save revision");
    this.version = d.saveVersion;
    acknowledgeInputs(this.engine, snapshot.inputs.length);
    if (d.wiped) {
      this.blocked = true;
      this.engine.paused = true;
    }
    if (path === "/api/sync") this.acknowledged = progress;
    return d as T;
  }

  sync(): Promise<SyncResult> {
    if (this.tradeHeld) return Promise.reject(new Error("Finish or cancel your trade in Friends."));
    // Coalesce timer and interaction syncs; capture state only after any
    // preceding property action has updated both server and local balances.
    if (!this.syncing) {
      this.syncing = this.enqueue(async () => {
        // Keep the last acknowledgement/outage visible during background retries.
        // Announcing Saving every second would repeatedly interrupt screen readers.
        try {
          const d = await this.request<SyncResult>("/api/sync");
          this.report("saved");
          return d;
        } catch (error) {
          if (!this.blocked && !this.tradeHeld && this.status !== "unauthorized") this.report("error");
          throw error;
        }
      })
        .finally(() => { this.syncing = null; });
    }
    return this.syncing;
  }

  async crewList(): Promise<CrewDirectory> {
    const r = await fetch("/api/crews", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: this.token, action: "list" }),
      signal: AbortSignal.timeout(10000), cache: "no-store",
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error ?? "Could not load street crews.");
    return d;
  }

  async streetList(): Promise<StreetDirectory> {
    const r = await fetch("/api/street", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: this.token, action: "list" }), signal: AbortSignal.timeout(10000), cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error ?? "Could not load street races.");
    return d;
  }

  street(action: string, extra: Record<string, unknown> = {}): Promise<StreetDirectory> {
    return this.enqueue(async () => {
      const wasPaused = this.engine.paused;
      this.engine.paused = true; this.engine.savingProperty = true;
      try {
        const d = await this.request<StreetDirectory & { state: PlayerState; saveVersion: number }>("/api/street", { ...extra, action });
        this.engine.state = d.state; this.acknowledged = this.progress(); this.report("saved");
        return d;
      } finally {
        this.engine.savingProperty = false;
        if (!this.blocked && !this.tradeHeld) this.engine.paused = wasPaused;
      }
    });
  }

  crew(action: string, extra: Record<string, unknown> = {}): Promise<CrewDirectory> {
    return this.enqueue(async () => {
      const wasPaused = this.engine.paused;
      this.engine.paused = true; this.engine.savingProperty = true;
      try {
        const d = await this.request<CrewDirectory & { state: PlayerState; saveVersion: number }>("/api/crews", { ...extra, action });
        this.engine.state = d.state;
        this.acknowledged = this.progress(); this.report("saved");
        return d;
      } finally {
        this.engine.savingProperty = false;
        if (!this.blocked && !this.tradeHeld) this.engine.paused = wasPaused;
      }
    });
  }

  raid(action: "inspect" | "take", buildingId: number, extra: Record<string, unknown> = {}): Promise<{ boxes: HouseBox[] }> {
    return this.enqueue(async () => {
      const wasPaused = this.engine.paused;
      this.engine.paused = true; this.engine.savingProperty = true;
      try {
        const d = await this.request<{ saveVersion: number; state: PlayerState; boxes: HouseBox[] }>("/api/raid", { ...extra, action, buildingId });
        this.engine.state = d.state;
        this.acknowledged = this.progress(); this.report("saved");
        return d;
      } finally {
        this.engine.savingProperty = false;
        if (!this.blocked && !this.tradeHeld) this.engine.paused = wasPaused;
      }
    });
  }

  property(action: string, buildingId?: number): Promise<PropertyResult> {
    return this.enqueue(async () => {
      const wasPaused = this.engine.paused;
      this.engine.paused = true;
      this.engine.savingProperty = true;
      try {
        const d = await this.request<PropertyResult>("/api/property", { action, buildingId });
        if (d.state) this.engine.state = d.state;
        else {
          this.engine.state.cash -= d.cost;
          this.engine.state.product += d.amount;
        }
        if (d.look) this.engine.look = d.look;
        return d;
      } finally {
        this.engine.savingProperty = false;
        if (!this.blocked && !this.tradeHeld) this.engine.paused = wasPaused;
      }
    });
  }

  trade(action: string, extra: Record<string, unknown> = {}): Promise<{ trade: TradeView | null }> {
    return this.enqueue(async () => {
      // Flush the same verified input journal as every other economic action.
      // Neither accepting nor inviting can attach a newer revision to old inputs.
      if ((action === "invite" || action === "accept") && !this.tradeHeld) {
        await this.request<SyncResult>("/api/sync");
      }
      const r = await fetch("/api/trade", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...extra, action, token: this.token, saveVersion: this.version }),
        signal: AbortSignal.timeout(10000),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) {
        if (d?.code === "SAVE_CONFLICT") {
          this.blocked = true;
          this.engine.paused = true;
          this.report("conflict");
          this.onConflict(d.error);
        }
        throw new Error(d?.error ?? "Could not contact the trade server.");
      }
      const t = d.trade as TradeView | null;
      if (t?.status === "completed" && d.saveVersion !== this.version) {
        // The other party may have committed this transfer. Never acknowledge
        // its revision on top of this tab's pre-transfer snapshot.
        this.blocked = true;
        this.engine.paused = true;
        this.report("conflict");
        this.onConflict("Trade completed. Reload to load your new inventory safely.");
      }
      this.holdTrade(!!t && (t.status === "negotiating" || (t.status === "invited" && t.inviter === this.engine.myId)));
      return { trade: t };
    });
  }

  /** A receipt read must not release trade holds or adopt a newer save version. */
  async tradeHistory(before?: string): Promise<TradeHistoryPage> {
    const r = await fetch("/api/trade", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "history", token: this.token, before }),
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error(d?.error ?? "Could not load trade history. Try again.");
    return d as TradeHistoryPage;
  }

  flush() {
    // No response is available for a beacon. Don't race it with a request whose
    // outcome/revision isn't known yet, or send anything from a conflicted tab.
    if (this.blocked || this.tradeHeld || this.pending) return;
    navigator.sendBeacon?.("/api/sync",
      new Blob([JSON.stringify(this.snapshot())], { type: "application/json" }));
    // pagehide may be followed by a BFCache restore rather than destruction.
    // Continuing with an unacknowledged revision is unsafe.
    this.blocked = true;
  }
}
