import { formatElapsedDuration } from "@draft-loop/client-core/elapsed-duration";
import { StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { paletteFor } from "./theme";

/**
 * The placeholder home screen until sign-in (#3359) and the applications list (#3360) land. It
 * reads one helper from the client core so the workspace wiring is exercised from the start.
 */
export function HomeScreen({ startedAt, now }: { startedAt: number; now: () => number }) {
  const palette = paletteFor(useColorScheme());
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <View
        style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          Redakloop
        </Text>
        <Text style={[styles.body, { color: palette.textMuted }]}>
          Your applications will appear here once you sign in.
        </Text>
        <Text style={[styles.meta, { color: palette.accent }]}>
          Opened {formatElapsedDuration(now() - startedAt)} ago
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, justifyContent: "center" },
  card: { borderRadius: 12, borderWidth: 1, padding: 20, gap: 8 },
  title: { fontSize: 24, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 22 },
  meta: { fontSize: 14 },
});
