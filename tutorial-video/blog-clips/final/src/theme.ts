import { loadFont } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const { fontFamily: SANS } = loadFont("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] });
export const { fontFamily: MONO } = loadMono("normal", { weights: ["500"], subsets: ["latin"] });

// Colors from the app's own stylesheet
export const C = {
  bg: "#05070c", ink: "#eef2fa", ink2: "#a9b4c8", ink3: "#6f7a90",
  blue: "#8fb6ff", cyan: "#2fd4e6", accent: "#3b82f6",
  adopted: "#3ddc97", partly: "#f5c451", declined: "#ff6b6b", explained: "#8b9bb4", already: "#a98bff",
};
export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
