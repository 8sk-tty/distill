// The deck, read after the first load (docs/design/v1/m10-rc7.md 4): only mode="slides" needs the planning and what
// draws the slides. `renderer/slides-view.tsx` stands in its place until then.
import { createLazyPart } from "../lazy/lazy-part.ts";

export const deckPart = createLazyPart("slides", async () => {
  const { SlidesDeck } = await import("./deck.tsx");
  return SlidesDeck;
});
