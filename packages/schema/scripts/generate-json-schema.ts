// Writes the published JSON Schema to <repo>/schema/v1.json. A test checks the file is up to date.
import { toJSONSchema } from "../src/index.ts";

// The repository copy is the source of truth; the package copy is what the tarball ships ("./v1.json").
const text = `${JSON.stringify(toJSONSchema(), null, 2)}\n`;
for (const path of ["../../../schema/v1.json", "../v1.json"]) {
  const out = new URL(path, import.meta.url);
  await Bun.write(out, text);
  console.log(`wrote ${out.pathname}`);
}
