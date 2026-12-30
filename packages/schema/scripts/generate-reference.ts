// Builds docs/reference/** (Japanese Markdown) from toJSONSchema() and reference-descriptions.ts.
// `pnpm --filter @8sk-tty/distill-schema reference` writes the files.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURES, featurePath, indexStep } from "../src/features.ts";
import { toJSONSchema } from "../src/index.ts";
import { descriptions } from "./reference-descriptions.ts";

interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  additionalProperties?: Schema | boolean;
  patternProperties?: Record<string, Schema>;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minProperties?: number;
  maxProperties?: number;
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  format?: string;
}

/** A schema and the JSON pointer where it is written. */
interface Node {
  schema: Schema;
  at: string;
}

const HEADER =
  "<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->";

/** Where the reference shows a field. */
export interface Shown {
  page: string;
  /** The table row, as it is written on the page. */
  row: string;
  /** Set when the field is not written again: the pointer of the field whose row this is. */
  via?: string;
}

/** Constraints: `constraints()` shows these, for a field's own schema only. */
const CONSTRAINTS = new Set(
  "minimum maximum minLength maxLength minItems maxItems minProperties maxProperties pattern format".split(
    " ",
  ),
);
/** The JSON Schema keywords the reference accounts for. */
const KNOWN_KEYWORDS = new Set([
  ...CONSTRAINTS,
  // Shape: what the type column, the required column and the sections are made from.
  ..."type const enum required properties items anyOf oneOf $ref".split(" "),
  ..."additionalProperties patternProperties".split(" "),
  // Nothing to show.
  ..."$schema $id $defs title propertyNames".split(" "),
]);
/** Keywords whose value is a map from names to schemas. */
const SCHEMA_MAPS = new Set(["properties", "patternProperties", "$defs"]);
/** Keywords whose value is a schema, or a list of schemas. */
const SUBSCHEMAS = new Set(["items", "additionalProperties", "propertyNames", "anyOf", "oneOf"]);

/**
 * Where a schema sits below a field's union (`anyOf` / `oneOf`): a direct `member`, or the `item`
 * schema of an array member. `constraints()` shows the constraints of both in the field's column.
 */
type UnionPlace = "none" | "member" | "item";

/**
 * Throws on a keyword the reference would leave out: an unknown one, or a constraint anywhere
 * but on a field. A field with a `$ref` is not one of those places, as the `$ref` is followed.
 * The direct members of a field's union, and the items of an array member, count as the field
 * (e.g. 1 to 12 colours or a pair of numbers); anything deeper still throws.
 */
function checkKeywords(
  schema: unknown,
  at = "",
  isField = false,
  place: UnionPlace = "none",
): void {
  if (typeof schema !== "object" || schema === null) return;
  if (Array.isArray(schema)) {
    schema.forEach((item, i) => checkKeywords(item, `${at}/${i}`, false, place));
    return;
  }
  const showsConstraints = (isField && !("$ref" in schema)) || place !== "none";
  for (const [key, value] of Object.entries(schema)) {
    if (!KNOWN_KEYWORDS.has(key))
      throw new Error(`generate-reference.ts does not know the keyword "${key}" at "${at}"`);
    if (CONSTRAINTS.has(key) && !showsConstraints)
      throw new Error(`generate-reference.ts does not show the constraint "${key}" at "${at}"`);
    if (key === "anyOf" || key === "oneOf")
      checkKeywords(value, `${at}/${key}`, false, isField ? "member" : "none");
    else if (key === "items")
      checkKeywords(value, `${at}/${key}`, false, place === "member" ? "item" : "none");
    else if (SUBSCHEMAS.has(key)) checkKeywords(value, `${at}/${key}`, false, "none");
    if (SCHEMA_MAPS.has(key))
      for (const [name, child] of Object.entries(value as Record<string, unknown>))
        checkKeywords(child, `${at}/${key}/${name}`, key === "properties");
  }
}

/** Every field written inside a schema, as a pointer from it. `$ref`s are not followed. */
function fieldPointers(schema: unknown, at = ""): string[] {
  if (typeof schema !== "object" || schema === null) return [];
  return Object.entries(schema).flatMap(([key, value]) => {
    if (key !== "properties") return fieldPointers(value, `${at}/${key}`);
    return Object.entries(value as Record<string, unknown>).flatMap(([name, child]) => {
      const pointer = `${at}/properties/${name}`;
      return [pointer, ...fieldPointers(child, pointer)];
    });
  });
}

