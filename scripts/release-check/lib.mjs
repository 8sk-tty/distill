// Helpers shared by the release checks. Plain Node ESM, no dependencies.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";

export const REPO = join(import.meta.dirname, "../..");

/** One line per check: `ok`, `FAIL` or `UNVERIFIED`, collected for the final summary. */
export const results = [];

export function record(status, name, detail = "") {
  results.push({ status, name, detail });
  console.log(`${status.padEnd(10)} ${name}${detail ? `  ${detail}` : ""}`);
}

/**
 * Runs a command, writes its output to `logFile` and returns { status, output }.
 * The tail of the output is printed when the command fails.
 */
export function run(command, args, { cwd = REPO, logFile, env = {} } = {}) {
  const res = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  const failure = [res.error?.message, res.signal && `killed by signal ${res.signal}`]
    .filter(Boolean)
    .join("; ");
  const output = `$ ${command} ${args.join(" ")}\n${res.stdout ?? ""}${res.stderr ?? ""}${failure ? `${failure}\n` : ""}`;
  if (logFile) {
    mkdirSync(dirname(logFile), { recursive: true });
    appendFileSync(logFile, `${output}\n[exit ${res.status}]\n\n`);
  }
  if (res.status !== 0) console.log(output.split("\n").slice(-25).join("\n"));
  return { status: res.status ?? 1, output };
}

/** Entries of a tarball, without the leading `package/`. */
export function listTarball(tgz) {
  const res = spawnSync("tar", ["-tzf", tgz], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`tar -tzf ${tgz} failed: ${res.stderr}`);
  return res.stdout
    .split("\n")
    .filter((line) => line && !line.endsWith("/"))
    .map((line) => line.replace(/^package\//, ""));
}

/** One file of a tarball as a Buffer. */
export function readFromTarball(tgz, entry) {
  const res = spawnSync("tar", ["-xzOf", tgz, `package/${entry}`], {
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.status !== 0) throw new Error(`tar -xzOf ${tgz} package/${entry} failed: ${res.stderr}`);
  return res.stdout;
}

export const gzipSize = (buffer) => gzipSync(buffer, { level: 9 }).length;

export const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * Parses JSONC (comments and trailing commas), as used by tsconfig.json. TypeScript 7 has no JS API to call
 * (`ts.parseConfigFileTextToJson` is gone), so this scans the text once and skips comments outside strings.
 */
export function parseJsonc(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (ch === ",") {
      // a trailing comma: the next token (after whitespace and comments) closes an object or array
      let j = i + 1;
      for (;;) {
        while (j < text.length && /\s/.test(text[j])) j += 1;
        if (text[j] === "/" && text[j + 1] === "/")
          while (j < text.length && text[j] !== "\n") j += 1;
        else if (text[j] === "/" && text[j + 1] === "*") {
          const end = text.indexOf("*/", j + 2);
          j = end === -1 ? text.length : end + 2;
        } else break;
      }
      if (text[j] !== "}" && text[j] !== "]") out += ch;
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }
  return JSON.parse(out);
}
