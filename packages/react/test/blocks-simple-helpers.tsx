// Shared helpers for the blocks-simple tests (not a test file).
import type { Format } from "@8sk-tty/distill-schema";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { messages } from "../src/i18n/index.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type { BlockComponentProps, Formatters, Mode, Target, Tier } from "../src/types.ts";

/**
 * A formatter that does not use Intl, so the tests do not depend on the stub formatter or on the
 * ICU data of the machine. It records the format it was given: `number(1.5, {style:"percent"})`
 * returns "1.5|{...}" so a test sees exactly what the block passed through.
 */
export const fakeFormat: Formatters = {
  locale: "en-US",
  timeZone: "UTC",
  number: (value: number | null, format?: Format) =>
    value === null ? "—" : `${value}|${JSON.stringify(format ?? {})}`,
  date: (v) => v,
  datetime: (v) => v,
  cell: (v) => String(v),
};

export function makeProps<P>(
  props: P,
  options: {
    mode?: Mode;
    target?: Target;
    tier?: Tier;
    title?: string;
    description?: string;
    reportSettled?: BlockComponentProps<P>["reportSettled"];
  } = {},
): BlockComponentProps<P> {
  return {
    block: { id: "b", type: "test", title: options.title, description: options.description, props },
    data: undefined,
    mode: options.mode ?? "dashboard",
    target: options.target ?? "screen",
    tier: options.tier ?? "wide",
    format: fakeFormat,
    reportSettled: options.reportSettled ?? (() => {}),
  };
}

export function render(element: ReactElement): string {
  return renderToString(
    <BlockEnvironmentContext.Provider
      value={{
        width: { kind: "grid", span: 12 },
        scrollElement: undefined,
        messages: messages.en,
        ...ENV_V03_DEFAULTS,
      }}
    >
      {element}
    </BlockEnvironmentContext.Provider>,
  );
}