function build(document: Schema) {
  checkKeywords(document);
  const root: Node = { schema: document, at: "" };
  /** Where each field is shown, by JSON pointer. */
  const rows = new Map<string, Shown>();
  /** The rows built for the page being made, until `page()` claims them. */
  let pending: { pointer: string; text: string }[] = [];
  /** The sections built for that page, by their text, each with the object it came from. */
  let written = new Map<string, string>();
  /** Fields that are not written again, each with the one whose row is shown in its place. */
  const repeats: [copy: string, shown: string][] = [];

  /** `copy` has the same schema as the one at `shown`, so its fields are not written again. */
  function repeatsFields(copy: Node, shown: string) {
    for (const path of fieldPointers(copy.schema))
      repeats.push([`${copy.at}${path}`, `${shown}${path}`]);
  }

  function resolve(node: Node): Node {
    const name = node.schema.$ref?.replace("#/$defs/", "");
    return name === undefined ? node : { schema: document.$defs![name]!, at: `/$defs/${name}` };
  }

  /** Follows keys of the schema, and any `$ref` on the way. */
  function get(node: Node, ...path: (string | number)[]): Node {
    let current = resolve(node);
    for (const key of path) {
      const schema = (current.schema as Record<string | number, unknown>)[key] as Schema;
      current = { schema, at: `${current.at}/${key}` };
    }
    return resolve(current);
  }

  const field = (object: Node, name: string) => get(object, "properties", name);

  function options(node: Node): Node[] {
    const key = node.schema.anyOf ? "anyOf" : "oneOf";
    return (node.schema[key] ?? []).map((_, i) => get(node, key, i));
  }

  function describe(at: string): string {
    const text = descriptions[at];
    if (!text) throw new Error(`No description for "${at}" in reference-descriptions.ts`);
    return text;
  }

  const kindOf = (node: Node) => node.schema.properties?.type?.const as string | undefined;

  const rootField = (name: string) => field(root, name);
  const grid = options(rootField("root"))[0]!;
  /** Every block kind, in the order of the schema. */
  const blocks = options(get(field(grid, "children"), "items"));
  const blockKinds = new Set(blocks.map(kindOf));
  const isBlock = (node: Node) => blockKinds.has(kindOf(node));

  const code = (value: unknown) => `\`${String(value)}\``;

  /** The forms a node can take: the members of a union, of unions inside it, or the node itself. */
  const formsOf = (node: Node): Node[] =>
    node.schema.anyOf || node.schema.oneOf ? options(node).flatMap(formsOf) : [node];

  /** The pointers of the blocks or fields that an entry of `FEATURES` names. */
  function featurePointers(feature: string): string[] {
    const { owner, steps, value } = featurePath(feature);
    let nodes = [root];
    if (owner === "block") nodes = blocks;
    else if (owner !== undefined) nodes = blocks.filter((b) => kindOf(b) === owner);
    let pointers = nodes.map((node) => node.at);
    for (const step of steps) {
      const nth = indexStep(step);
      const name = nth?.name ?? step.replace("[]", "");
      const found = nodes.flatMap(formsOf).flatMap((form) => {
        if (name === "*")
          return typeof form.schema.additionalProperties === "object"
            ? [{ at: form.at, node: get(form, "additionalProperties") }]
            : [];
        return form.schema.properties?.[name]
          ? [{ at: `${form.at}/properties/${name}`, node: field(form, name) }]
          : [];
      });
      pointers = found.map(({ at }) => at);
      nodes = found.map(({ node }) => node);
      if (nth !== undefined || step.endsWith("[]"))
        nodes = nodes
          .flatMap(formsOf)
          .filter((form) => form.schema.items)
          .map((form) => get(form, "items"));
    }
    if (value !== undefined)
      pointers = pointers.filter((_, i) =>
        formsOf(nodes[i]!).some(
          ({ schema }) => schema.const === value || schema.enum?.includes(value),
        ),
      );
    if (pointers.length === 0)
      throw new Error(`The feature "${feature}" in features.ts matches nothing in the schema`);
    return pointers;
  }

  /** What the reference says about the version of a block or a field, by pointer. */
  const since = new Map<string, string[]>();
  for (const [version, features] of FEATURES) {
    const from = `v${version.replace(/^(\d+\.\d+)\.0$/, "$1")} から`;
    const values = new Map<string, string[]>();
    const add = (at: string, text: string) => since.set(at, [...(since.get(at) ?? []), text]);
    for (const feature of features) {
      const { value, steps } = featurePath(feature);
      const nth = indexStep(steps.at(-1) ?? "");
      for (const at of featurePointers(feature)) {
        if (nth !== undefined) add(at, `${nth.index + 1} 件目以降は ${from}`);
        else if (value === undefined) add(at, from);
        else values.set(at, [...(values.get(at) ?? []), code(value)]);
      }
    }
    for (const [at, names] of values) add(at, `${names.join("・")} は ${from}`);
  }
  const sinceNote = (at: string) => (since.has(at) ? `（${since.get(at)!.join("。")}）` : "");

  // `format` is written out in full wherever it is used; the reference shows it once.
  const inline = options(get(rootField("datasets"), "additionalProperties"))[0]!;
  const formatNode = field(get(field(inline, "columns"), "items"), "format");
  const formatSchema = JSON.stringify(formatNode.schema);
  const isFormat = (node: Node) => JSON.stringify(node.schema) === formatSchema;

  const cell = (text: string) => text.replaceAll("|", "\\|");

  /** `base` is the way from the page to docs/reference/. */
  function typeText(node: Node, base: string): string {
    const { schema } = node;
    if (schema.const !== undefined) return code(JSON.stringify(schema.const));
    if (schema.enum) return schema.enum.map((v) => code(JSON.stringify(v))).join(" | ");
    const union = options(node);
    if (union.length > 0) {
      if (union.every(isBlock)) {
        // More than the three of `repeat.props.template`.
        if (union.length > 3) return `[ブロック](${base}blocks.md)`;
        return union.map((b) => `[${code(kindOf(b))}](${base}blocks/${kindOf(b)}.md)`).join(" | ");
      }
      return [...new Set(union.map((o) => typeText(o, base)))].join(" | ");
    }
    if (Array.isArray(schema.type)) return schema.type.join(" | ");
    if (schema.type === "array") {
      const item = typeText(get(node, "items"), base);
      return item.includes(" | ") ? `(${item})[]` : `${item}[]`;
    }
    if (schema.type === "object" && !schema.properties && schema.additionalProperties)
      return `{ [キー]: ${typeText(get(node, "additionalProperties"), base)} }`;
    if (isFormat(node)) return `[Format](${base}format.md)`;
    return schema.type ?? "任意の値";
  }

  /** How a union member's form is named in front of its constraints. */
  const FORMS: Record<string, string> = {
    string: "文字列",
    number: "数値",
    integer: "整数",
    boolean: "真偽値",
    array: "配列",
    object: "オブジェクト",
  };

  /** The constraints of one schema, without those of its union members. */
  function ownConstraints(schema: Schema): string[] {
    const parts: string[] = [];
    // Zod writes the safe integer range on every integer; that is not worth showing.
    const min = schema.minimum === Number.MIN_SAFE_INTEGER ? undefined : schema.minimum;
    const max = schema.maximum === Number.MAX_SAFE_INTEGER ? undefined : schema.maximum;
    if (min !== undefined && min === max) parts.push(`${min}`);
    else if (min !== undefined && max !== undefined) parts.push(`${min}〜${max}`);
    else if (min !== undefined) parts.push(`${min} 以上`);
    else if (max !== undefined) parts.push(`${max} 以下`);
    const { minLength, maxLength } = schema;
    if (minLength !== undefined && minLength === maxLength) parts.push(`${minLength} 文字`);
    else if (minLength !== undefined && maxLength !== undefined)
      parts.push(`${minLength}〜${maxLength} 文字`);
    else if (minLength !== undefined) parts.push(`${minLength} 文字以上`);
    else if (maxLength !== undefined) parts.push(`${maxLength} 文字以下`);
    const { minItems, maxItems } = schema;
    if (minItems !== undefined && minItems === maxItems) parts.push(`${minItems} 件`);
    else if (minItems !== undefined && maxItems !== undefined)
      parts.push(`${minItems}〜${maxItems} 件`);
    else if (minItems !== undefined) parts.push(`${minItems} 件以上`);
    else if (maxItems !== undefined) parts.push(`${maxItems} 件以下`);
    const { minProperties, maxProperties } = schema;
    if (minProperties !== undefined && maxProperties !== undefined)
      parts.push(`キーは ${minProperties}〜${maxProperties} 個`);
    // Long patterns (date-time, semver, one-line text) are explained by the description.
    if (schema.format) parts.push(`${schema.format} 形式`);
    else if (schema.pattern && schema.pattern.length <= 40) parts.push(code(schema.pattern));
    return parts;
  }

  /**
   * The constraints of a field. A union also shows those of its members and of the items of an
   * array member, as `checkKeywords()` lets them be (e.g. 1 to 12 colours, each a `#rgb` colour).
   */
  function constraints(node: Node): string {
    const members = options(node);
    const real = members.filter((o) => o.schema.type !== "null");
    // A real union (more than one form besides null) names the form each constraint belongs to:
    // "配列は 1〜100 件" and not a bare "1〜100 件" next to a string or a number.
    const labelled = real.length > 1;
    const parts = ownConstraints(node.schema);
    for (const member of members) {
      const own = ownConstraints(member.schema);
      const items = member.schema.items ? ownConstraints(get(member, "items").schema) : [];
      if (labelled && member.schema.type !== "null") {
        const form = typeof member.schema.type === "string" ? FORMS[member.schema.type] : undefined;
        if (own.length > 0) parts.push(...own.map((c) => (form ? `${form}は ${c}` : c)));
        if (items.length > 0) parts.push(...items.map((c) => `各要素は ${c}`));
      } else parts.push(...own, ...items);
    }
    return [...new Set(parts)].join("、");
  }

  function row(object: Node, name: string, base: string): string {
    const value = field(object, name);
    // The description belongs to the field, even when the field is a `$ref`.
    const at = `${object.at}/properties/${name}`;
    const text = describe(at) + sinceNote(at);
    const required = object.schema.required?.includes(name) ? "✓" : "";
    const cells = [typeText(value, base), required, constraints(value), text];
    return `| ${code(name)} | ${cells.map(cell).join(" | ")} |`;
  }

  function table(object: Node, base: string, names = Object.keys(object.schema.properties!)) {
    return [
      "| フィールド | 型 | 必須 | 制約 | 説明 |",
      "| --- | --- | --- | --- | --- |",
      ...names.map((name) => {
        const text = row(object, name, base);
        pending.push({ pointer: `${object.at}/properties/${name}`, text });
        return text;
      }),
    ].join("\n");
  }

  function notes({ schema }: Node): string[] {
    if (schema.patternProperties?.["^x-"])
      return ["`x-` で始まるキーも書ける（ライブラリは無視する）。"];
    return typeof schema.additionalProperties === "object" ? ["ほかのキーも書ける。"] : [];
  }

  /** What tells the objects of a union apart: the first field with a fixed value or a few values. */
  function variantOf(object: Node, index: number): string {
    for (const [name, schema] of Object.entries(object.schema.properties ?? {})) {
      const values = schema.const !== undefined ? [schema.const] : schema.enum;
      if (values) return `${code(name)} が ${values.map(code).join("・")}`;
    }
    return `${index + 1} つ目`;
  }

  /**
   * The objects inside a field, each with its path. Blocks have pages of their own. When a union
   * holds several kinds of object, each gets a `variant` that its heading shows (the anchors differ).
   */
  function objectsIn(node: Node, path: string): { object: Node; path: string; variant?: string }[] {
    const { schema } = node;
    if (schema.properties) return isBlock(node) ? [] : [{ object: node, path }];
    if (schema.items) return objectsIn(get(node, "items"), `${path}[]`);
    if (schema.anyOf || schema.oneOf) {
      const found = options(node).map((o) => objectsIn(o, path));
      const several = found.filter((objects) => objects.length > 0).length > 1;
      return found.flatMap((objects, i) =>
        several
          ? objects.map((o) => ({ ...o, variant: o.variant ?? variantOf(o.object, i) }))
          : objects,
      );
    }
    if (typeof schema.additionalProperties === "object")
      return objectsIn(get(node, "additionalProperties"), `${path}.<キー>`);
    return [];
  }

  /** One section for every object reachable from a field. */
  function sections(object: Node, name: string, path: string, base: string): string[] {
    return objectsIn(field(object, name), path).flatMap(({ object: inner, path: at, variant }) => {
      if (isFormat(inner)) {
        repeatsFields(inner, formatNode.at);
        return [];
      }
      const kind = kindOf(inner);
      const before = pending.length;
      const own = [
        kind === undefined
          ? `## ${code(at)}${variant === undefined ? "" : `（${variant}）`}`
          : `## ${code(at)}（${code(kind)}）`,
        ...(kind === undefined ? [] : [describe(inner.at)]),
        table(inner, base),
        ...notes(inner),
      ].join("\n\n");
      // The same section can be reached twice (the columns of inline and ref datasets). `page()`
      // writes it once, so the second one stands on the rows of the first.
      const first = written.get(own);
      if (first === undefined) written.set(own, inner.at);
      else
        for (const { pointer } of pending.splice(before))
          repeats.push([pointer, `${first}${pointer.slice(inner.at.length)}`]);
      const nested = Object.keys(inner.schema.properties!).flatMap((child) =>
        sections(inner, child, `${at}.${child}`, base),
      );
      return [own, ...nested];
    });
  }

  /** A page's content. The rows built since the last call are on it. */
  function page(path: string, ...parts: string[]): string {
    for (const { pointer, text } of pending) rows.set(pointer, { page: path, row: text });
    pending = [];
    written = new Map();
    return `${[HEADER, ...new Set(parts)].join("\n\n")}\n`;
  }

  // Fields that every block has, with the same schema.
  const common = Object.keys(grid.schema.properties!).filter((name) => {
    const first = JSON.stringify(grid.schema.properties![name]);
    return blocks.every((b) => JSON.stringify(b.schema.properties![name]) === first);
  });

  function blockPage(block: Node): string {
    const base = "../";
    // A common field is repeated only where it differs (required, or its description).
    const own = Object.keys(block.schema.properties!).filter(
      (name) => !common.includes(name) || row(block, name, base) !== row(grid, name, base),
    );
    // The rest is on blocks.md: a common field's own row, and everything inside it.
    for (const name of common) {
      const at = `${block.at}/properties/${name}`;
      const shown = `${grid.at}/properties/${name}`;
      if (!own.includes(name)) repeats.push([at, shown]);
      repeatsFields({ schema: block.schema.properties![name]!, at }, shown);
    }
    return page(
      `blocks/${kindOf(block)}.md`,
      `# ${code(kindOf(block))} ブロック`,
      describe(block.at) + sinceNote(block.at),
      "下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。",
      "## フィールド",
      table(block, base, own),
      ...own
        .filter((name) => !common.includes(name))
        .flatMap((name) => sections(block, name, name, base)),
    );
  }

  const OWN_PAGES: Record<string, string> = {
    datasets: "[データセット](datasets.md)",
    filters: "[フィルタ](filters.md)",
    root: "[ブロック](blocks.md)",
  };

  const files: Record<string, string> = {
    "README.md": page(
      "README.md",
      "# Distill スキーマ v1 リファレンス",
      "Distill の文書（JSON）に書けるブロックとフィールドの一覧。",
      [
        "| ページ | 内容 |",
        "| --- | --- |",
        "| [文書](document.md) | 最上位のフィールド、`meta`、`report` |",
        "| [データセット](datasets.md) | `datasets` と列定義 |",
        "| [整形](format.md) | 数値と日付の `format` |",
        "| [フィルタ](filters.md) | `filters` |",
        "| [ブロックの共通フィールド](blocks.md) | どのブロックにも書けるフィールド、`layout`、`print` |",
      ].join("\n"),
      "## ブロック",
      [
        "| 種類 | 内容 |",
        "| --- | --- |",
        ...blocks.map(
          (b) =>
            `| [${code(kindOf(b))}](blocks/${kindOf(b)}.md) | ${cell(describe(b.at) + sinceNote(b.at))} |`,
        ),
      ].join("\n"),
      "## 検証の規則",
      [
        "- 厳格モード（CLI、Playground、公開している JSON Schema）は、未知のキーもエラーにする。描画するときの寛容な検証は、未知のキーを無視して警告する",
        "- 未知のブロックや不正なブロックは、そのブロックだけが代替表示になる。文書全体は失敗しない（`root` がそうなった場合は、文書全体が 1 つの代替表示になる）",
        "- 表の「必須」に ✓ があるフィールドは省略できない",
      ].join("\n"),
    ),
    "document.md": page(
      "document.md",
      "# 文書",
      "文書の最上位のフィールド。",
      table(root, ""),
      ...notes(root),
      Object.entries(OWN_PAGES)
        .map(([name, link]) => `- ${code(name)} の詳細: ${link}`)
        .join("\n"),
      ...Object.keys(document.properties!)
        .filter((name) => !(name in OWN_PAGES))
        .flatMap((name) => sections(root, name, name, "")),
    ),
    "datasets.md": page(
      "datasets.md",
      "# データセット",
      describe("/properties/datasets"),
      ...sections(root, "datasets", "datasets", ""),
    ),
    "format.md": page(
      "format.md",
      "# 整形（format）",
      "列、KPI の値と比較、グラフの系列の `format` に書く。`Intl` のオプションのうち、下の表のキーと値だけを受け付ける。",
      [
        "- 範囲外の値や、組み合わせられない指定は、その `format` を使わず、既定の整形（数値は `decimal`、日付は `medium`）で描いて警告する。date の列の `timeStyle` だけは、そのキーを無視して残りの指定を使う",
        "- 厳格モードでは、範囲外の値と、文書だけで判定できる組み合わせの誤り（桁数の大小、通貨や単位の指定漏れ、date の列の `timeStyle`）をエラーにする。実行環境の `Intl` が対応していない `unit` は、厳格モードでも警告にする",
        "- グラフでは、系列の `format`、列の `format`、既定の順に優先する",
      ].join("\n"),
      table(formatNode, ""),
    ),
    "filters.md": page(
      "filters.md",
      "# フィルタ",
      describe("/properties/filters") + sinceNote("/properties/filters"),
      "フィルタどうしは、すべてに合う行に絞り込む（AND）。空の値は絞り込まない。フィルタは認可の仕組みではない。",
      ...sections(root, "filters", "filters", ""),
    ),
    "blocks.md": page(
      "blocks.md",
      "# ブロックの共通フィールド",
      "どのブロックにも書けるフィールド。必須かどうかがブロックで違うものは、各ブロックのページに書く。",
      table(grid, "", common),
      ...notes(grid),
      "`layout` は、`narrow` / `medium`、モード別（`dashboard` / `report`）、基本の `colSpan` の順に優先する。",
      ...common.flatMap((name) => sections(grid, name, name, "")),
      "## ブロックの種類",
      blocks
        .map((b) => `- [${code(kindOf(b))}](blocks/${kindOf(b)}.md)${sinceNote(b.at)}`)
        .join("\n"),
    ),
  };
  for (const block of blocks) files[`blocks/${kindOf(block)}.md`] = blockPage(block);

  // A root can be written out again (`switch`); it is on the page of its kind.
  for (const option of options(rootField("root"))) {
    const block = blocks.find((b) => JSON.stringify(b.schema) === JSON.stringify(option.schema));
    if (block) repeatsFields(option, block.at);
  }
  // The variants of `repeat.props.template` are block kinds again, shown on their pages. Noted
  // last, after the rows their common fields are copies of.
  const repeatBlock = blocks.find((b) => kindOf(b) === "repeat")!;
  for (const variant of options(field(field(repeatBlock, "props"), "template")))
    repeatsFields(variant, blocks.find((b) => kindOf(b) === kindOf(variant))!.at);
  // In the order they were noted, so that a copy of a copy is reached too. A row stands for
  // another field only when it says the same thing.
  for (const [copy, shown] of repeats) {
    const source = rows.get(shown);
    if (source && !rows.has(copy) && descriptions[copy] === descriptions[shown])
      rows.set(copy, { ...source, via: source.via ?? shown });
  }

  return { files, rendered: new Set(rows.keys()), rows };
}

/** The reference pages, the JSON pointers of the fields they show, and where each is shown. */
export function buildReference(schema: object = toJSONSchema()) {
  return build(schema as Schema);
}

/** The reference as file contents, keyed by path under docs/reference/. */
export function generateReference(schema?: object): Record<string, string> {
  return buildReference(schema).files;
}

if (import.meta.main) {
  const dir = fileURLToPath(new URL("../../../docs/reference/", import.meta.url));
  const files = generateReference();
  // Pages that are no longer generated must not stay behind.
  rmSync(dir, { recursive: true, force: true });
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}
