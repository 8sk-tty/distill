// Copies the published JSON Schemas (<repo>/schema/) next to package.json so that the packed tarball ships them
// (exports "./v1.json", "./schema/v1.json" and "./schema/v1.0.0.json"). Part of `build`; a test checks that each
// pair has the same bytes. `v1.0.0.json` is the frozen one: only `freeze:capture` writes its source.
import { copyFileSync } from "node:fs";

for (const name of ["v1.json", "v1.0.0.json"]) {
  const source = new URL(`../../../schema/${name}`, import.meta.url);
  const target = new URL(`../${name}`, import.meta.url);
  copyFileSync(source, target);
  console.log(`copied ${source.pathname} -> ${target.pathname}`);
}
