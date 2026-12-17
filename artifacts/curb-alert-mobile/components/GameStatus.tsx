import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";
const gameFont = Platform.OS === "ios" ? "System"
  : Platform.OS === "android" ? "sans-serif" : "ui-sans-serif, system-ui, sans-serif";

export default function GameStatus({ error, retry, openGame }: { error?: string; retry?: () => void; openGame?: () => void }) {
  const colors = useColors();
  return <View style={[styles.panel, { backgroundColor: colors.background }]}>
    <Text style={[styles.brand, { color: colors.primary }]}>CURB ALERT</Text>
    <Text style={[styles.subtitle, { color: colors.accent }]}>TWEAKER SIMULATOR ONLINE</Text>
    {!error && <ActivityIndicator size="large" color={colors.primary} />}
    <Text accessibilityRole={error ? "alert" : undefined} style={[styles.message, { color: colors.foreground }]}>
      {error || "Connecting to your neighborhood…"}
    </Text>
    {retry && <Pressable testID="retry-game" accessibilityRole="button" onPress={retry}
      style={({ pressed }) => [styles.retry, { backgroundColor: colors.primary, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={[styles.button, { color: colors.primaryForeground }]}>Try again</Text>
    </Pressable>}
    {openGame && <Pressable testID="open-game-directly" accessibilityRole="link" onPress={openGame}
      style={styles.direct}>
      <Text style={[styles.button, { color: colors.primary }]}>Open game directly</Text>
    </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 28, gap: 18 },
  brand: { fontFamily: gameFont, fontSize: 40, fontWeight: "900", fontStyle: "italic", letterSpacing: -1.4 },
  subtitle: { fontFamily: gameFont, fontSize: 11, fontWeight: "900", letterSpacing: 2 },
  message: { fontFamily: gameFont, fontSize: 15, textAlign: "center", lineHeight: 22, maxWidth: 420 },
  retry: { borderRadius: 16, paddingHorizontal: 30, paddingVertical: 15 },
  button: { fontFamily: gameFont, fontSize: 16, fontWeight: "900" },
  direct: { paddingHorizontal: 20, paddingVertical: 14 },
});
