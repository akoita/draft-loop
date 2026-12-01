import { activateScreenLocale } from "@draft-loop/client-core/screen-locale";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HomeScreen } from "./home-screen";
import { SignInScreen } from "./sign-in-screen";
import { paletteFor } from "./theme";

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const inFrame = (element: React.ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>);

afterEach(() => activateScreenLocale("en"));

describe("the sign-in screen (#3359)", () => {
  it("offers sign-in, then shows it in progress", async () => {
    const signIn = jest.fn();
    await inFrame(
      <SignInScreen state={{ kind: "signedOut" }} onSignIn={signIn} onRetry={jest.fn()} />,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn).toHaveBeenCalledTimes(1);

    await inFrame(
      <SignInScreen state={{ kind: "signingIn" }} onSignIn={signIn} onRetry={jest.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  });

  it("shows why a sign-in ended", async () => {
    await inFrame(
      <SignInScreen
        state={{ kind: "signedOut", notice: "Your sign-in has expired. Sign in again." }}
        onSignIn={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Your sign-in has expired. Sign in again.");
  });

  it("offers to try again only when the server may answer later", async () => {
    const retry = jest.fn();
    await inFrame(
      <SignInScreen
        state={{ kind: "unavailable", notice: "Redakloop cannot be reached." }}
        onSignIn={jest.fn()}
        onRetry={retry}
      />,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);

    await inFrame(
      <SignInScreen
        state={{ kind: "unsupported", notice: "No phone sign-in." }}
        onSignIn={jest.fn()}
        onRetry={retry}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("speaks French when the phone does", async () => {
    activateScreenLocale("fr");
    await inFrame(
      <SignInScreen state={{ kind: "signedOut" }} onSignIn={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Se connecter" })).toBeOnTheScreen();
  });
});

describe("the signed-in home", () => {
  it("signs out", async () => {
    const signOut = jest.fn();
    await inFrame(<HomeScreen onSignOut={signOut} />);
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe("the phone palettes", () => {
  it("follows the phone's scheme and falls back to dark", () => {
    expect(paletteFor("light").background).toBe("#dfe4ea");
    expect(paletteFor("dark").background).toBe("#0f1319");
    expect(paletteFor(null)).toBe(paletteFor("dark"));
  });
});
