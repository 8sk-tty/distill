import type { ReactNode } from "react";
import { Table } from "./index.tsx";

/** The table on a slide. A stub: the normal rendering. `BlockEnvironment.slide` says which part. */
export function TableSlide(props: Parameters<typeof Table>[0]): ReactNode {
  return <Table {...props} />;
}

/** What the registry mounts for `table`. */
export function TableByMode(props: Parameters<typeof Table>[0]): ReactNode {
  return props.mode === "slides" ? <TableSlide {...props} /> : <Table {...props} />;
}
