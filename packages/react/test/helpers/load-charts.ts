// Preloaded by `bunfig.toml`: reads the drawing half of the built-in chart adapter, as a page has once it is ready.
import { rechartsPart } from "../../src/blocks/chart/recharts-lazy.ts";

rechartsPart.load();
while (rechartsPart.getState().status === "loading")
  await new Promise<void>((resolve) => {
    const stop = rechartsPart.subscribe(() => {
      stop();
      resolve();
    });
  });
const state = rechartsPart.getState();
if (state.status === "failed") throw state.error;
