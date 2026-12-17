export type CrewRole = "boss" | "enforcer" | "hustler" | "recruit";
export type CrewPolicy = "open" | "invite" | "closed";
export type CrewPerkId = "respect" | "chop" | "convoy" | "bounties";
export interface CrewMember {
  id: number; name: string; role: CrewRole; joinedAt: number; contributed: number; online: boolean;
}
export interface Crew {
  id: string; name: string; tag: string; color: string; emblem: string; motto: string;
  leaderId: number; leaderName: string; createdAt: number; treasury: number; xp: number;
  level: number; members: CrewMember[]; perks: CrewPerkId[]; joinPolicy: CrewPolicy;
}
export const CREW_CREATION_FEE = 250;
export const CREW_EMBLEMS = ["Crown", "Bolt", "Flag", "Wolf", "Blade", "Racer", "Skull", "Cash", "Snake", "Flame", "Eagle", "Diamond"];
export const CREW_COLORS = [
  { name: "Gold", hex: "#facc15" }, { name: "Electric Cyan", hex: "#22d3ee" },
  { name: "Hot Magenta", hex: "#ec4899" }, { name: "Emerald", hex: "#10b981" },
  { name: "Sunset Orange", hex: "#f97316" }, { name: "Violet", hex: "#a855f7" },
  { name: "Crimson", hex: "#ef4444" }, { name: "Steel Silver", hex: "#cbd5e1" },
];
export const CREW_PERKS: Record<CrewPerkId, { id: CrewPerkId; name: string; cost: number; icon: string; desc: string; bonusText: string }> = {
  respect: { id: "respect", name: "Street Respect", cost: 450, icon: "R", desc: "Shared street jobs pay 20% more.", bonusText: "+20% Co-op payout" },
  chop: { id: "chop", name: "Smuggler Network", cost: 950, icon: "S", desc: "Chopped vehicles pay 15% more.", bonusText: "+15% Chop shop cash" },
  convoy: { id: "convoy", name: "Armored Fleet", cost: 1600, icon: "A", desc: "Take 25% less vehicle collision damage.", bonusText: "+25% Collision defense" },
  bounties: { id: "bounties", name: "Bounty Syndicate", cost: 2500, icon: "B", desc: "Verified bounties and race wins pay 30% more.", bonusText: "+30% Bounty & race pots" },
};
export const cleanCrewName = (raw: unknown) => typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").replace(/[^\w -]/g, "").slice(0, 24) : "";
export const cleanCrewTag = (raw: unknown) => typeof raw === "string" ? raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) : "";
export const getPlayerCrew = (id: number, crews: Crew[]) => crews.find(c => c.members.some(m => m.id === id)) ?? null;
export interface CrewDirectory { crews: Crew[]; invitations: { crewId: string; crewName: string }[] }
