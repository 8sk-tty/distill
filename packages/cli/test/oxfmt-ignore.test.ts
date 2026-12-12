import { expect, test } from "bun:test";

const root = `${import.meta.dirname}/../../..`;

// A generator owns the layout of its output, so `pnpm format` must not rewrite it.
test("oxfmt ignores every file that scripts/build-registry.mjs writes", async () => {
  const config = await Bun.file(`${root}/.oxfmtrc.json`).json();
  const ignored = (config.ignorePatterns as string[]).map((pattern) => new Bun.Glob(pattern));
  const built = await Array.fromAsync(new Bun.Glob("registry/public/r/**").scan({ cwd: root }));
  expect(built).not.toEqual([]);
  expect(built.filter((file) => !ignored.some((glob) => glob.match(file)))).toEqual([]);
});
