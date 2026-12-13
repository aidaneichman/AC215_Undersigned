// The captured takes: cursor path, clicks and named boxes, all recorded in take frames and page pixels (1600 x 900).
import landing from "./takes/landing.json";
import map from "./takes/map.json";
import filters from "./takes/filters.json";
import iris from "./takes/iris.json";
import coach from "./takes/coach.json";
import scores from "./takes/scores.json";
import palette from "./takes/more-palette.json";
import org from "./takes/more-org.json";
import odds from "./takes/more-odds.json";
import rematch from "./takes/more-rematch.json";
import rewrite from "./takes/more-rewrite.json";
import alliances from "./takes/more-alliances.json";
import verdict from "./takes/more-verdict.json";
import heard from "./takes/more-heard.json";
import methods from "./takes/more-methods.json";
import connect from "./takes/more-connect.json";
import blogTour from "./takes/blog-tour.json";
import blogMycomment from "./takes/blog-mycomment.json";
import blogEveryask from "./takes/blog-everyask.json";
import blogFollow from "./takes/blog-follow.json";
import blogMycomment2 from "./takes/blog-mycomment2.json";
import blogFollow2 from "./takes/blog-follow2.json";
import blogMycomment2Dark from "./takes/blog-mycomment2-dark.json";
import blogDemoMycomment from "./takes/blog-demo-mycomment.json";

export type Box = { x: number; y: number; w: number; h: number };
export type Take = {
  name: string;
  cursor: number[][];
  clicks: { f: number; x: number; y: number }[];
  marks: Record<string, { f: number; boxes: Record<string, Box | null> }>;
  urls?: [number, string][];
};
const all = { landing, map, filters, iris, coach, scores, palette, org, odds, rematch, rewrite, alliances, verdict, heard, methods, connect, blogTour, blogMycomment, blogEveryask, blogFollow, blogMycomment2, blogFollow2, blogMycomment2Dark, blogDemoMycomment };
export type TakeName = keyof typeof all;
export const TAKES = all as unknown as Record<TakeName, Take>;

// A piece of a take: [first frame, last frame, speed]
export type Seg = [number, number, number?];

/** Scene frame -> take frame. */
export function toTake(segs: Seg[], f: number): number {
  let t = 0;
  for (const [a, b, rate = 1] of segs) {
    const len = Math.round((b - a) / rate);
    if (f < t + len) return a + (f - t) * rate;
    t += len;
  }
  return segs[segs.length - 1][1];
}
/** Take frame -> scene frame (frames that were cut out map to the cut). */
export function toScene(segs: Seg[], takeFrame: number): number {
  let t = 0;
  for (const [a, b, rate = 1] of segs) {
    if (takeFrame < a) return t;
    if (takeFrame < b) return t + (takeFrame - a) / rate;
    t += Math.round((b - a) / rate);
  }
  return t;
}
export const segsLength = (segs: Seg[]) => segs.reduce((t, [a, b, rate = 1]) => t + Math.round((b - a) / rate), 0);

/** "cards.c0" -> the recorded box */
export function boxOf(take: Take, key: string | Box): Box {
  if (typeof key !== "string") return key;
  const [mark, name] = key.split(".");
  const b = take.marks[mark]?.boxes[name];
  if (!b) throw new Error(`no box ${key} in take ${take.name}`);
  return b;
}
