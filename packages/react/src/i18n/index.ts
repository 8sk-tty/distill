// i18n + formatters (T1.5). React-free. Rules: ADR 0002 "整形", design ch.10.
//   - effective locale: locale prop > meta.locale > "en-US"; effective time zone: meta.timezone > "UTC"
//   - Format is sanitized here too (allow-listed keys, ranges): a bad value never throws, it falls
//     back to the default format (numbers: plain decimal, dates: medium)
//   - a cell that does not match its column type is shown as a dash (ADR 0002)
//   - Intl instances are cached per createFormatters call (a table formats thousands of cells)
import { isCellValueValid, type Column } from "@8sk-tty/distill-schema";
import { DEFAULT_TIME_ZONE, validTimeZone } from "@8sk-tty/distill-schema/internal";
import type { CreateFormatters, Messages } from "../internal/contracts.ts";
import type { Format, Formatters } from "../types.ts";

export const messages: Record<"ja" | "en", Messages> = {
  ja: {
    loading: "読み込み中",
    empty: "データがありません",
    error: "表示できませんでした",
    retry: "再試行",
    claimWarning: "数値の確認",
    claimDetail: "{claim}: 本文 {value}、データ {actual}",
    omittedRows: "他 {count} 件",
    omittedItems: "他 {count} 件",
    printLoadedRowsOnly:
      "読み込み済みの行だけを印刷しています。全件は印刷ボタンから印刷してください",
    currentCandidate: "表示中：{label}",
    rendererTooOld: "この文書には Distill {version} 以上が必要です",
    invalidBlock: "このブロックは表示できません",
    unsupportedBlock: "このブロックはこの版の Distill では表示できません",
    missingResolver: "データの取得方法が登録されていません",
    insightExpand: "詳細を表示",
    insightCollapse: "詳細を閉じる",
    highlightsLabel: "ハイライト",
    concernsLabel: "懸念点",
    kpiIncrease: "増加",
    kpiDecrease: "減少",
    tableRegion: "表",
    sortBy: "{label}で並べ替え",
    filtersLabel: "絞り込み",
    filtersShow: "絞り込みを表示",
    filtersHide: "絞り込みを閉じる",
    filtersActiveCount: "{count} 件の条件を適用中",
    filterApply: "適用",
    filterClear: "解除",
    filterClearAll: "すべて解除",
    filterAll: "すべて",
    filterSelectPlaceholder: "選択してください",
    filterSelectedCount: "{count} 件選択中",
    filterNoOptions: "選択肢がありません",
    filterDateFrom: "開始日",
    filterDateTo: "終了日",
    filterDateOrder: "開始日は終了日以前にしてください",
    filterSearchPlaceholder: "キーワードで検索",
    conditionsLabel: "絞り込み条件",
    conditionItem: "{label}：{value}",
    conditionSeparator: "、",
    conditionValueSeparator: "／",
    conditionDateRange: "{from}〜{to}",
    conditionDateFrom: "{from}以降",
    conditionDateTo: "{to}まで",
    conditionSearch: "「{value}」を含む",
    pageBreak: "改ページ",
    continuedPage: "続き {current}/{total}",
    tableToolbar: "表の操作",
    csvExport: "CSV を書き出す",
    csvExporting: "書き出し中",
    csvTruncated: "上限の {count} 行までを書き出しました",
    csvFailed: "CSV を書き出せませんでした",
    csvExported: "CSV を書き出しました",
    csvExportNamed: "CSV を書き出す: {title}",
    tableView: "表示の切り替え",
    tableViewRows: "行で表示",
    tableViewCards: "カードで表示",
    sortSelect: "並べ替え",
    sortDefault: "指定なし",
    sortAscending: "{label}（昇順）",
    sortDescending: "{label}（降順）",
    totalRow: "合計",
    coverPeriod: "対象期間",
    coverAuthor: "作成者",
    coverGeneratedAt: "作成日時",
    coverConfidentiality: "取り扱い",
    sourceLabel: "出典",
    footnoteLabel: "注記",
    kpiTarget: "目標",
    kpiAchievement: "達成率",
    legendLabel: "凡例",
    legendToggle: "{name} の表示を切り替え",
    seriesHidden: "（非表示）",
    allSeriesHidden: "表示する系列がありません",
    centerValueLabel: "中央の値",
    annotationsLabel: "注釈",
    chartTypeBar: "棒グラフ",
    chartTypeLine: "折れ線グラフ",
    chartTypeArea: "面グラフ",
    chartTypePie: "円グラフ",
    chartTypeDonut: "ドーナツグラフ",
    chartTypeScatter: "散布図",
    chartTypeHeatmap: "ヒートマップ",
    chartTypeFunnel: "ファネル図",
    chartTypeWaterfall: "ウォーターフォール図",
    chartAltWithTitle: "{type}: {title}。系列: {series}。{count} 行",
    chartAltNoTitle: "{type}。系列: {series}。{count} 行",
    chartAltSeriesSeparator: "、",
    expandRow: "行を展開",
    collapseRow: "行を閉じる",
    rowDetailLabel: "行の詳細",
    cardDetail: "詳細",
    sectionExpand: "開く",
    sectionCollapse: "閉じる",
    refsLabel: "根拠",
    imageLoadFailed: "画像を読み込めませんでした",
    imageBlocked: "この画像は表示を許可されていません",
    loadMore: "さらに読み込む",
    printNotLoaded: "この表の行は読み込まれていません。全件は印刷ボタンから印刷してください",
    chartPrintNotLoaded: "このグラフのデータは読み込まれていません。印刷ボタンから印刷してください",
    rowsOmittedUnknown: "ほかにも省略された行があります",
    edit: "編集",
    save: "保存",
    cancel: "取り消し",
    saving: "保存中",
    saveFailed: "保存できませんでした",
    saved: "保存しました",
    editPreview: "プレビュー",
    editSource: "ソース",
    editMenu: "編集のメニュー",
    summaryLabel: "要約",
    bodyLabel: "本文",
    editListHint: "1 行に 1 項目",
    markReviewed: "確認済みにする",
    restoreOriginal: "AI の文章に戻す",
    reviewAi: "AI 生成",
    reviewReviewed: "確認済み",
    reviewEdited: "編集済み",
    charsRemaining: "残り {count} 文字",
    charsOver: "{count} 文字超えています",
    itemsOver: "{max} 件までです",
    editListNote: "この一覧を編集すると、改行を含む項目は分割され、空の項目は削除されます。",
    discardChanges: "変更を破棄しますか？",
    discardConfirm: "破棄する",
    continueEditing: "編集を続ける",
    toneInfo: "情報",
    toneWarning: "注意",
    toneSuccess: "成功",
    tocTitle: "目次",
    slideContinued: "続き {n}/{total}",
    slideLabel: "スライド {n} / {total}: {title}",
    slideLabelUntitled: "スライド {n} / {total}",
    slideRoleDescription: "スライド",
    slideAnnouncement: "スライド {n} / {total}: {title}",
    slideNotes: "ノート",
    slidePresent: "発表",
    slidePresentExit: "発表を終了",
    slideOverview: "一覧",
    slideOverviewClose: "一覧を閉じる",
    slidePrev: "前へ",
    slideNext: "次へ",
    slideOverflow: "このスライドに入りきらない内容があります",
    pagePreviewNotice: "印刷したときのページの区切りの目安です。ブラウザや用紙の設定で前後します。",
    pagePreviewPage: "p. {n}（目安）",
    heatmapNoValue: "値なし",
    crossFilterApplied: "{label}: {value} で絞り込みました",
    emptyFiltered: "条件に合うデータがありません",
    loadingBlock: "{title}を読み込み中",
    retryBlock: "{title}を再試行",
    rowsTruncated: "データが多いため、先頭の {count} 件だけを表示しています",
    valuesTruncated: "データが大きいため、一部の列や値を表示していません",
    blocksTruncated: "ブロックが多いため、{count} 個を表示していません",
    filtersDropped:
      "{count} 個のフィルタが、すべてまたは一部のデータに効きません。絞り込む前のデータが表示されている場合があります",
    chartLimit: "グラフの数が上限を超えたため、表示していません",
    chartTooManyPoints:
      "データの点が多すぎるため、グラフを表示していません。フィルタで絞り込むと表示できる場合があります",
    chartTooManySeries: "系列が多すぎるため、グラフを表示していません",
    tableLimit: "表の量が上限を超えたため、表示していません",
    markdownTableLimit: "文章の中の表の量が上限を超えたため、表示していません",
    repeatLimit: "繰り返しの数が上限を超えたため、表示していません",
    slidesTruncated: "スライドが多いため、先頭の {count} 枚だけを表示しています",
  },
  en: {
    loading: "Loading",
    empty: "No data",
    error: "Could not be displayed",
    retry: "Retry",
    claimWarning: "Check the figures",
    claimDetail: "{claim}: text says {value}, data has {actual}",
    omittedRows: "{count} more rows",
    omittedItems: "More items: {count}",
    printLoadedRowsOnly: "Only loaded rows are printed. Use the print button to print all rows",
    currentCandidate: "Showing: {label}",
    rendererTooOld: "This document needs Distill {version} or later",
    invalidBlock: "This block cannot be displayed",
    unsupportedBlock: "This block is not supported by this version of Distill",
    missingResolver: "No resolver is registered for this data",
    insightExpand: "Show details",
    insightCollapse: "Hide details",
    highlightsLabel: "Highlights",
    concernsLabel: "Concerns",
    kpiIncrease: "Increase",
    kpiDecrease: "Decrease",
    tableRegion: "Table",
    sortBy: "Sort by {label}",
    filtersLabel: "Filters",
    filtersShow: "Show filters",
    filtersHide: "Hide filters",
    filtersActiveCount: "{count} active",
    filterApply: "Apply",
    filterClear: "Clear",
    filterClearAll: "Clear all",
    filterAll: "All",
    filterSelectPlaceholder: "Select…",
    filterSelectedCount: "{count} selected",
    filterNoOptions: "No options",
    filterDateFrom: "From",
    filterDateTo: "To",
    filterDateOrder: "The start date must not be after the end date",
    filterSearchPlaceholder: "Search…",
    conditionsLabel: "Filters applied",
    conditionItem: "{label}: {value}",
    conditionSeparator: ", ",
    conditionValueSeparator: " / ",
    conditionDateRange: "{from} to {to}",
    conditionDateFrom: "From {from}",
    conditionDateTo: "Until {to}",
    conditionSearch: "contains “{value}”",
    pageBreak: "Page break",
    continuedPage: "Continued {current}/{total}",
    tableToolbar: "Table tools",
    csvExport: "Export CSV",
    csvExporting: "Exporting",
    csvTruncated: "Only the first {count} rows were exported",
    csvFailed: "Could not export the CSV",
    csvExported: "CSV exported",
    csvExportNamed: "Export CSV: {title}",
    tableView: "View",
    tableViewRows: "Rows",
    tableViewCards: "Cards",
    sortSelect: "Sort",
    sortDefault: "Default order",
    sortAscending: "{label} (ascending)",
    sortDescending: "{label} (descending)",
    totalRow: "Total",
    coverPeriod: "Period",
    coverAuthor: "Author",
    coverGeneratedAt: "Generated",
    coverConfidentiality: "Classification",
    sourceLabel: "Source",
    footnoteLabel: "Note",
    kpiTarget: "Target",
    kpiAchievement: "Achievement",
    legendLabel: "Legend",
    legendToggle: "Toggle {name}",
    seriesHidden: "(hidden)",
    allSeriesHidden: "No series to show",
    centerValueLabel: "Centre value",
    annotationsLabel: "Annotations",
    chartTypeBar: "Bar chart",
    chartTypeLine: "Line chart",
    chartTypeArea: "Area chart",
    chartTypePie: "Pie chart",
    chartTypeDonut: "Donut chart",
    chartTypeScatter: "Scatter plot",
    chartTypeHeatmap: "Heatmap",
    chartTypeFunnel: "Funnel chart",
    chartTypeWaterfall: "Waterfall chart",
    chartAltWithTitle: "{type}: {title}. Series: {series}. Rows: {count}",
    chartAltNoTitle: "{type}. Series: {series}. Rows: {count}",
    chartAltSeriesSeparator: ", ",
    expandRow: "Expand row",
    collapseRow: "Collapse row",
    rowDetailLabel: "Row detail",
    cardDetail: "Details",
    sectionExpand: "Expand",
    sectionCollapse: "Collapse",
    refsLabel: "Evidence",
    imageLoadFailed: "The image could not be loaded",
    imageBlocked: "This image is not allowed to be shown",
    loadMore: "Load more",
    printNotLoaded:
      "The rows of this table were not loaded. Use the print button to print all of them",
    chartPrintNotLoaded:
      "The data of this chart was not loaded. Use the print button to print the chart",
    rowsOmittedUnknown: "Other rows are omitted",
    edit: "Edit",
    save: "Save",
    cancel: "Cancel",
    saving: "Saving",
    saveFailed: "Could not save",
    saved: "Saved",
    editPreview: "Preview",
    editSource: "Source",
    editMenu: "Edit menu",
    summaryLabel: "Summary",
    bodyLabel: "Body",
    editListHint: "One item per line",
    markReviewed: "Mark as reviewed",
    restoreOriginal: "Restore the AI text",
    reviewAi: "AI generated",
    reviewReviewed: "Reviewed",
    reviewEdited: "Edited",
    charsRemaining: "Characters left: {count}",
    charsOver: "Characters over: {count}",
    itemsOver: "Up to {max} items",
    editListNote: "Editing this list splits items that have line breaks and drops empty items.",
    discardChanges: "Discard your changes?",
    discardConfirm: "Discard",
    continueEditing: "Keep editing",
    toneInfo: "Information",
    toneWarning: "Warning",
    toneSuccess: "Success",
    tocTitle: "Contents",
    slideContinued: "cont. {n}/{total}",
    slideLabel: "Slide {n} of {total}: {title}",
    slideLabelUntitled: "Slide {n} of {total}",
    slideRoleDescription: "slide",
    slideAnnouncement: "Slide {n} of {total}: {title}",
    slideNotes: "Notes",
    slidePresent: "Present",
    slidePresentExit: "End presentation",
    slideOverview: "Overview",
    slideOverviewClose: "Close overview",
    slidePrev: "Previous",
    slideNext: "Next",
    slideOverflow: "Some content does not fit on this slide",
    pagePreviewNotice:
      "Page breaks shown here are an estimate. They vary with the browser and paper settings.",
    pagePreviewPage: "p. {n} (estimate)",
    heatmapNoValue: "No value",
    crossFilterApplied: "Filtered by {label}: {value}",
    emptyFiltered: "No data matches the current filters",
    loadingBlock: "Loading {title}",
    retryBlock: "Retry {title}",
    rowsTruncated: "Too much data. Rows shown, from the top: {count}",
    valuesTruncated: "Too much data. Some columns or values are not shown",
    blocksTruncated: "Too many blocks. Blocks not shown: {count}",
    filtersDropped:
      "Filters not applied to some or all data: {count}. The data shown may be unfiltered",
    chartLimit: "Not shown: the document has too many charts",
    chartTooManyPoints:
      "Not shown: this chart has too many data points. Filtering the data may bring it back",
    chartTooManySeries: "Not shown: this chart has too many series",
    tableLimit: "Not shown: the tables of the document are too large",
    markdownTableLimit: "Not shown: the tables in the texts of the document are too large",
    repeatLimit: "Not shown: the document has too many repeated blocks",
    slidesTruncated: "Too many slides. Slides shown, from the first: {count}",
  },
};

