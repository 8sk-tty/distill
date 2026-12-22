import { createContext, useContext, useId } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  SLIDE_SHEET_ATTR,
  slidePageName,
  slidePageStyle,
} from "../../print/cover/slide-page-style.ts";
import { useRenderContext } from "../../renderer/context.ts";
import { useInternals } from "../../renderer/internals.ts";

/** Mount point of what a Ctrl+P before the plan exists shows (`planned` false). (m4.md 3.6) */
export function SlidesPrintMount({ planned }: { planned: boolean }): ReactNode {
  const { target, messages } = useRenderContext();
  const { dataPurpose } = useInternals();
  // Ctrl+P before the plan exists (the only print that reads a snapshot): there is no
  // slide to print, so say the rows are not in. A print that fetches for itself waits for them.
  return !planned && target === "print" && dataPurpose === "snapshot" ? (
    <p>{messages.printNotLoaded}</p>
  ) : null;
}

const PageName = createContext<string | undefined>(undefined);

/** Around the stacked slides of a print tree: the runtime stylesheet of this tree, and its page name for them. */
export function SlidePrintPage({ children }: { children: ReactNode }): ReactNode {
  const id = useId();
  const name = slidePageName(id);
  return (
    <PageName.Provider value={name}>
      <style
        {...{ [SLIDE_SHEET_ATTR]: name }}
        dangerouslySetInnerHTML={{ __html: slidePageStyle(id) }}
      />
      {children}
    </PageName.Provider>
  );
}

/** Extra style of a slide: the named `page` inside a `SlidePrintPage`, nothing elsewhere. */
export function useSlidePrintStyle(): CSSProperties {
  const page = useContext(PageName);
  return page === undefined ? {} : { page };
}
