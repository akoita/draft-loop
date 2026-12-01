import { secureStorage } from "./secure-storage";

describe("the session's secure storage", () => {
  it("reads and writes through the store, and hides a removed key at once", async () => {
    const values = new Map<string, string>();
    let deletions = 0;
    const storage = secureStorage({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
      deleteItemAsync: async (key) => {
        deletions += 1;
        values.delete(key);
      },
    });

    storage.setItem("k", "v");
    expect(storage.getItem("k")).toBe("v");
    storage.removeItem("k");
    expect(storage.getItem("k")).toBeNull();
    await Promise.resolve();
    expect(deletions).toBe(1);
    storage.setItem("k", "w");
    expect(storage.getItem("k")).toBe("w");
  });
});