const JA = /^ja(?:[-_]|$)/i;

/** `ja` / `ja-*` → Japanese; anything else (including a missing or non-string locale) → English. */
export function getMessages(locale: string): Messages {
  return typeof locale === "string" && JA.test(locale) ? messages.ja : messages.en;
}

/** Kept from the stage-0 stub (no caller yet). Callers may also substitute placeholders inline. */
export function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

const DASH = "—";
const DEFAULT_LOCALE = "en-US";

type DateStyle = "full" | "long" | "medium" | "short";
const DATE_STYLES: readonly string[] = ["full", "long", "medium", "short"];
const NUMBER_STYLES: readonly string[] = ["decimal", "percent", "currency", "unit"];
const NOTATIONS: readonly string[] = ["standard", "compact"];
const SIGN_DISPLAYS: readonly string[] = ["auto", "always", "exceptZero", "never"];
const KNOWN_TYPES: readonly string[] = ["string", "number", "boolean", "date", "datetime"];
const CURRENCY = /^[A-Z]{3}$/;

/** A well-formed locale that this runtime's Intl really supports (else the next candidate is used). */
function canonicalLocale(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  try {
    const canonical = Intl.getCanonicalLocales(value)[0];
    if (canonical === undefined) return undefined;
    const supported =
      Intl.NumberFormat.supportedLocalesOf(canonical).length > 0 &&
      Intl.DateTimeFormat.supportedLocalesOf(canonical).length > 0;
    return supported ? canonical : undefined;
  } catch {
    return undefined;
  }
}

