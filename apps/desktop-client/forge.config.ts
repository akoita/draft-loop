import MakerZIP from "@electron-forge/maker-zip";
import VitePlugin from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";

/**
 * The client ships only its shell: the screens come from the server it opens, so there are no
 * native modules or engine resources to stage.
 */
const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    name: "DraftLoop",
    executableName: "draftloop",
    // icon.ico in the Windows executable and icon.icns in the macOS app; the packager picks one.
    icon: "assets/icon",
    // Linux has no icon in the executable: the window sets it from the packaged file.
    extraResource: ["assets/icon.png"],
    // The name Windows shows in the taskbar menu and Task Manager.
    win32metadata: { ProductName: "Redakloop", FileDescription: "Redakloop" },
  },
  makers: [new MakerZIP({})],
  plugins: [
    new VitePlugin({
      build: [
        { entry: "src/main.ts", config: "vite.main.config.ts" },
        { entry: "src/preload.ts", config: "vite.preload.config.ts" },
        { entry: "src/picker-preload.ts", config: "vite.preload.config.ts" },
      ],
      renderer: [{ name: "picker", config: "vite.renderer.config.ts" }],
    }),
  ],
};

export default config;
