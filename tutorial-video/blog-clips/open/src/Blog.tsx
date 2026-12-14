import React from "react";
import { AbsoluteFill } from "remotion";
import { Shot, type ShotProps } from "./components/Shot";
import { C } from "./theme";

// The tutorial's backdrop, held still, so a GIF does not have to redraw it every frame
const StillBackdrop: React.FC = () => (
  <AbsoluteFill style={{
    backgroundColor: C.bg,
    backgroundImage: `radial-gradient(900px 700px at 22% 24%, rgba(47,212,230,0.16), transparent 70%),
      radial-gradient(1000px 800px at 85% 82%, rgba(91,108,255,0.20), transparent 70%)`,
  }} />
);

/** One blog clip: the footage on a still backdrop. No fade at the ends: a GIF loop cuts cleanly, and a fade costs whole frames. */
export const BlogClip: React.FC<{ shot: ShotProps }> = ({ shot }) => (
  <AbsoluteFill>
    <StillBackdrop />
    <Shot {...shot} />
  </AbsoluteFill>
);
