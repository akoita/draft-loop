import type { ApiClient } from "@draft-loop/client-core/api-client";
import { ApplicationsScreen } from "../src/applications-screen";
import { serverAddress } from "../src/phone-config";
import { loadSignIn } from "../src/phone-session";
import { phoneNotices } from "../src/sign-in-flow";
import { SignInScreen } from "../src/sign-in-screen";
import { useApplications } from "../src/use-applications";
import { useSignIn } from "../src/use-sign-in";

const apiUrl = serverAddress();

// A build without a server address cannot sign in anywhere; nothing the person does changes that.
const load = () =>
  apiUrl === undefined
    ? Promise.resolve({
        state: { kind: "unsupported", notice: phoneNotices().unsupported } as const,
      })
    : loadSignIn(apiUrl);

function SignedIn({ client, onSignOut }: { client: ApiClient; onSignOut: () => void }) {
  const { state, refreshing, refresh } = useApplications(client);
  return (
    <ApplicationsScreen
      state={state}
      refreshing={refreshing}
      now={() => new Date()}
      onRefresh={refresh}
      onSignOut={onSignOut}
    />
  );
}

export default function Index() {
  const { state, client, signIn, signOut, retry } = useSignIn(load);
  return state.kind === "signedIn" && client !== undefined ? (
    <SignedIn client={client} onSignOut={signOut} />
  ) : (
    <SignInScreen
      state={state.kind === "signedIn" ? { kind: "checking" } : state}
      onSignIn={signIn}
      onRetry={retry}
    />
  );
}
