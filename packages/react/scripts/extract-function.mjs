// Cuts one top-level `function <name>(...) {...}` declaration out of built JavaScript.
//
// The JavaScript engine decides where the function ends: the result is the shortest slice from the
// declaration to a closing brace that compiles. A brace inside a string, template literal, regex or
// comment leaves that slice unfinished, so the layout of the build output (indentation, minification)
// does not matter. The text is only compiled, never run.

/** @returns the source text of the function; throws when there is no complete one. */
export function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`function ${name} is not in the source`);
  for (let end = source.indexOf("}", start); end !== -1; end = source.indexOf("}", end + 1)) {
    const candidate = source.slice(start, end + 1);
    if (compiles(candidate)) return candidate;
  }
  throw new Error(`no complete function ${name} could be cut from the source`);
}

function compiles(candidate) {
  try {
    // The newline keeps a trailing line comment from swallowing the closing parenthesis.
    const compiled = new Function(`"use strict";(${candidate}\n)`);
    return typeof compiled === "function";
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}
