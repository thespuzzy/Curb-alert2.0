export interface StreetRace {
  id: string;
  players: [number, number];
  names: [string, string];
  status: "invited" | "active" | "won" | "declined";
  goal: { x: number; y: number };
  expiresAt: number;
  winner: number | null;
}
export interface StreetDirectory { races: StreetRace[]; message?: string }
