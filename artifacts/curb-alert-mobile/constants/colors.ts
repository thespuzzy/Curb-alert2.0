// The loaded web theme is app/globals.css + Tailwind defaults, not the unused
// scaffold index.css (whose color variables are still placeholders).
const game = {
  text: "#ffffff", tint: "#ffdf20",
  background: "#09090b", foreground: "#ffffff", // zinc-950
  card: "#000000", cardForeground: "#ffffff",
  primary: "#ffdf20", primaryForeground: "#18181b", // Tailwind 4 yellow-300 / zinc-900
  secondary: "#27272a", secondaryForeground: "#d4d4d8",
  muted: "#27272a", mutedForeground: "#9f9fa9",
  accent: "#f4a8ff", accentForeground: "#18181b", // fuchsia-300 subtitle
  destructive: "#fb2c36", destructiveForeground: "#ffa2a2",
  border: "rgba(255,255,255,0.15)", input: "rgba(255,255,255,0.15)",
};
export default { light: game, dark: game, radius: 16 };
