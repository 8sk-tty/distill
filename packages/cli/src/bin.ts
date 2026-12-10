#!/usr/bin/env node
// The `distill` command. Exit codes: 0 valid, 1 invalid, 2 usage error, unreadable file or crash.
import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { isSemver } from "@8sk-tty/distill-schema";
import { formatResult, printable, printableJson } from "./text.ts";
import { failure, validate, type FileResult } from "./validate.ts";

const USAGE = `Usage: distill validate [options] <file...|->

Validates Distill documents (JSON). "-" reads from standard input.

Options:
  --tolerant                   report what a newer schema may allow as warnings, not errors
  --json                       print the results as JSON
  --renderer-version <semver>  renderer to check "minRenderer" against (default: this CLI's version)

Exit codes: 0 valid, 1 invalid, 2 usage error, unreadable file or unexpected error
`;

class UsageError extends Error {}

/** `../package.json` is the CLI's own from both `src/bin.ts` and `dist/bin.js`. */
function ownVersion(): string {
  const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}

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
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }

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
  const { files, json, options } = readArguments(args);

  const results: FileResult[] = [];
  let exitCode = 0;
  for (const file of files) {
    const result = await validateFile(file, options);
    results.push(result);

    const unreadable = result.error?.code === "unreadable_file";
    exitCode = Math.max(exitCode, unreadable ? 2 : result.valid ? 0 : 1);
    if (json) continue;
    if (unreadable)
      process.stderr.write(`${printable(`distill: ${file}: ${result.error?.message}`)}\n`);
    else process.stdout.write(formatResult(result));
  }
  if (json) process.stdout.write(`${printableJson({ results })}\n`);
  return exitCode;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Exit code 1 means "invalid document", so a crash must not end with it.
  process.exitCode = 2;
  const message = printable(error instanceof Error ? error.message : String(error));
  process.stderr.write(
    error instanceof UsageError
      ? `distill: ${message}\n\n${USAGE}`
      : `distill: unexpected error: ${message}\n`,
  );
}
