/** Lifetime progression. Rates are XP per completed action or world pixel
 * travelled: ~800 walking pixels / 1,200 driving pixels earn 1 XP.
 * No offline/time-based awards. Level 1 takes 10 searches or 4 escapes. */
export const SKILLS = {
  scavenging: { name: "Scavenging", training: "Complete trash searches and collect curb piles.", bonus: "bag capacity", maxBonus: 0.1 },
  lockpicking: { name: "Lockpicking", training: "Successfully open a locked building.", bonus: "shorter lock-opening time", maxBonus: 0.1 },
  hotwiring: { name: "Hotwiring", training: "Finish stealing a parked motor vehicle using a tool or matching keys.", bonus: "shorter hotwire time", maxBonus: 0.1 },
  driving: { name: "Driving", training: "Drive a motor vehicle with the movement controls.", bonus: "improved steering", maxBonus: 0.05 },
  fitness: { name: "Fitness", training: "Travel on foot. Standing still or pushing against a wall does not count.", bonus: "on-foot speed", maxBonus: 0.05 },
  stealth: { name: "Stealth", training: "Escape all wanted stars after police actually spot you in a pursuit.", bonus: "shorter eligible wanted-star decay", maxBonus: 0.1 },
} as const;
export type SkillId = keyof typeof SKILLS;
export type Skills = Record<SkillId, number>;
export const SKILL_IDS = Object.keys(SKILLS) as SkillId[];
export const SKILL_CAP = 10;
export const SKILL_XP_CAP = 10000;
export const TRAINING = Object.freeze({
  trash: 10, curb: 15, breakin: 20, hotwire: 20,
  driving: 1 / 1200, fitness: 1 / 800, escape: 25,
});
export const skillThreshold = (level: number) => 100 * level * level;
export const skillLevel = (xp: number) => Math.min(SKILL_CAP, Math.floor(Math.sqrt(Math.max(0, xp) / 100)));
export function sanitizeSkills(raw: unknown): Skills {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return Object.fromEntries(SKILL_IDS.map(id => [id,
    typeof r[id] === "number" && Number.isFinite(r[id]) ? Math.max(0, Math.min(SKILL_XP_CAP, r[id] as number)) : 0,
  ])) as Skills;
}
export function skillBonus(skills: Skills | undefined, id: SkillId) {
  return skillLevel(skills?.[id] ?? 0) / SKILL_CAP * SKILLS[id].maxBonus;
}
