// Fails when a link or an asset of the built site points at nothing: a missing file, or an anchor
// whose id the target page does not have. Outside links are not opened.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ORIGIN = "http://site.invalid";
const decode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
const unescape = (text) => text.replaceAll("&#38;", "&").replaceAll("&amp;", "&");

/** `page: link` for every broken link of the site in `root`. */
export function brokenLinks(root) {
  const pages = readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith(".html"))
    .sort();
  const ids = new Map();
  const idsOf = (file) => {
    let set = ids.get(file);
    if (!set) {
      const html = readFileSync(file, "utf8");
      set = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => unescape(m[1])));
      ids.set(file, set);
    }
    return set;
  };
  const broken = [];
  for (const page of pages) {
    const html = readFileSync(join(root, page), "utf8")
      // Code on a page may show markup; it is not a link.
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
    const base = `${ORIGIN}/${page.replace(/(^|\/)index\.html$/, "$1")}`;
    for (const [, , link] of html.matchAll(/<[a-z][^<>]*?\s(href|src)="([^"]*)"/g)) {
      const target = new URL(unescape(link), base);
      if (target.origin !== ORIGIN) continue;
      let file = join(root, decode(target.pathname));
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      const anchor = decode(target.hash.slice(1));
      const ok =
        existsSync(file) && (anchor === "" || !file.endsWith(".html") || idsOf(file).has(anchor));
      if (!ok) broken.push(`${page}: ${link}`);
    }
  }
  return broken;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL("../dist", import.meta.url)));
  const broken = brokenLinks(root);
  if (broken.length > 0) {
    console.error(`broken links:\n${broken.join("\n")}`);
    process.exit(1);
  }
  console.log("links ok");
}
