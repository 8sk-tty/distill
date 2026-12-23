// R4: the one owner of a table's effective sort. It lives in the schema package, so that
// `getInitialQueries` sorts its first queries the same way.
export { joinEffectiveSort, resolveEffectiveSort } from "@8sk-tty/distill-schema/internal";
