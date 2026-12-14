import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C } from "../theme";

/** Dark ground with two slow color glows, behind everything. */
export const Backdrop: React.FC<{ still?: boolean }> = ({ still }) => {
  const frame = useCurrentFrame();
  const f = still ? 0 : frame;
  const a = Math.sin(f / 90), b = Math.cos(f / 110);
  return (
    <AbsoluteFill style={{
      backgroundColor: C.bg,
      backgroundImage: `radial-gradient(900px 700px at ${22 + a * 5}% ${18 + b * 6}%, rgba(47,212,230,0.16), transparent 70%),
        radial-gradient(1000px 800px at ${80 + b * 5}% ${82 + a * 5}%, rgba(91,108,255,0.20), transparent 70%)`,
    }} />
  );
};
