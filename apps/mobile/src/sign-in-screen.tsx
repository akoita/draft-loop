import { t } from "@lingui/core/macro";
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { SignInState } from "./sign-in-flow";
import { paletteFor } from "./theme";

/**
 * Everything before the person is signed in: checking, the sign-in button, a sign-in in progress
 * in the browser, and the notices for a sign-in that ended or a server that cannot be used.
 */
export function SignInScreen({
  state,
  onSignIn,
  onRetry,
}: {
  readonly state: Exclude<SignInState, { kind: "signedIn" }>;
  readonly onSignIn: () => void;
  readonly onRetry: () => void;
}) {
  const palette = paletteFor(useColorScheme());
  const notice = "notice" in state ? state.notice : undefined;
  const action =
    state.kind === "unavailable"
      ? { label: t`Try again`, onPress: onRetry }
      : state.kind === "signedOut" || state.kind === "signingIn"
        ? { label: state.kind === "signingIn" ? t`Signing in…` : t`Sign in`, onPress: onSignIn }
        : undefined;
  const busy = state.kind === "checking" || state.kind === "signingIn";
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <View
        style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          Redakloop
        </Text>
        {state.kind === "checking" ? (
          <ActivityIndicator accessibilityLabel={t`Checking your sign-in`} color={palette.accent} />
        ) : (
          <Text style={[styles.body, { color: palette.textMuted }]}>
            {t`Sign in with your Redakloop account to see your applications.`}
          </Text>
        )}
        {notice === undefined ? null : (
          <Text accessibilityRole="alert" style={[styles.notice, { color: palette.text }]}>
            {notice}
          </Text>
        )}
        {action === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={action.onPress}
            style={[styles.button, { backgroundColor: palette.accent, opacity: busy ? 0.6 : 1 }]}
          >
            <Text style={[styles.buttonText, { color: palette.accentInk }]}>{action.label}</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, justifyContent: "center" },
  card: { borderRadius: 12, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 24, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 22 },
  notice: { fontSize: 15, lineHeight: 21 },
  button: { borderRadius: 8, minHeight: 48, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "600" },
});
