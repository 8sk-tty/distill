// Writes the published JSON Schema to <repo>/schema/v1.json. A test checks the file is up to date.
import { toJSONSchema } from "../src/index.ts";

const out = new URL("../../../schema/v1.json", import.meta.url);
await Bun.write(out, `${JSON.stringify(toJSONSchema(), null, 2)}\n`);
console.log(`wrote ${out.pathname}`);
