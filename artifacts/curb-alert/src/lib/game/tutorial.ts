/** Orientation does not grant assets or change the deterministic game rules. */
export const TUTORIAL_STEPS = [
  {
    title: "Welcome to the streets",
    body: "Begin with these six short lessons, then practice in a private training area. Finish all hands-on training to enter the city at Casper’s Hot Dogs, your first home.",
    tip: "Your tutorial progress saves to your character. Come back later and continue where you left off.",
  },
  {
    title: "Move and look around",
    body: "The game starts in third-person view. Choose Menu > Camera view to switch to first person. On a phone, drag the left joystick to move in any direction and drag the right side of the screen to look around. The camera follows you again a moment after you let go. On a keyboard, use WASD or the arrow keys. In vehicles, use the joystick to steer and the Gas and Brake buttons.",
    tip: "Use control settings for movement and steering sensitivity. In vehicles, use the joystick to steer and hold Gas or Brake. Keep holding Brake after you stop to back up, then press Gas to drive forward again. Keyboard: W/Up for gas, S/Down for brake and reverse, A/D to steer. Gears change automatically. Walk up to an object and use the interaction button.",
  },
  {
    title: "Scavenge and manage your bag",
    body: "Search trash cans and dumpsters to find items. Your bag has limited space, and searched bins take time to refill. Sell unwanted items at a pawn shop or store them at home.",
    tip: "Vehicle keys are extremely rare. Bicycles need no tools; cars need a screwdriver, jiggler, or matching keys.",
  },
  {
    title: "Find your way and choose missions",
    body: "Tap the mini-map to open the city map. Drag to pan and use the zoom buttons. The home button highlights a route back to Casper’s. Select a mission from the mission tab for guidance.",
    tip: "Zoom to 3× or more to find FOOD and CLOTHES labels. Grocery markers are lime, clothing markers teal, and pawn shops orange.",
  },
  {
    title: "Heal and protect your progress",
    body: "Buy food at a grocery store to eat immediately or pack for later. Open your inventory and choose Eat to heal when injured. Clothing shops sell individual clothes and complete outfits.",
    tip: "Store valuables and vehicles at your property and upgrade security. Open Skills to train Scavenging, Lockpicking, Hotwiring, Driving, Fitness and Stealth through gameplay. Their capped bonuses and XP stay with this character through death, arrest and monthly resets.",
  },
  {
    title: "Stay safe out there",
    body: "Crimes attract police and increase your wanted stars. Break their line of sight before hiding in a bush or dumpster. Moving, attacking, or getting spotted can reveal you. Death and arrest cost you carried valuables.",
    tip: "Watch the save status. If saving fails, keep the game open. You can review these lessons from Help whenever you need them.",
  },
] as const;

export const TUTORIAL_LENGTH = TUTORIAL_STEPS.length;

/** Missing metadata means an existing character, not a new tutorial enrolment. */
export function tutorialStep(raw: unknown): number | null {
  if (!raw || typeof raw !== "object" || !Object.hasOwn(raw, "_tutorialStep")) return null;
  const step = (raw as { _tutorialStep?: unknown })._tutorialStep;
  return typeof step === "number" && Number.isSafeInteger(step) && step >= 0 && step <= TUTORIAL_LENGTH ? step : 0;
}

export function tutorialMetadata(raw: unknown): { _tutorialStep?: number } {
  const step = tutorialStep(raw);
  return step === null ? {} : { _tutorialStep: step };
}

export function tutorialRequired(step: number | null | undefined): boolean {
  return typeof step === "number" && step < TUTORIAL_LENGTH;
}
