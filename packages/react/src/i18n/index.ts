// STUB (stage 0). Owner from stage 1: T1.5. Keep the exported signatures.
import type { Column } from "@8sk-tty/distill-schema";
import type { CreateFormatters, Messages } from "../internal/contracts.ts";
import type { Format, Formatters } from "../types.ts";

export const messages: Record<"ja" | "en", Messages> = {
  ja: {
    loading: "読み込み中",
    empty: "データがありません",
    error: "表示できませんでした",
    retry: "再試行",
    omittedRows: "他 {count} 件",
    printLoadedRowsOnly: "読み込み済みの行だけを印刷しています。全件は印刷ボタンから印刷してください",
    currentCandidate: "表示中：{label}",
    rendererTooOld: "この文書には Distill {version} 以上が必要です",
    invalidBlock: "このブロックは表示できません",
    unsupportedBlock: "このブロックはこの版の Distill では表示できません",
    missingResolver: "データの取得方法が登録されていません",
  },
  en: {
    loading: "Loading",
    empty: "No data",
    error: "Could not be displayed",
    retry: "Retry",
    omittedRows: "{count} more rows",
    printLoadedRowsOnly: "Only loaded rows are printed. Use the print button to print all rows",
    currentCandidate: "Showing: {label}",
    rendererTooOld: "This document needs Distill {version} or later",
    invalidBlock: "This block cannot be displayed",
    unsupportedBlock: "This block is not supported by this version of Distill",
    missingResolver: "No resolver is registered for this data",
  },
};

export function getMessages(locale: string): Messages {
  return locale.toLowerCase().startsWith("ja") ? messages.ja : messages.en;
}

export function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

export const createFormatters: CreateFormatters = ({ locale, meta }) => {
  const loc = locale ?? meta.locale ?? "en-US";
  const timeZone = meta.timezone ?? "UTC";
  const number = (value: number | null, format?: Format) =>
    value === null ? "—" : new Intl.NumberFormat(loc, format as Intl.NumberFormatOptions).format(value);
  const date = (value: string) => value;
  const datetime = (value: string) => value;
  const cell = (value: unknown, column: Column) => {
    if (value === null || value === undefined) return "—";
    if (column.type === "number" && typeof value === "number") return number(value, column.format);
    return String(value);
  };
  const f: Formatters = { locale: loc, timeZone, number, date, datetime, cell };
  return f;
};
