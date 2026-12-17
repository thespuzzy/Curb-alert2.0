import { Platform, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import GameHost from "@/components/GameHost";
import { useColors } from "@/hooks/useColors";

export default function GameScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  // The viewport, not the HUD, is inset: every existing game control stays usable.
  return <View style={[styles.fill, {
    backgroundColor: colors.background,
    paddingTop: Platform.OS === "web" ? Math.max(67, insets.top) : insets.top,
    paddingBottom: Platform.OS === "web" ? Math.max(34, insets.bottom) : insets.bottom,
    paddingLeft: insets.left, paddingRight: insets.right,
  }]}>
    <StatusBar style="light" />
    <GameHost />
  </View>;
}
const styles = StyleSheet.create({ fill: { flex: 1 } });
