import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HomeScreen } from "./home-screen";
import { paletteFor } from "./theme";

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe("the placeholder home screen (#3358)", () => {
  it("names the app and reads the elapsed time through the client core", async () => {
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <HomeScreen startedAt={0} now={() => 90_000} />
      </SafeAreaProvider>,
    );

    expect(screen.getByRole("header")).toHaveTextContent("Redakloop");
    expect(screen.getByText(/^Opened .+ ago$/u)).toBeOnTheScreen();
  });
});

describe("the phone palettes", () => {
  it("follows the phone's scheme and falls back to dark", () => {
    expect(paletteFor("light").background).toBe("#dfe4ea");
    expect(paletteFor("dark").background).toBe("#0f1319");
    expect(paletteFor(null)).toBe(paletteFor("dark"));
  });
});
