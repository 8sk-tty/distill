/**
 * R3: blocks hidden for the mode, by the tier's `hidden` override or by their `when` are dropped;
 * invalid nodes stay (they show a fallback). The rule is in the schema package, shared with
 * `getInitialQueries`.
 */
export { visibleNodes } from "@8sk-tty/distill-schema/internal";
