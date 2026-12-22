// Mount point of the screen controls, inside the deck context (m4.md 3.5).
import { useContext, useState, type ReactNode } from "react";
import { SlidesControllerContext } from "../../renderer/slides-controller.ts";
import { useSlidesDeck } from "../context.ts";
import { clampSlide } from "../plan/index.ts";
import { useDraftGuard } from "./draft-guard.ts";
import { useFocusTrap } from "./focus-trap.ts";
import { LiveRegion } from "./live.tsx";
import { NotesPanel } from "./notes-panel.tsx";
import { useOneEditForm } from "./one-edit-form.ts";
import { Overview } from "./overview.tsx";
import { Toolbar } from "./toolbar.tsx";
import { useSlideKeys } from "./use-keys.ts";

export function SlidesUi(): ReactNode {
  const controller = useContext(SlidesControllerContext);
  const { count } = useSlidesDeck();
  const [deck] = useState(
    () => () => controller?.rootRef.current?.querySelector("[data-distill-slides]"),
  );
  const holdDraft = useDraftGuard(deck);
  useSlideKeys(controller, holdDraft);
  useFocusTrap(controller?.presenting ?? false, deck);
  useOneEditForm(deck);
  const [barHeight, setBarHeight] = useState(0);
  if (!controller) return null;
  const index = clampSlide(controller.slide, count);
  return (
    <div data-distill-slides-ui="">
      <Toolbar controller={controller} holdDraft={holdDraft} onHeight={setBarHeight} />
      {controller.panels.notes ? (
        <NotesPanel index={index} presenting={controller.presenting} barHeight={barHeight} />
      ) : null}
      {controller.panels.overview ? (
        <Overview
          index={index}
          presenting={controller.presenting}
          barHeight={barHeight}
          onChoose={(slide) => {
            // Closed all the same when a draft holds the deck: the panel would cover the focused form.
            if (slide !== index && holdDraft()) {
              controller.setPanel("overview", false);
              return;
            }
            // The slide first: the panel gives the focus to its button if it still holds it.
            controller.rootRef.current
              ?.querySelector<HTMLElement>("[data-distill-slide-box]")
              ?.focus({ preventScroll: true });
            controller.goToSlide(slide);
            controller.setPanel("overview", false);
          }}
        />
      ) : null}
      <LiveRegion index={index} />
    </div>
  );
}
