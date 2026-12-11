import { z } from "zod";
// src/extensible.ts
/**
* `x-*` extension keys (ADR 0002 A-9) are allowed on exactly four kinds of objects:
* the document, blocks, datasets and columns. This module owns both halves of that rule:
* the Zod behaviour (accept `x-*`, reject other unknown keys) and the JSON Schema
* post-processing (`additionalProperties: false` + `patternProperties: { "^x-": {} }`).
*/
const extensibleSchemas = /* @__PURE__ */ new WeakSet();
function isExtensionKey(key) {
	return key.startsWith("x-");
}
/**
* An object that accepts `x-*` keys and rejects every other unknown key with an
* `unrecognized_keys` issue (the same issue code `z.strictObject` uses).
* `x-*` values pass through untouched at runtime but are not part of the static type.
*/
function extensible(shape) {
	const known = new Set(Object.keys(shape));
	const schema = z.object(shape).catchall(z.unknown()).superRefine((value, ctx) => {
		const unknown = Object.keys(value).filter((k) => !known.has(k) && !isExtensionKey(k));
		if (unknown.length > 0) ctx.addIssue({
			code: "unrecognized_keys",
			keys: unknown,
			input: value
		});
	});
	extensibleSchemas.add(schema);
	return schema;
}
/** `toJSONSchema` override hook: turns extensible objects into closed objects that allow `^x-`. */
function applyExtensionKeys(ctx) {
	if (extensibleSchemas.has(ctx.zodSchema)) {
		ctx.jsonSchema.additionalProperties = false;
		ctx.jsonSchema.patternProperties = { "^x-": {} };
	}
}
// src/layout.ts
const colSpan = z.int().min(1).max(12);
const overrideShape = {
	colSpan: colSpan.optional(),
	order: z.int().optional()
};
/** Final v1 shape of `layout` (ADR 0002 B). */
const layoutSchema = z.strictObject({
	colSpan: colSpan.optional(),
	narrow: z.strictObject({
		...overrideShape,
		hidden: z.boolean().optional()
	}).optional(),
	medium: z.strictObject({
		...overrideShape,
		hidden: z.boolean().optional()
	}).optional(),
	dashboard: z.strictObject(overrideShape).optional(),
	report: z.strictObject(overrideShape).optional(),
	slides: z.strictObject({
		...overrideShape,
		template: z.enum([
			"cover",
			"hero",
			"two-column",
			"kpi-chart"
		]).optional()
	}).optional()
});
const modeSchema = z.enum([
	"dashboard",
	"report",
	"slides"
]);
const visibilitySchema = z.array(modeSchema);
const printSchema = z.strictObject({
	maxRows: z.int().min(0).optional(),
	breakBefore: z.boolean().optional(),
	keepTogether: z.boolean().optional()
});
// src/format.ts
const digits = z.int().min(0).max(20);
const dateTimeStyle = z.enum([
	"full",
	"long",
	"medium",
	"short"
]);
/** Allow-listed Intl options (ADR 0002 B "整形"). */
const formatSchema = z.strictObject({
	style: z.enum([
		"decimal",
		"percent",
		"currency",
		"unit"
	]).optional(),
	currency: z.string().regex(/^[A-Z]{3}$/, "ISO 4217 code in upper case").optional(),
	unit: z.string().min(1).optional(),
	notation: z.enum(["standard", "compact"]).optional(),
	signDisplay: z.enum([
		"auto",
		"always",
		"exceptZero",
		"never"
	]).optional(),
	minimumFractionDigits: digits.optional(),
	maximumFractionDigits: digits.optional(),
	useGrouping: z.boolean().optional(),
	dateStyle: dateTimeStyle.optional(),
	timeStyle: dateTimeStyle.optional()
});
/**
* Combinations that are individually valid but cannot be rendered as written.
* Returns human-readable problems; an empty array means the format is usable.
*/
function checkFormatCombination(format, ctx = {}) {
	const problems = [];
	const { minimumFractionDigits: min, maximumFractionDigits: max } = format;
	if (min !== void 0 && max !== void 0 && min > max) problems.push(`minimumFractionDigits (${min}) is greater than maximumFractionDigits (${max})`);
	if (format.style === "currency" && !format.currency && !ctx.currency) problems.push("style \"currency\" needs format.currency or meta.currency");
	if (format.style === "unit" && !format.unit) problems.push("style \"unit\" needs format.unit");
	if (ctx.columnType === "date" && format.timeStyle !== void 0) problems.push("timeStyle is not allowed on a date column");
	return problems;
}
/** Whether the running Intl engine accepts the unit (engine-dependent, so callers only warn). */
function isSupportedUnit(unit) {
	try {
		new Intl.NumberFormat("en", {
			style: "unit",
			unit
		});
		return true;
	} catch {
		return false;
	}
}
// src/blocks/props.ts
const sentimentSchema = z.enum([
	"positive",
	"negative",
	"neutral"
]);
const sortItem = z.strictObject({
	field: z.string().min(1),
	dir: z.enum(["asc", "desc"])
});
const gridPropsSchema = z.strictObject({ columns: z.literal(12).optional() });
const switchPropsSchema = z.strictObject({
	control: z.enum([
		"tabs",
		"select",
		"segmented"
	]),
	label: z.string().optional(),
	printAs: z.enum([
		"all",
		"current",
		"hide"
	]).optional(),
	defaultValue: z.string().optional()
});
const comparisonSchema = z.strictObject({
	label: z.string().optional(),
	value: z.number(),
	kind: z.enum(["relative", "absolute"]),
	format: formatSchema.optional(),
	sentiment: sentimentSchema.optional()
});
const kpiItemSchema = z.strictObject({
	label: z.string(),
	value: z.number().nullable(),
	format: formatSchema.optional(),
	sentiment: sentimentSchema.optional(),
	comparisons: z.array(comparisonSchema).optional()
});
const kpiGridPropsSchema = z.strictObject({ items: z.array(kpiItemSchema) });
const CHART_TYPES = [
	"bar",
	"line",
	"area",
	"pie",
	"donut",
	"scatter",
	"heatmap",
	"funnel",
	"waterfall"
];
const chartPropsSchema = z.strictObject({
	chartType: z.enum(CHART_TYPES),
	x: z.string().min(1),
	series: z.array(z.strictObject({
		field: z.string().min(1),
		label: z.string().optional(),
		format: formatSchema.optional()
	})).min(1),
	stacked: z.boolean().optional()
});
const tablePropsSchema = z.strictObject({
	columns: z.array(z.string()).optional(),
	defaultSort: z.array(sortItem).optional()
});
const textItem = z.strictObject({ text: z.string() });
/** Document-side insight props: lists may be omitted or null. */
const insightPropsSchema = z.strictObject({
	summary: z.string(),
	highlights: z.array(textItem).nullable().optional(),
	concerns: z.array(textItem).nullable().optional()
});
/**
* Generator-side insight schema for LLM strict structured output (ADR 0002, frozen in v0.1).
* Every key is required, absence is `null`, and no additional properties are allowed.
* Wrap the result as `{ id, type: "insight", props }`. Do not derive it from `insightPropsSchema`.
*/
const insightSchema = z.strictObject({
	summary: z.string(),
	highlights: z.array(textItem).nullable(),
	concerns: z.array(textItem).nullable()
});
const markdownPropsSchema = z.strictObject({ content: z.string() });
// src/blocks/schemas.ts
function defineSchemaBlock(def) {
	return {
		name: def.name,
		props: def.props
	};
}
const BLOCK_TYPES = [
	"grid",
	"switch",
	"kpi_grid",
	"chart",
	"table",
	"insight",
	"markdown",
	"custom"
];
const CONTAINER_TYPES = ["grid", "switch"];
function baseShape() {
	return {
		id: z.string().min(1),
		title: z.string().optional(),
		description: z.string().optional(),
		dataset: z.string().min(1).optional(),
		layout: layoutSchema.optional(),
		visibility: visibilitySchema.optional(),
		print: printSchema.optional()
	};
}
/**
* Builds the schema of every block type with the given `children` schema.
* Node schemas (per-block validation) use `z.array(z.unknown())`; the authoring tree uses the recursive union.
*/
function buildBlockSchemas(children) {
	const base = baseShape();
	return {
		grid: extensible({
			...base,
			type: z.literal("grid"),
			props: gridPropsSchema.optional(),
			children
		}),
		switch: extensible({
			...base,
			type: z.literal("switch"),
			props: switchPropsSchema,
			children
		}),
		kpi_grid: extensible({
			...base,
			type: z.literal("kpi_grid"),
			props: kpiGridPropsSchema
		}),
		chart: extensible({
			...base,
			type: z.literal("chart"),
			dataset: z.string().min(1),
			props: chartPropsSchema
		}),
		table: extensible({
			...base,
			type: z.literal("table"),
			dataset: z.string().min(1),
			props: tablePropsSchema.optional()
		}),
		insight: extensible({
			...base,
			type: z.literal("insight"),
			props: insightPropsSchema
		}),
		markdown: extensible({
			...base,
			type: z.literal("markdown"),
			props: markdownPropsSchema
		}),
		custom: extensible({
			...base,
			type: z.literal("custom"),
			name: z.string().min(1),
			props: z.unknown().optional()
		})
	};
}
function buildCustomVariant(def) {
	return extensible({
		...baseShape(),
		type: z.literal("custom"),
		name: z.literal(def.name),
		props: def.props
	});
}
/** Per-block schemas: containers' children are validated one by one afterwards. */
const nodeSchemas = buildBlockSchemas(z.array(z.unknown()));
// src/dataset.ts
const columnTypeSchema = z.enum([
	"string",
	"number",
	"boolean",
	"date",
	"datetime"
]);
const columnSchema = extensible({
	key: z.string().min(1),
	label: z.string().optional(),
	type: columnTypeSchema,
	format: formatSchema.optional(),
	align: z.enum([
		"left",
		"center",
		"right"
	]).optional(),
	unit: z.string().optional()
});
const cellSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.null()
]);
const rowSchema = z.record(z.string(), cellSchema);
const inlineDatasetSchema = extensible({
	type: z.literal("inline"),
	columns: z.array(columnSchema),
	rows: z.array(rowSchema)
});
const refDatasetSchema = extensible({
	type: z.literal("ref"),
	sourceKey: z.string().min(1),
	columns: z.array(columnSchema)
});
/** Reserved for v0.3. The payload is opaque until then. */
const urlDatasetSchema = z.looseObject({ type: z.literal("url") });
const datasetSchema = z.discriminatedUnion("type", [
	inlineDatasetSchema,
	refDatasetSchema,
	urlDatasetSchema
]);
const DATASET_TYPES = [
	"inline",
	"ref",
	"url"
];
const dateValue = z.iso.date();
const datetimeValue = z.iso.datetime({ offset: true });
/**
* Whether a cell value matches its column type (ADR 0002 "行の扱い").
* `null` is the missing value and is valid for every type. Renderers treat invalid cells as missing.
*/
function isCellValueValid(type, value) {
	if (value === null) return true;
	switch (type) {
		case "string": return typeof value === "string";
		case "number": return typeof value === "number" && Number.isFinite(value);
		case "boolean": return typeof value === "boolean";
		case "date": return dateValue.safeParse(value).success;
		case "datetime": return datetimeValue.safeParse(value).success;
	}
}
// src/filter.ts
/** Filter wire shape, defined in v0.1 and applied from v0.2 (ADR 0002). No `x-*` keys. */
const filterSchema = z.strictObject({
	id: z.string().min(1),
	type: z.enum([
		"select",
		"multi_select",
		"date_range",
		"search"
	]),
	label: z.string().optional(),
	options: z.array(z.string()).optional(),
	bindings: z.array(z.strictObject({
		dataset: z.string().min(1),
		field: z.string().min(1)
	}))
});
// src/semver.ts
const ID = "(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)";
const SEMVER_PATTERN = new RegExp(`^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${ID}(?:\\.${ID})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`);
const semverSchema = z.string().regex(SEMVER_PATTERN, "semver (e.g. 0.2.0)");
function isSemver(value) {
	return SEMVER_PATTERN.test(value);
}
/** Compares non-negative integers given as digit strings without losing precision. */
function compareNumeric(a, b) {
	const x = BigInt(a);
	const y = BigInt(b);
	return x < y ? -1 : x > y ? 1 : 0;
}
function compareIdentifiers(a, b) {
	const an = /^\d+$/.test(a);
	const bn = /^\d+$/.test(b);
	if (an && bn) return compareNumeric(a, b);
	if (an) return -1;
	if (bn) return 1;
	return a < b ? -1 : a > b ? 1 : 0;
}
/** Compares two semver strings. Returns -1, 0 or 1. Throws on invalid input. */
function compareSemver(a, b) {
	const ma = SEMVER_PATTERN.exec(a);
	const mb = SEMVER_PATTERN.exec(b);
	if (!ma || !mb) throw new Error(`Invalid semver: ${!ma ? a : b}`);
	for (let i = 1; i <= 3; i++) {
		const d = compareNumeric(ma[i], mb[i]);
		if (d !== 0) return d;
	}
	const pa = ma[4];
	const pb = mb[4];
	if (pa === void 0 && pb === void 0) return 0;
	if (pa === void 0) return 1;
	if (pb === void 0) return -1;
	const ia = pa.split(".");
	const ib = pb.split(".");
	for (let i = 0; i < Math.max(ia.length, ib.length); i++) {
		const x = ia[i];
		const y = ib[i];
		if (x === void 0) return -1;
		if (y === void 0) return 1;
		const d = compareIdentifiers(x, y);
		if (d !== 0) return d;
	}
	return 0;
}
// src/document.ts
const metaSchema = z.strictObject({
	title: z.string(),
	subtitle: z.string().optional(),
	generatedAt: z.iso.datetime({ offset: true }).optional(),
	locale: z.string().min(1).optional(),
	currency: z.string().regex(/^[A-Z]{3}$/, "ISO 4217 code in upper case").optional(),
	timezone: z.string().min(1).optional()
});
/** Top-level fields other than the tree; used by the tolerant parser for the envelope. */
const envelopeSchema = extensible({
	$schema: z.string().optional(),
	version: z.literal("1"),
	minRenderer: semverSchema.optional(),
	meta: z.unknown(),
	datasets: z.unknown().optional(),
	filters: z.unknown().optional(),
	root: z.unknown()
});
let cachedDefault;
/**
* The strict authoring schema of a whole document (the recursive tree).
* Used for the published JSON Schema and the Zod/Ajv parity test. The runtime parser
* (`safeParseDocument`) validates block by block instead and never fails on one bad block.
*/
function documentSchema(options = {}) {
	const blocks = options.blocks ?? [];
	if (blocks.length === 0 && cachedDefault) return cachedDefault;
	let blockUnion;
	const s = buildBlockSchemas(z.array(z.lazy(() => blockUnion)));
	const customs = blocks.length > 0 ? blocks.map(buildCustomVariant) : [s.custom];
	blockUnion = z.union([
		s.grid,
		s.switch,
		s.kpi_grid,
		s.chart,
		s.table,
		s.insight,
		s.markdown,
		...customs
	]);
	const schema = extensible({
		$schema: z.string().optional(),
		version: z.literal("1"),
		minRenderer: semverSchema.optional(),
		meta: metaSchema,
		datasets: z.record(z.string(), datasetSchema).optional(),
		filters: z.array(filterSchema).optional(),
		root: z.union([s.grid, s.switch])
	});
	if (blocks.length === 0) cachedDefault = schema;
	return schema;
}
// src/json-schema.ts
const SCHEMA_URL = "https://8sk-tty.github.io/distill/schema/v1.json";
/**
* The published JSON Schema of a document (strict: unknown keys are rejected, `x-*` allowed
* on documents, blocks, datasets and columns). Pass `blocks` to include registered custom blocks.
*/
function toJSONSchema(options = {}) {
	const { $schema, ...rest } = z.toJSONSchema(documentSchema(options), {
		target: "draft-2020-12",
		io: "input",
		unrepresentable: "any",
		override: (ctx) => applyExtensionKeys(ctx)
	});
	return {
		$schema,
		...options.blocks && options.blocks.length > 0 ? {} : { $id: SCHEMA_URL },
		title: "Distill document (schema v1)",
		...rest
	};
}
/**
* JSON Schema of `insightSchema`, for LLM strict structured output.
* No `$schema` key, since some providers reject it.
*/
function insightJsonSchema() {
	const { $schema: _ignored, ...rest } = z.toJSONSchema(insightSchema, {
		target: "draft-2020-12",
		io: "output"
	});
	return rest;
}
// src/sort.ts
/**
* The single rule for table sorting (ADR 0002): applied to `defaultSort` at load time and to
* `state.sort[tableId]` before rendering or calling a resolver. Drops fields that are not
* displayed and repeated fields, keeping the first occurrence.
*/
function sanitizeTableSort(displayedKeys, sort) {
	const allowed = new Set(displayedKeys);
	const seen = /* @__PURE__ */ new Set();
	const kept = [];
	const removed = [];
	for (const s of sort) {
		if (!allowed.has(s.field) || seen.has(s.field)) {
			removed.push(s.field);
			continue;
		}
		seen.add(s.field);
		kept.push(s);
	}
	return {
		sort: kept,
		removed
	};
}
// src/parse.ts
var DistillParseError = class extends Error {
	diagnostics;
	constructor(diagnostics) {
		super(`Invalid Distill document: ${diagnostics.map((d) => d.message).join("; ")}`);
		this.name = "DistillParseError";
		this.diagnostics = diagnostics;
	}
};
const SEMANTIC_CODES = /* @__PURE__ */ new Set([
	"duplicate_id",
	"dataset_missing",
	"dataset_unusable",
	"chart_ref_dataset",
	"column_not_found",
	"table_reference_removed",
	"format_combination",
	"switch_default_not_found",
	"locale_invalid",
	"timezone_invalid",
	"renderer_too_old"
]);
/** Problems that a newer document can legitimately contain: warnings, errors in strict mode. */
const FORWARD_CODES = /* @__PURE__ */ new Set([
	"unknown_block_type",
	"unknown_value",
	"unknown_custom_block",
	"unknown_key",
	"unknown_dataset_type",
	"field_dropped",
	"filter_invalid",
	"table_reference_removed",
	"format_combination",
	"switch_default_not_found",
	"locale_invalid",
	"timezone_invalid",
	"renderer_too_old"
]);
function report(ctx, code, path, message, extra = {}) {
	const forward = extra.forward ?? FORWARD_CODES.has(code);
	const d = {
		code,
		severity: extra.severity ?? (forward && !ctx.strict ? "warning" : "error"),
		category: extra.category ?? (SEMANTIC_CODES.has(code) ? "semantic" : "structural"),
		path,
		message
	};
	if (extra.blockId !== void 0) d.blockId = extra.blockId;
	ctx.diagnostics.push(d);
}
function isPlainObject(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function pathToString(path) {
	let s = "";
	for (const p of path) s += typeof p === "number" ? `[${p}]` : s === "" ? p : `.${p}`;
	return s;
}
function describeIssues(issues) {
	return issues.map((i) => i.path.length > 0 ? `${pathToString(i.path)}: ${i.message}` : i.message).join("; ");
}
function shallowCopy(v) {
	if (Array.isArray(v)) return [...v];
	if (isPlainObject(v)) {
		const out = {};
		for (const [k, x] of Object.entries(v)) Object.defineProperty(out, k, {
			value: x,
			enumerable: true,
			writable: true,
			configurable: true
		});
		return out;
	}
	return v;
}
/**
* Copy-on-write along one path: every object on the way to the last key is copied once, so the
* caller's input is never mutated and nothing outside the path is copied (no recursion, no depth limit).
*/
function makeWritable(root, path, copied) {
	let cur = root;
	for (let i = 0; i < path.length - 1; i++) {
		const key = path[i];
		const child = cur[key];
		if (!isPlainObject(child) && !Array.isArray(child)) return;
		if (!copied.has(child)) {
			const c = shallowCopy(child);
			copied.add(c);
			cur[key] = c;
			cur = c;
		} else cur = child;
	}
}
/** An `invalid_value` issue on a string for an enum with several members: a value a newer document may use. */
function isUnknownEnumValue(raw, issue) {
	return issue.code === "invalid_value" && issue.values.length > 1 && typeof getAt(raw, issue.path) === "string";
}
function deleteAt(root, path) {
	let cur = root;
	for (let i = 0; i < path.length - 1; i++) {
		if (!isPlainObject(cur) && !Array.isArray(cur)) return;
		cur = cur[path[i]];
	}
	if (isPlainObject(cur)) delete cur[path[path.length - 1]];
}
function getAt(root, path) {
	let cur = root;
	for (const k of path) {
		if (!isPlainObject(cur) && !Array.isArray(cur)) return void 0;
		cur = cur[k];
	}
	return cur;
}
/** A container's own optional fields that can be dropped without losing the container. */
const CONTAINER_DROPPABLE = /* @__PURE__ */ new Set([
	"title",
	"description",
	"dataset",
	"layout",
	"visibility",
	"print"
]);
/**
* How tolerant mode repairs an issue, if it can: an invalid `format` is dropped, an invalid cell
* becomes `null` (missing) and a row that is not an object becomes an empty row. A container
* (grid, switch) also drops its own invalid fields instead of falling back with all its children.
*/
function repairOf(path, mode) {
	if (mode === "none") return void 0;
	if (path[0] === "rows" && typeof path[1] === "number") {
		if (path.length === 2) return {
			path: path.slice(0, 2),
			action: "set",
			value: {}
		};
		return {
			path: path.slice(0, 3),
			action: "set",
			value: null
		};
	}
	const i = path.lastIndexOf("format");
	if (i >= 0) return {
		path: path.slice(0, i + 1),
		action: "delete"
	};
	if (mode === "grid" || mode === "switch") {
		const top = path[0];
		if (typeof top === "string" && CONTAINER_DROPPABLE.has(top)) return {
			path: [top],
			action: "delete"
		};
		if (top === "props") {
			if (mode === "grid") return {
				path: ["props"],
				action: "delete"
			};
			if (path[1] === "control" || path.length === 1) return {
				path: ["props"],
				action: "set",
				value: { control: "tabs" }
			};
			return {
				path: ["props", path[1]],
				action: "delete"
			};
		}
	}
}
function setAt(root, path, value) {
	const parent = getAt(root, path.slice(0, -1));
	if (isPlainObject(parent) || Array.isArray(parent)) parent[path[path.length - 1]] = value;
}
/**
* Validates one unit (block, dataset, filter...) with the strict schema.
* Tolerant mode strips unknown keys and drops invalid `format` fields, then re-validates.
* Strict mode accepts nothing that the strict schema rejects.
*/
function validateUnit(schema, input, strict, mode = "default") {
	const result = {
		ok: false,
		issues: [],
		ignored: [],
		dropped: []
	};
	let current = input;
	let cloned = false;
	const copied = /* @__PURE__ */ new WeakSet();
	for (let attempt = 0; attempt < 4; attempt++) {
		const r = schema.safeParse(current);
		if (r.success) {
			result.ok = true;
			result.data = r.data;
			return result;
		}
		const issues = r.error.issues;
		if (strict) {
			result.issues = issues;
			return result;
		}
		const unknown = issues.filter((i) => i.code === "unrecognized_keys");
		const others = issues.filter((i) => i.code !== "unrecognized_keys");
		const repairs = others.map((i) => repairOf(i.path, mode));
		if (!repairs.every((p) => p !== void 0)) {
			result.issues = others;
			return result;
		}
		if (!cloned) {
			current = shallowCopy(current);
			if (typeof current === "object" && current !== null) copied.add(current);
			cloned = true;
		}
		for (const i of unknown) {
			if (i.code !== "unrecognized_keys") continue;
			for (const key of i.keys) {
				makeWritable(current, [...i.path, key], copied);
				deleteAt(current, [...i.path, key]);
			}
			result.ignored.push(i);
		}
		const byPath = /* @__PURE__ */ new Map();
		others.forEach((issue, n) => {
			const repair = repairs[n];
			const k = JSON.stringify(repair.path);
			const e = byPath.get(k) ?? {
				repair,
				issues: []
			};
			e.issues.push(issue);
			byPath.set(k, e);
		});
		for (const { repair, issues: its } of byPath.values()) {
			makeWritable(current, repair.path, copied);
			if (repair.action === "delete") deleteAt(current, repair.path);
			else setAt(current, repair.path, repair.value);
			result.dropped.push({
				path: repair.path,
				issues: its
			});
		}
	}
	result.issues = [];
	return result;
}
function reportRepairs(ctx, base, r, blockId) {
	for (const i of r.ignored) {
		if (i.code !== "unrecognized_keys") continue;
		report(ctx, "unknown_key", [...base, ...i.path], `Unknown key(s) ignored: ${i.keys.join(", ")}`, { blockId });
	}
	for (const d of r.dropped) {
		const what = d.path[0] === "rows" ? d.path.length === 2 ? "Invalid row treated as empty" : "Invalid cell treated as missing" : "Invalid field dropped";
		report(ctx, "field_dropped", [...base, ...d.path], `${what}: ${describeIssues(d.issues)}`, { blockId });
	}
}
function strictUnknownKeys(issues) {
	return issues.length > 0 && issues.every((i) => i.code === "unrecognized_keys");
}
function parseMeta(ctx, raw) {
	const path = ["meta"];
	if (!isPlainObject(raw)) {
		report(ctx, "field_dropped", path, "meta must be an object; using an empty title");
		return { title: "" };
	}
	const current = { ...raw };
	for (let attempt = 0; attempt < 8; attempt++) {
		const r = metaSchema.safeParse(current);
		if (r.success) return r.data;
		for (const i of r.error.issues) {
			if (i.code === "unrecognized_keys") {
				for (const k of i.keys) delete current[k];
				report(ctx, "unknown_key", path, `Unknown key(s) ignored: ${i.keys.join(", ")}`);
				continue;
			}
			const key = i.path[0];
			if (key === void 0) continue;
			if (key === "title") {
				current.title = "";
				report(ctx, "field_dropped", [...path, "title"], `meta.title is invalid (${i.message}); using an empty title`);
			} else {
				delete current[key];
				report(ctx, "field_dropped", [...path, key], `meta.${String(key)} dropped: ${i.message}`);
			}
		}
	}
	return { title: typeof current.title === "string" ? current.title : "" };
}
function checkMetaSemantics(ctx, meta) {
	const out = { ...meta };
	if (out.locale !== void 0) try {
		Intl.getCanonicalLocales(out.locale);
	} catch {
		report(ctx, "locale_invalid", ["meta", "locale"], `meta.locale "${out.locale}" is not a valid BCP 47 tag; ignored`);
		delete out.locale;
	}
	if (out.timezone !== void 0) try {
		new Intl.DateTimeFormat("en-US", { timeZone: out.timezone });
	} catch {
		report(ctx, "timezone_invalid", ["meta", "timezone"], `meta.timezone "${out.timezone}" is not a known IANA time zone; using UTC`);
		delete out.timezone;
	}
	return out;
}
const DATASET_SCHEMAS = {
	inline: inlineDatasetSchema,
	ref: refDatasetSchema,
	url: urlDatasetSchema
};
function parseDataset(ctx, key, raw, meta) {
	const path = ["datasets", key];
	if (!isPlainObject(raw) || typeof raw.type !== "string") {
		const message = `Dataset "${key}" must be an object with a "type"`;
		report(ctx, "dataset_invalid", path, message);
		return {
			status: "invalid",
			reason: "dataset_invalid",
			message
		};
	}
	const type = raw.type;
	if (!DATASET_TYPES.includes(type)) {
		const message = `Unknown dataset type "${type}" in "${key}"`;
		report(ctx, "unknown_dataset_type", [...path, "type"], message);
		return {
			status: "invalid",
			reason: "unknown_dataset_type",
			message
		};
	}
	const r = validateUnit(DATASET_SCHEMAS[type], raw, ctx.strict);
	if (!r.ok || !r.data) {
		const message = `Dataset "${key}" is invalid: ${describeIssues(r.issues)}`;
		const enumOnly = r.issues.length > 0 && r.issues.every((i) => isUnknownEnumValue(raw, i));
		const reason = strictUnknownKeys(r.issues) ? "unknown_key" : enumOnly ? "unknown_value" : "dataset_invalid";
		if (reason === "unknown_key") reportUnknownKeys(ctx, path, r.issues, `Dataset "${key}"`, void 0);
		else report(ctx, reason, path, message);
		return {
			status: "invalid",
			reason,
			message
		};
	}
	reportRepairs(ctx, path, r);
	const dataset = r.data;
	if (dataset.type === "inline" || dataset.type === "ref") {
		const seen = /* @__PURE__ */ new Set();
		for (const [i, col] of dataset.columns.entries()) {
			if (seen.has(col.key)) {
				const message = `Dataset "${key}" declares column "${col.key}" more than once`;
				report(ctx, "dataset_invalid", [
					...path,
					"columns",
					i,
					"key"
				], message, { category: "semantic" });
				return {
					status: "invalid",
					reason: "dataset_invalid",
					message
				};
			}
			seen.add(col.key);
		}
		for (const [i, col] of dataset.columns.entries()) if (col.format) {
			const f = checkFormat(ctx, col.format, [
				...path,
				"columns",
				i,
				"format"
			], {
				currency: meta.currency,
				columnType: col.type
			});
			if (f) col.format = f;
			else delete col.format;
		}
	}
	return {
		status: "ok",
		dataset
	};
}
function checkFormat(ctx, format, path, fctx, blockId) {
	let f = format;
	if (fctx.columnType === "date" && f.timeStyle !== void 0) {
		const { timeStyle: _ignored, ...rest } = f;
		f = rest;
		report(ctx, "format_combination", [...path, "timeStyle"], "timeStyle is not allowed on a date column; ignored", { blockId });
	}
	if (f.style === "unit" && f.unit !== void 0 && !isSupportedUnit(f.unit)) {
		report(ctx, "format_combination", [...path, "unit"], `unit "${f.unit}" is not supported by this Intl engine; the format is dropped`, {
			blockId,
			severity: "warning"
		});
		return;
	}
	const problems = checkFormatCombination(f, fctx);
	for (const problem of problems) report(ctx, "format_combination", path, `${problem}; the format is dropped and the default format is used`, { blockId });
	return problems.length > 0 ? void 0 : f;
}
function parseFilters(ctx, raw) {
	if (raw === void 0) return [];
	if (!Array.isArray(raw)) {
		report(ctx, "filter_invalid", ["filters"], "filters must be an array; ignored");
		return [];
	}
	const out = [];
	raw.forEach((f, i) => {
		const path = ["filters", i];
		const r = validateUnit(filterSchema, f, ctx.strict, "none");
		if (!r.ok || !r.data) {
			if (strictUnknownKeys(r.issues)) reportUnknownKeys(ctx, path, r.issues, `Filter ${i}`, void 0);
			else report(ctx, "filter_invalid", path, `Filter dropped: ${describeIssues(r.issues)}`);
			return;
		}
		reportRepairs(ctx, path, r);
		out.push(r.data);
	});
	return out;
}
const KNOWN_BLOCKS = new Set(BLOCK_TYPES);
const ENVELOPE_KEYS = new Set(Object.keys(envelopeSchema.shape));
const CONTAINERS = new Set(CONTAINER_TYPES);
function invalidNode(ctx, raw, path, reason, message, diagPath = path) {
	const node = {
		status: "invalid",
		path: pathToString(path),
		reason,
		message
	};
	let blockId;
	if (isPlainObject(raw)) {
		if (typeof raw.id === "string" && raw.id !== "") node.id = blockId = raw.id;
		if (typeof raw.type === "string") node.type = raw.type;
		if (typeof raw.title === "string") node.title = raw.title;
	}
	if (diagPath !== null) report(ctx, reason, diagPath, message, { blockId });
	return node;
}
/** Strict mode: one `unknown_key` error per object that holds unknown keys, at that object's path (as in tolerant mode). */
function reportUnknownKeys(ctx, base, issues, what, blockId) {
	for (const i of issues) {
		if (i.code !== "unrecognized_keys") continue;
		report(ctx, "unknown_key", [...base, ...i.path], `${what}: unknown key(s) ${i.keys.join(", ")}`, { blockId });
	}
}
/** Nesting deeper than this is treated as an invalid block, so that parsing never overflows the stack. */
const MAX_NESTING_DEPTH = 32;
function walk(ctx, raw, path, depth = 0) {
	const isRoot = path.length === 1;
	if (depth > 32) return invalidNode(ctx, raw, path, "block_invalid", `Blocks are nested more than 32 levels deep`);
	if (!isPlainObject(raw) || typeof raw.id !== "string" || raw.id === "" || typeof raw.type !== "string") return invalidNode(ctx, raw, path, "block_envelope_invalid", "A block must be an object with a non-empty string \"id\" and a string \"type\"");
	const type = raw.type;
	if (!KNOWN_BLOCKS.has(type)) return invalidNode(ctx, raw, path, "unknown_block_type", `Unknown block type "${type}"`);
	if (isRoot && !CONTAINERS.has(type)) return invalidNode(ctx, raw, path, "root_not_container", `The root must be a container (grid or switch), got "${type}"`);
	const r = validateUnit(nodeSchemas[type], raw, ctx.strict, type === "grid" || type === "switch" ? type : "default");
	if (!r.ok || !r.data) {
		const enumOnly = r.issues.length > 0 && r.issues.every((i) => isUnknownEnumValue(raw, i));
		const unknownOnly = strictUnknownKeys(r.issues);
		const code = unknownOnly ? "unknown_key" : enumOnly ? "unknown_value" : "block_invalid";
		const message = `Block "${raw.id}" (${type}) is invalid: ${describeIssues(r.issues)}`;
		if (!unknownOnly) return invalidNode(ctx, raw, path, code, message);
		reportUnknownKeys(ctx, path, r.issues, `Block "${raw.id}" (${type})`, raw.id);
		return invalidNode(ctx, raw, path, code, message, null);
	}
	reportRepairs(ctx, path, r, raw.id);
	const { children: rawChildren, ...data } = r.data;
	if (type === "custom") {
		const name = data.name;
		const def = ctx.registry.get(name);
		if (!def) return invalidNode(ctx, raw, path, "unknown_custom_block", `Custom block "${name}" is not registered`);
		const p = validateUnit(def.props, data.props, ctx.strict, "none");
		if (!p.ok) {
			const message = `Custom block "${name}" has invalid props: ${describeIssues(p.issues)}`;
			if (!strictUnknownKeys(p.issues)) return invalidNode(ctx, raw, path, "block_invalid", message, [...path, "props"]);
			reportUnknownKeys(ctx, [...path, "props"], p.issues, `Custom block "${name}" props`, raw.id);
			return invalidNode(ctx, raw, path, "unknown_key", message, null);
		}
		reportRepairs(ctx, [...path, "props"], p, raw.id);
		data.props = p.data;
	}
	const children = Array.isArray(rawChildren) ? rawChildren.map((child, i) => walk(ctx, child, [
		...path,
		"children",
		i
	], depth + 1)) : [];
	return {
		status: "ok",
		path: pathToString(path),
		block: data,
		children
	};
}
function collectNodes(node, out = []) {
	out.push(node);
	if (node.status === "ok") for (const c of node.children) collectNodes(c, out);
	return out;
}
function pathArray(nodePath) {
	const out = [];
	for (const m of nodePath.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) out.push(m[2] !== void 0 ? Number(m[2]) : m[1]);
	return out;
}
/** Semantic checks over the validated tree. Returns the (possibly replaced) node. */
function checkTree(ctx, root, datasets, meta) {
	const counts = /* @__PURE__ */ new Map();
	for (const n of collectNodes(root)) {
		const id = n.status === "ok" ? n.block.id : n.id;
		if (id !== void 0) counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	const toInvalid = (n, reason, message, diag, forward) => {
		report(ctx, reason, diag, message, forward === void 0 ? { blockId: n.block.id } : {
			blockId: n.block.id,
			forward
		});
		const out = {
			status: "invalid",
			path: n.path,
			id: n.block.id,
			type: n.block.type,
			reason,
			message
		};
		if (n.block.title !== void 0) out.title = n.block.title;
		return out;
	};
	const visit = (n) => {
		if (n.status === "invalid") return n;
		const b = n.block;
		const p = pathArray(n.path);
		const isContainer = b.type === "grid" || b.type === "switch";
		const fail = (reason, message, diag, forward) => {
			if (!isContainer) return toInvalid(n, reason, message, diag, forward);
			report(ctx, reason, diag, message, forward === void 0 ? { blockId: b.id } : {
				blockId: b.id,
				forward
			});
		};
		if ((counts.get(b.id) ?? 0) > 1) {
			if (n !== root) return toInvalid(n, "duplicate_id", `Block id "${b.id}" is used more than once`, [...p, "id"]);
			report(ctx, "duplicate_id", [...p, "id"], `Block id "${b.id}" is used more than once`, { blockId: b.id });
		}
		let entry;
		if (b.dataset !== void 0) {
			entry = Object.hasOwn(datasets, b.dataset) ? datasets[b.dataset] : void 0;
			const r = !entry ? fail("dataset_missing", `Dataset "${b.dataset}" is not defined`, [...p, "dataset"]) : entry.status === "invalid" ? fail("dataset_unusable", `Dataset "${b.dataset}" cannot be used: ${entry.message}`, [...p, "dataset"], FORWARD_CODES.has(entry.reason)) : void 0;
			if (r) return r;
			if (isContainer && entry?.status !== "ok") {
				delete b.dataset;
				entry = void 0;
			}
		}
		n.children = n.children.map(visit);
		const ds = entry?.status === "ok" ? entry.dataset : void 0;
		const columns = ds && (ds.type === "inline" || ds.type === "ref") ? ds.columns : void 0;
		const columnType = (key) => columns?.find((c) => c.key === key)?.type;
		switch (b.type) {
			case "chart":
				if (ds?.type === "ref") return toInvalid(n, "chart_ref_dataset", `Chart "${b.id}" needs an inline dataset; "${b.dataset}" is a ref dataset`, [...p, "dataset"]);
				if (columns) {
					const keys = new Set(columns.map((c) => c.key));
					const missing = [b.props.x, ...b.props.series.map((s) => s.field)].filter((f) => !keys.has(f));
					if (missing.length > 0) return toInvalid(n, "column_not_found", `Chart "${b.id}" refers to unknown column(s): ${missing.join(", ")}`, [...p, "props"]);
				}
				b.props.series.forEach((s, i) => {
					if (s.format) {
						const f = checkFormat(ctx, s.format, [
							...p,
							"props",
							"series",
							i,
							"format"
						], {
							currency: meta.currency,
							columnType: columnType(s.field)
						}, b.id);
						if (f) s.format = f;
						else delete s.format;
					}
				});
				break;
			case "table":
				if (columns && b.props) {
					const keys = columns.map((c) => c.key);
					const known = new Set(keys);
					let displayed = keys;
					if (b.props.columns !== void 0) {
						const seen = /* @__PURE__ */ new Set();
						const kept = [];
						const removed = [];
						for (const c of b.props.columns) if (!known.has(c) || seen.has(c)) removed.push(c);
						else {
							seen.add(c);
							kept.push(c);
						}
						if (removed.length > 0) report(ctx, "table_reference_removed", [
							...p,
							"props",
							"columns"
						], `Unknown or repeated column(s) removed: ${removed.join(", ")}`, { blockId: b.id });
						b.props.columns = kept;
						if (kept.length > 0) displayed = kept;
					}
					if (b.props.defaultSort !== void 0) {
						const s = sanitizeTableSort(displayed, b.props.defaultSort);
						if (s.removed.length > 0) report(ctx, "table_reference_removed", [
							...p,
							"props",
							"defaultSort"
						], `Sort field(s) removed (unknown, repeated or not displayed): ${s.removed.join(", ")}`, { blockId: b.id });
						b.props.defaultSort = s.sort;
					}
				}
				break;
			case "kpi_grid":
				b.props.items.forEach((item, i) => {
					const ip = [
						...p,
						"props",
						"items",
						i
					];
					if (item.format) {
						const f = checkFormat(ctx, item.format, [...ip, "format"], { currency: meta.currency }, b.id);
						if (f) item.format = f;
						else delete item.format;
					}
					item.comparisons?.forEach((c, j) => {
						if (!c.format) return;
						const f = checkFormat(ctx, c.format, [
							...ip,
							"comparisons",
							j,
							"format"
						], { currency: meta.currency }, b.id);
						if (f) c.format = f;
						else delete c.format;
					});
				});
				break;
			case "switch": {
				const dv = b.props.defaultValue;
				if (dv !== void 0) {
					if (!n.children.filter((c) => c.status === "ok").map((c) => c.block.id).includes(dv)) report(ctx, "switch_default_not_found", [
						...p,
						"props",
						"defaultValue"
					], `defaultValue "${dv}" is not a usable candidate id; the first usable candidate is used`, { blockId: b.id });
				}
				break;
			}
		}
		return n;
	};
	return visit(root);
}
/**
* Validates a document without throwing (ADR 0002 A).
* Only three problems fail the whole document; everything else is isolated to the smallest unit.
*/
function safeParseDocument(input, options = {}) {
	const ctx = {
		strict: options.strict ?? false,
		diagnostics: [],
		registry: new Map((options.blocks ?? []).map((b) => [b.name, b]))
	};
	if (!isPlainObject(input)) {
		report(ctx, "document_not_object", [], "The document must be a JSON object");
		return {
			success: false,
			diagnostics: ctx.diagnostics
		};
	}
	if (input.version !== "1") {
		report(ctx, "unsupported_version", ["version"], `Unsupported schema version ${JSON.stringify(input.version)}; expected "1"`);
		return {
			success: false,
			diagnostics: ctx.diagnostics
		};
	}
	if (!isPlainObject(input.root)) {
		report(ctx, "root_invalid", ["root"], "The document needs a root block object");
		return {
			success: false,
			diagnostics: ctx.diagnostics
		};
	}
	const unknownTop = Object.keys(input).filter((k) => !ENVELOPE_KEYS.has(k) && !isExtensionKey(k));
	if (unknownTop.length > 0) report(ctx, "unknown_key", [], `Unknown key(s) ignored: ${unknownTop.join(", ")}`);
	const envelope = { ...input };
	for (const k of unknownTop) delete envelope[k];
	const env = envelopeSchema.safeParse(envelope);
	if (!env.success) for (const i of env.error.issues) {
		if (i.code === "unrecognized_keys") continue;
		const key = i.path[0];
		if (typeof key === "string") {
			report(ctx, "field_dropped", [key], `${key} dropped: ${i.message}`);
			delete envelope[key];
		}
	}
	const meta = checkMetaSemantics(ctx, parseMeta(ctx, input.meta));
	const datasets = {};
	if (input.datasets !== void 0) {
		if (!isPlainObject(input.datasets)) report(ctx, "field_dropped", ["datasets"], "datasets must be an object; ignored");
		else for (const [key, raw] of Object.entries(input.datasets)) Object.defineProperty(datasets, key, {
			value: parseDataset(ctx, key, raw, meta),
			enumerable: true,
			writable: true,
			configurable: true
		});
	}
	const document = {
		version: "1",
		meta,
		datasets,
		filters: parseFilters(ctx, input.filters),
		root: checkTree(ctx, walk(ctx, input.root, ["root"]), datasets, meta)
	};
	if (typeof envelope.$schema === "string") document.$schema = envelope.$schema;
	if (typeof envelope.minRenderer === "string") document.minRenderer = envelope.minRenderer;
	let rendererSatisfied;
	if (options.rendererVersion !== void 0 && isSemver(options.rendererVersion)) {
		rendererSatisfied = true;
		if (document.minRenderer !== void 0 && compareSemver(options.rendererVersion, document.minRenderer) < 0) {
			rendererSatisfied = false;
			report(ctx, "renderer_too_old", ["minRenderer"], `This document needs Distill ${document.minRenderer} or later (running ${options.rendererVersion})`);
		}
	}
	return {
		success: true,
		document,
		diagnostics: ctx.diagnostics,
		rendererSatisfied
	};
}
/** Like `safeParseDocument`, but throws `DistillParseError` when the document cannot be read at all. */
function parseDocument(input, options = {}) {
	const r = safeParseDocument(input, options);
	if (!r.success) throw new DistillParseError(r.diagnostics);
	return r.document;
}
export { BLOCK_TYPES, CHART_TYPES, CONTAINER_TYPES, DistillParseError, MAX_NESTING_DEPTH, SCHEMA_URL, checkFormatCombination, compareSemver, defineSchemaBlock, documentSchema, insightJsonSchema, insightSchema, isCellValueValid, isSemver, parseDocument, safeParseDocument, sanitizeTableSort, toJSONSchema };
