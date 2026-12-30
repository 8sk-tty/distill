#!/usr/bin/env node
// The `distill` command. Exit codes: 0 valid, 1 invalid, 2 usage error, unreadable file or crash.
import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { isSemver } from "@8sk-tty/distill-schema";
import { formatResult, printable, printableJson } from "./text.ts";
import { failure, validate, type FileResult } from "./validate.ts";

const USAGE = `Usage: distill validate [options] <file...|->
       distill --help | --version

Validates Distill documents (JSON). "-" reads from standard input.

Options:
  --tolerant                   report what a newer schema may allow as warnings, not errors
  --json                       print the results as JSON
  --renderer-version <semver>  renderer to check "minRenderer" against (default: this CLI's version)
  -h, --help                   print this help
  -v, --version                print the version of this CLI

Exit codes: 0 valid, 1 invalid, 2 usage error, unreadable file or unexpected error
`;

class UsageError extends Error {}

/** Output streams that failed. Nothing more is written to them. */
const failed = new Set<NodeJS.WriteStream>();

function write(stream: NodeJS.WriteStream, content: string): void {
  if (!failed.has(stream)) stream.write(content);
}

// A reader that leaves early (`distill validate a.json b.json | head -1`) makes writing fail with
// EPIPE. That says nothing about the documents, so every file is still validated and the exit code
// stays theirs. After any other write error the results did not get out: exit code 2.
for (const [name, stream] of [
  ["stdout", process.stdout],
  ["stderr", process.stderr],
] as const) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    // Writes already queued can fail too, with other codes. Only the first error counts.
    if (failed.has(stream)) return;
    failed.add(stream);
    if (error.code === "EPIPE") return;
    process.exitCode = 2;
    // Dropped if stderr is the stream that failed, so this cannot come back here.
    write(process.stderr, `distill: cannot write to ${name}: ${printable(error.message)}\n`);
  });
}

/** `../package.json` is the CLI's own from both `src/bin.ts` and `dist/bin.js`. */
function ownVersion(): string {
  const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}

/** What to validate, or the text that `--help` or `--version` asks for. */
function readArguments(args: string[]) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        tolerant: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        "renderer-version": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }

  if (parsed.values.help) return { print: USAGE };
  if (parsed.values.version) return { print: `${ownVersion()}\n` };

  const [command, ...files] = parsed.positionals;
  if (command === undefined) throw new UsageError("no command given");
  if (command !== "validate") throw new UsageError(`unknown command "${command}"`);
  if (files.length === 0) throw new UsageError("no files given");
  const rendererVersion = parsed.values["renderer-version"] ?? ownVersion();
  if (!isSemver(rendererVersion))
    throw new UsageError(`--renderer-version "${rendererVersion}" is not a semver version`);

  return {
    files,
    json: parsed.values.json,
    options: { strict: !parsed.values.tolerant, rendererVersion },
  };
}

// Standard input can only be read once, however often "-" appears.
let stdin: Promise<string> | undefined;

async function validateFile(
  file: string,
  options: Parameters<typeof validate>[2],
): Promise<FileResult> {
  let content: string;
  try {
    content = file === "-" ? await (stdin ??= text(process.stdin)) : readFileSync(file, "utf8");
  } catch (error) {
    return failure(file, "unreadable_file", `cannot read: ${(error as Error).message}`);
  }
  return validate(file, content, options);
}

async function main(args: string[]): Promise<number> {
  const request = readArguments(args);
  if (request.print !== undefined) {
    write(process.stdout, request.print);
    return 0;
  }
  const { files, json, options } = request;

  const results: FileResult[] = [];
  let exitCode = 0;
  for (const file of files) {
    const result = await validateFile(file, options);
    results.push(result);

    const unreadable = result.error?.code === "unreadable_file";
    exitCode = Math.max(exitCode, unreadable ? 2 : result.valid ? 0 : 1);
    if (json) continue;
    if (unreadable)
      write(process.stderr, `${printable(`distill: ${file}: ${result.error?.message}`)}\n`);
    else write(process.stdout, formatResult(result));
  }
  if (json) write(process.stdout, `${printableJson({ results })}\n`);
  return exitCode;
}

try {
  const exitCode = await main(process.argv.slice(2));
  // A write error may have set 2 already.
  process.exitCode = Math.max(Number(process.exitCode ?? 0), exitCode);
} catch (error) {
  // Exit code 1 means "invalid document", so a crash must not end with it.
  process.exitCode = 2;
  const message = printable(error instanceof Error ? error.message : String(error));
  write(
    process.stderr,
    error instanceof UsageError
      ? `distill: ${message}\n\n${USAGE}`
      : `distill: unexpected error: ${message}\n`,
  );
}
