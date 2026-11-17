import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Kinora iPhone app. The web app is bundled into the app (webDir) so the Lab,
 * camera and looks work offline; account features call the hosted API (see
 * client/src/lib/native/platform.ts, override with VITE_API_BASE at build time).
 */
const config: CapacitorConfig = {
  appId: "app.kinora.camera",
  appName: "Kinora",
  webDir: "dist/public",
  backgroundColor: "#13100E",
  ios: {
    // Lets the native camera preview show through behind the web controls
    backgroundColor: "#13100E",
    contentInset: "never",
    scheme: "Kinora",
  },
};

export default config;
