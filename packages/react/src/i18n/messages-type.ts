// The Messages interface lives here so that i18n work (message keys) and renderer contract work
// (internal/contracts.ts) edit different files. contracts.ts re-exports it unchanged.

/** UI strings shipped in ja and en (design ch.10). Overridable from v0.2 (`messages` prop). */
export interface Messages {
  loading: string;
  empty: string;
  error: string;
  retry: string;
  /** 「他 {count} 件」 */
  omittedRows: string;
  /** Ctrl+P note for ref tables: only loaded rows are printed. */
  printLoadedRowsOnly: string;
  /** 「表示中：{label}」 */
  currentCandidate: string;
  /** Banner when minRenderer is not met: 「Distill {version} 以上が必要です」 */
  rendererTooOld: string;
  invalidBlock: string;
  unsupportedBlock: string;
  missingResolver: string;
  /** Insight toggle, screen-reader action word while collapsed / expanded (the summary stays the name). */
  insightExpand: string;
  insightCollapse: string;
  /** Names of the two insight lists. */
  highlightsLabel: string;
  concernsLabel: string;
  /** Screen-reader words for the ▲ / ▼ of a KPI comparison. */
  kpiIncrease: string;
  kpiDecrease: string;
  /** Name of a table scroll region that has no block title. */
  tableRegion: string;
  /** Name of a sort button: 「{label}で並べ替え」. */
  sortBy: string;

  // Filter bar (v0.2, ADR 0002 D-5).
  /** Name of the filter bar. */
  filtersLabel: string;
  /** The button that opens / closes the collapsed bar (narrow tier). */
  filtersShow: string;
  filtersHide: string;
  /** How many filters are set, shown while the bar is collapsed. `{count}` */
  filtersActiveCount: string;
  filterApply: string;
  /** Clears one filter / all filters. */
  filterClear: string;
  filterClearAll: string;
  /** The "no restriction" choice of a select. */
  filterAll: string;
  filterSelectPlaceholder: string;
  /** Summary of a multi-select. `{count}` */
  filterSelectedCount: string;
  filterNoOptions: string;
  /** Labels of the two ends of a date range. */
  filterDateFrom: string;
  filterDateTo: string;
  /** Shown when the start of a date range is after its end. */
  filterDateOrder: string;
  filterSearchPlaceholder: string;

  // Applied-filter summary, in place of the bar in report mode and print (D-5).
  conditionsLabel: string;
  /** One filter and its value. `{label}` `{value}` */
  conditionItem: string;
  /** Between two items of the one-line summary. */
  conditionSeparator: string;
  /** Between the values of a multi-select, inside one item. */
  conditionValueSeparator: string;
  /** `{from}` `{to}` */
  conditionDateRange: string;
  /** A range with a start only. `{from}` */
  conditionDateFrom: string;
  /** A range with an end only. `{to}` */
  conditionDateTo: string;
  /** A search filter. `{value}` */
  conditionSearch: string;

  // Layout (D-3, D-4).
  /** The mark of a page break on the report screen. */
  pageBreak: string;
  /** A block that continues over pages: 「続き 2/3」. `{current}` `{total}` */
  continuedPage: string;

  // Table (D-6).
  /** Name of the toolbar above a table. */
  tableToolbar: string;
  csvExport: string;
  csvExporting: string;
  /** The export stopped at the row limit. `{count}` */
  csvTruncated: string;
  /** The export failed; no file was made. */
  csvFailed: string;
  /** The export finished and the file was made. */
  csvExported: string;
  /** Accessible name of the export button of a titled table. `{title}` */
  csvExportNamed: string;
  /** Name of the rows / cards toggle and its two choices. */
  tableView: string;
  tableViewRows: string;
  tableViewCards: string;
  /** Name of the sort select of the card view, its unsorted choice and its other choices. */
  sortSelect: string;
  sortDefault: string;
  /** `{label}` */
  sortAscending: string;
  /** `{label}` */
  sortDescending: string;
  /** Label of the total row. */
  totalRow: string;

  // Report cover (D-1).
  coverPeriod: string;
  coverAuthor: string;
  coverGeneratedAt: string;
  coverConfidentiality: string;
}
