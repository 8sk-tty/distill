// Copies the published JSON Schema (<repo>/schema/v1.json) next to package.json so that the packed
// tarball ships it as `v1.json` (exports "./v1.json"). Part of `build`; a test checks both files have the same bytes.
import { copyFileSync } from "node:fs";

const source = new URL("../../../schema/v1.json", import.meta.url);
const target = new URL("../v1.json", import.meta.url);
copyFileSync(source, target);
console.log(`copied ${source.pathname} -> ${target.pathname}`);