function digits(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 20
    ? value
    : undefined;
}

function pick<T extends string>(allowed: readonly string[], value: unknown): T | undefined {
  return typeof value === "string" && allowed.includes(value) ? (value as T) : undefined;
}

/** Allow-listed number options; every invalid value is dropped (never thrown). */
function numberOptions(
  format: unknown,
  metaCurrency: string | undefined,
): Intl.NumberFormatOptions {
  const f = (typeof format === "object" && format !== null ? format : {}) as Record<
    string,
    unknown
  >;
  const out: Intl.NumberFormatOptions = {};
  let style = pick<NonNullable<Intl.NumberFormatOptions["style"]>>(NUMBER_STYLES, f.style);
  if (style === "currency") {
    const own =
      typeof f.currency === "string" && CURRENCY.test(f.currency) ? f.currency : undefined;
    const currency =
      own ?? (metaCurrency !== undefined && CURRENCY.test(metaCurrency) ? metaCurrency : undefined);
    if (currency) out.currency = currency;
    else style = undefined; // no currency anywhere: plain decimal
  } else if (style === "unit") {
    if (typeof f.unit === "string" && f.unit !== "") out.unit = f.unit;
    else style = undefined;
  }
  if (style) out.style = style;
  const notation = pick<NonNullable<Intl.NumberFormatOptions["notation"]>>(NOTATIONS, f.notation);
  if (notation) out.notation = notation;
  const signDisplay = pick<NonNullable<Intl.NumberFormatOptions["signDisplay"]>>(
    SIGN_DISPLAYS,
    f.signDisplay,
  );
  if (signDisplay) out.signDisplay = signDisplay;
  const min = digits(f.minimumFractionDigits);
  if (min !== undefined) out.minimumFractionDigits = min;
  const max = digits(f.maximumFractionDigits);
  if (max !== undefined) out.maximumFractionDigits = max;
  if (typeof f.useGrouping === "boolean") out.useGrouping = f.useGrouping;
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i;

/** UTC time value of a calendar day, or undefined when it does not exist (2026-02-30). */
function utcDay(y: number, m: number, d: number, h = 0, mi = 0, s = 0, ms = 0): number | undefined {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // setUTCFullYear: years below 100 are not shifted into 19xx
  t.setUTCHours(h, mi, s, ms);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d)
    return undefined;
  return t.getTime();
}

