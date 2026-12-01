import { t } from "@lingui/core/macro";
import { Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { paletteFor } from "./theme";

/** The signed-in home until the applications list lands (#3360). */
export function HomeScreen({ onSignOut }: { readonly onSignOut: () => void }) {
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
          {t`You are signed in. Your applications will appear here.`}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onSignOut}
          style={[styles.button, { borderColor: palette.border }]}
        >
          <Text style={[styles.buttonText, { color: palette.text }]}>{t`Sign out`}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, justifyContent: "center" },
  card: { borderRadius: 12, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 24, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 22 },
  button: {
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 16, fontWeight: "600" },
});
