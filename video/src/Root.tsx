import { Composition } from "remotion";
import { Demo } from "./Composition";

export const RemotionRoot: React.FC = () => (
  <Composition id="Demo" component={Demo} durationInFrames={780} fps={60} width={1440} height={1080} />
);