function parseDate(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = DATE_RE.exec(value);
  return m ? utcDay(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
}

/** Instant of an ISO 8601 string WITH offset; a bare local date-time is rejected. */
function parseInstant(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = DATETIME_RE.exec(value);
  if (!m) return undefined;
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = m[6] === undefined ? 0 : Number(m[6]);
  if (h > 23 || mi > 59 || s > 59) return undefined;
  const ms = m[7] === undefined ? 0 : Number(m[7].slice(0, 3).padEnd(3, "0"));
  const local = utcDay(Number(m[1]), Number(m[2]), Number(m[3]), h, mi, s, ms);
  if (local === undefined) return undefined;
  const zone = m[8]!;
  let offsetMinutes = 0;
  if (zone.toUpperCase() !== "Z") {
    const digitsOnly = zone.slice(1).replace(":", "");
    const oh = Number(digitsOnly.slice(0, 2));
    const om = Number(digitsOnly.slice(2));
    if (oh > 23 || om > 59) return undefined;
    offsetMinutes = (zone[0] === "-" ? -1 : 1) * (oh * 60 + om);
  }
  return local - offsetMinutes * 60_000;
}

const FULL_WIDTH_YEN = /\uffe5/g;

export const createFormatters: CreateFormatters = ({ locale, meta }) => {
  const loc = canonicalLocale(locale) ?? canonicalLocale(meta.locale) ?? DEFAULT_LOCALE;
  const timeZone = validTimeZone(meta.timezone) ?? DEFAULT_TIME_ZONE;
  const metaCurrency = meta.currency;

  const numberCache = new Map<string, Intl.NumberFormat>();
  const getNumberFormat = (options: Intl.NumberFormatOptions): Intl.NumberFormat => {
    const key = JSON.stringify(options);
    let nf = numberCache.get(key);
    if (!nf) {
      try {
        nf = new Intl.NumberFormat(loc, options);
      } catch {
        // An option combination Intl rejects (min > max digits, an unsupported unit): plain number.
        nf = key === "{}" ? new Intl.NumberFormat(DEFAULT_LOCALE) : getNumberFormat({});
      }
      numberCache.set(key, nf);
    }
    return nf;
  };

  const dateCache = new Map<string, Intl.DateTimeFormat>();
  const getDateFormat = (
    zone: string,
    dateStyle: DateStyle,
    timeStyle: DateStyle | undefined,
  ): Intl.DateTimeFormat => {
    const key = `${zone}|${dateStyle}|${timeStyle ?? ""}`;
    let df = dateCache.get(key);
    if (!df) {
      try {
        df = new Intl.DateTimeFormat(loc, {
          timeZone: zone,
          dateStyle,
          ...(timeStyle ? { timeStyle } : {}),
        });
      } catch {
        df = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
          timeZone: DEFAULT_TIME_ZONE,
          dateStyle: "medium",
        });
      }
      dateCache.set(key, df);
    }
    return df;
  };

  const number = (value: number | null, format?: Format): string => {
    if (value === null || typeof value !== "number" || !Number.isFinite(value)) return DASH;
    const options = numberOptions(format, metaCurrency);
    const out = getNumberFormat(options).format(value);
    // ICU data differs by runtime: Bun on macOS (and Safari, unverified) gives U+00A5 for the ja-JP yen, while
    // Node, Chromium and Bun on Linux give a full-width U+FFE5. Currency output always uses U+00A5 so the same
    // JSON renders the same text everywhere (and SSR matches hydration). Other styles are left as Intl gives them.
    return options.style === "currency" ? out.replace(FULL_WIDTH_YEN, "\u00a5") : out;
  };

  const date = (value: string, format?: Format): string => {
    const t = parseDate(value);
    if (t === undefined) return DASH;
    // A calendar day: formatted as UTC so the process or meta time zone can never shift it.
    // timeStyle does not apply to a date.
    const dateStyle = pick<DateStyle>(DATE_STYLES, format?.dateStyle) ?? "medium";
    return getDateFormat("UTC", dateStyle, undefined).format(t);
  };

  const datetime = (value: string, format?: Format): string => {
    const t = parseInstant(value);
    if (t === undefined) return DASH;
    const dateStyle = pick<DateStyle>(DATE_STYLES, format?.dateStyle) ?? "medium";
    const timeStyle = pick<DateStyle>(DATE_STYLES, format?.timeStyle) ?? "short";
    return getDateFormat(timeZone, dateStyle, timeStyle).format(t);
  };

  const cell = (value: unknown, column: Column): string => {
    if (value === null || value === undefined) return DASH;
    // The schema is the single source of validity (ADR 0002): what it calls invalid is missing.
    // `date()` / `datetime()` stay lenient on their own; this gate is what tables and blocks use.
    if (!isCellValueValid(column.type, value)) {
      if (KNOWN_TYPES.includes(column.type)) return DASH;
    }
    switch (column.type) {
      case "number":
        return typeof value === "number" ? number(value, column.format) : DASH;
      case "date":
        return date(value as string, column.format);
      case "datetime":
        return datetime(value as string, column.format);
      case "boolean":
        return typeof value === "boolean" ? String(value) : DASH;
      case "string":
        return typeof value === "string" ? value : DASH;
      default:
        // A column type from a later schema: show primitives as text.
        return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : DASH;
    }
  };

  const f: Formatters = { locale: loc, timeZone, number, date, datetime, cell };
  return f;
};
