// Preloaded by `bunfig.toml`: reads the slides, as a page in mode="slides" has once it is ready.
import { deckPart } from "../../src/slides/deck-lazy.ts";

deckPart.load();
while (deckPart.getState().status === "loading")
  await new Promise<void>((resolve) => {
    const stop = deckPart.subscribe(() => {
      stop();
      resolve();
    });
  });
const state = deckPart.getState();
if (state.status === "failed") throw state.error;
