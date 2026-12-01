import type { ApplicationSummaryView } from "@draft-loop/client-core/application-contract";
import {
  applicationActivityText,
  applicationStatusLabel,
  applicationStatusTone,
  type HomeTone,
} from "@draft-loop/client-core/application-list-model";
import { noFolderLabel } from "@draft-loop/client-core/home-folder-model";
import { t } from "@lingui/core/macro";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PhoneWorkspace } from "./applications-data";
import { type Palette, paletteFor } from "./theme";

/** What the list shows: loading first, then the workspaces, or why it cannot. */
export type ApplicationsState =
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ready"; readonly workspaces: readonly PhoneWorkspace[] };

function toneColor(tone: HomeTone, palette: Palette): string {
  switch (tone) {
    case "ready":
    case "progress":
      return palette.accent;
    case "attention":
      return palette.attention;
    case "error":
      return palette.danger;
    case "neutral":
      return palette.textMuted;
  }
}

function ApplicationRow({
  application,
  now,
  palette,
}: {
  readonly application: ApplicationSummaryView;
  readonly now: Date;
  readonly palette: Palette;
}) {
  const tone = toneColor(applicationStatusTone(application.status), palette);
  return (
    <View
      accessible
      style={[styles.row, { backgroundColor: palette.surface, borderColor: palette.border }]}
    >
      <Text style={[styles.name, { color: palette.text }]}>{application.name}</Text>
      <View style={styles.meta}>
        <Text style={[styles.status, { color: tone, borderColor: tone }]}>
          {applicationStatusLabel(application.status)}
        </Text>
        <Text style={[styles.activity, { color: palette.textMuted }]}>
          {applicationActivityText(application.updatedAt, now)}
        </Text>
      </View>
    </View>
  );
}

/**
 * The signed-in member's applications, read-only, in the web Home's order and folders (#3360).
 * Pull down to refresh; a list that cannot be read says so and offers to try again.
 */
export function ApplicationsScreen({
  state,
  refreshing,
  now,
  onRefresh,
  onSignOut,
}: {
  readonly state: ApplicationsState;
  readonly refreshing: boolean;
  readonly now: () => Date;
  readonly onRefresh: () => void;
  readonly onSignOut: () => void;
}) {
  const palette = paletteFor(useColorScheme());
  const date = now();
  const several = state.kind === "ready" && state.workspaces.length > 1;
  const empty = state.kind === "ready" && state.workspaces.every(({ count }) => count === 0);
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {t`Applications`}
        </Text>
        <Pressable accessibilityRole="button" onPress={onSignOut} style={styles.headerButton}>
          <Text style={[styles.link, { color: palette.accent }]}>{t`Sign out`}</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.accent}
          />
        }
      >
        {state.kind === "loading" ? (
          <ActivityIndicator
            accessibilityLabel={t`Loading your applications`}
            color={palette.accent}
          />
        ) : null}
        {state.kind === "unavailable" ? (
          <View style={styles.message}>
            <Text accessibilityRole="alert" style={[styles.body, { color: palette.text }]}>
              {t`Your applications cannot be read right now. Pull down or try again in a moment.`}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onRefresh}
              style={[styles.button, { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.buttonText, { color: palette.accentInk }]}>{t`Try again`}</Text>
            </Pressable>
          </View>
        ) : null}
        {empty ? (
          <Text style={[styles.body, { color: palette.textMuted }]}>
            {t`No applications yet. Add one on the web, and it shows here.`}
          </Text>
        ) : null}
        {state.kind === "ready" && !empty
          ? state.workspaces.map((workspace) => (
              <View key={workspace.id} style={styles.workspace}>
                {several ? (
                  <Text
                    accessibilityRole="header"
                    style={[styles.workspaceName, { color: palette.text }]}
                  >
                    {workspace.name ?? t`Your workspace`}
                  </Text>
                ) : null}
                {workspace.sections.map((section) => (
                  <View key={section.key} style={styles.section}>
                    {workspace.sections.length > 1 ? (
                      <Text
                        accessibilityRole="header"
                        style={[styles.sectionName, { color: palette.textMuted }]}
                      >
                        {section.folder?.name ?? noFolderLabel()}
                      </Text>
                    ) : null}
                    {section.applications.map((application) => (
                      <ApplicationRow
                        key={application.id}
                        application={application}
                        now={date}
                        palette={palette}
                      />
                    ))}
                  </View>
                ))}
              </View>
            ))
          : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  headerButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  title: { fontSize: 24, fontWeight: "600" },
  link: { fontSize: 16, fontWeight: "600" },
  content: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
  workspace: { gap: 12 },
  workspaceName: { fontSize: 18, fontWeight: "600" },
  section: { gap: 8 },
  sectionName: { fontSize: 14, fontWeight: "600", textTransform: "uppercase" },
  row: { borderRadius: 12, borderWidth: 1, padding: 14, gap: 8 },
  name: { fontSize: 17, fontWeight: "600" },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  status: {
    fontSize: 13,
    fontWeight: "600",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  activity: { fontSize: 13 },
  message: { gap: 12 },
  body: { fontSize: 16, lineHeight: 22 },
  button: { borderRadius: 8, minHeight: 48, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 16, fontWeight: "600" },
});
