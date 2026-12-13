import React from "react";
import { Composition, Folder } from "remotion";
import { Shot, shotLength, type ShotProps } from "./components/Shot";
import { Backdrop } from "./components/Backdrop";
import { Chapter, CHAPTER, Intro, INTRO, Outro, OUTRO, ReadDot, READ_DOT } from "./scenes/Cards";
import * as S from "./scenes/shots";
import { FPS, HEIGHT, WIDTH } from "./theme";
import { TOTAL, Tutorial } from "./Tutorial";
import { BlogClip } from "./Blog";
import { BLOG } from "./scenes/blog";

const size = { width: WIDTH, height: HEIGHT, fps: FPS };
const footage: Record<string, ShotProps> = { Landing: S.landing, MapOpen: S.mapOpen, MapHover: S.mapHover, Inspect: S.inspect, Filters: S.filters, Iris: S.iris, Coach: S.coach, Scores: S.scores };
const Preview: React.FC<{ name: string }> = ({ name }) => <><Backdrop /><Shot {...footage[name]} /></>;

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Tutorial" component={Tutorial} {...size} durationInFrames={TOTAL} />
    <Folder name="Scenes">
      <Composition id="Intro" component={Intro} {...size} durationInFrames={INTRO} />
      <Composition id="Chapter" component={Chapter} {...size} durationInFrames={CHAPTER} defaultProps={{ n: 1, title: "Start here", learn: "Get around the home page" }} />
      <Composition id="ReadDot" component={ReadDot} {...size} durationInFrames={READ_DOT} />
      {Object.keys(footage).map((name) => <Composition key={name} id={name} component={Preview} {...size} durationInFrames={shotLength(footage[name])} defaultProps={{ name }} />)}
      <Composition id="Outro" component={Outro} {...size} durationInFrames={OUTRO} />
    </Folder>
    <Folder name="Blog">
      {Object.entries(BLOG).map(([name, shot]) => <Composition key={name} id={`blog-${name}`} component={BlogClip} {...size} durationInFrames={shotLength(shot)} defaultProps={{ shot }} />)}
    </Folder>
  </>
);
