export interface InteractiveStepDef {
  step: number; id: string; icon: string; title: string; instruction: string;
  targetCount: number; unit: string; hint: string; rewardCash: number; rewardXp: number;
}
export const INTERACTIVE_STEPS: InteractiveStepDef[] = [
  { step: 0, id: "movement", icon: "1", title: "Street Mobility", instruction: "Walk 25 paces using the left joystick or WASD.", targetCount: 25, unit: "paces", hint: "The left joystick moves in any direction.", rewardCash: 40, rewardXp: 15 },
  { step: 1, id: "camera", icon: "2", title: "360° Camera Look", instruction: "Drag open space on the right to turn the camera through 360 degrees.", targetCount: 360, unit: "degrees", hint: "Several swipes count toward your full turn.", rewardCash: 40, rewardXp: 15 },
  { step: 2, id: "scavenge", icon: "3", title: "Scavenge the Streets", instruction: "Find a trash can or dumpster and use Dig Trash.", targetCount: 1, unit: "bin", hint: "The training center has a dumpster nearby. Follow the training route.", rewardCash: 60, rewardXp: 20 },
  { step: 3, id: "combat", icon: "4", title: "Combat & Weapons", instruction: "Throw three punches or swings with Attack, F or Space.", targetCount: 3, unit: "swings", hint: "Pawn & Chop shops sell weapons and ammunition.", rewardCash: 50, rewardXp: 20 },
  { step: 4, id: "vehicle", icon: "5", title: "Wheels & Driving", instruction: "Ride a bicycle or car for 30 meters.", targetCount: 30, unit: "m", hint: "Bicycles do not need keys. Use Gas, Brake and the left stick to steer.", rewardCash: 75, rewardXp: 25 },
  { step: 5, id: "syndicate", icon: "6", title: "Crews & The City", instruction: "Open Menu to find Street Crews, Missions and your other tools.", targetCount: 1, unit: "menu", hint: "Crew membership and treasury are shared with real account holders.", rewardCash: 120, rewardXp: 40 },
];
export const TOTAL_INTERACTIVE_STEPS = INTERACTIVE_STEPS.length;
