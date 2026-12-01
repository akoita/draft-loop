import { HomeScreen } from "../src/home-screen";
import { serverAddress } from "../src/phone-config";
import { loadSignIn } from "../src/phone-session";
import { phoneNotices } from "../src/sign-in-flow";
import { SignInScreen } from "../src/sign-in-screen";
import { useSignIn } from "../src/use-sign-in";

const apiUrl = serverAddress();

// A build without a server address cannot sign in anywhere; nothing the person does changes that.
const load = () =>
  apiUrl === undefined
    ? Promise.resolve({
        state: { kind: "unsupported", notice: phoneNotices().unsupported } as const,
      })
    : loadSignIn(apiUrl);

export default function Index() {
  const { state, signIn, signOut, retry } = useSignIn(load);
  return state.kind === "signedIn" ? (
    <HomeScreen onSignOut={signOut} />
  ) : (
    <SignInScreen state={state} onSignIn={signIn} onRetry={retry} />
  );
}
