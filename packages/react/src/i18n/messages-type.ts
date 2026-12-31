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
  /** Below a list of an insight with more than `maxInsightItems` items. */
  omittedItems: string;
  /** The label of a claim that differs from the data. */
  claimWarning: string;
  /** 「{claim}: 本文 {value}、データ {actual}」 */
  claimDetail: string;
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

  // M3 (design v1/m3.md 3.2; the extra strings follow assumption A-10). Wording is a placeholder: T1-T7 refine it in place.
  // Source and footnote (3.8).
  /** Label before the source line of a block / document. */
  sourceLabel: string;
  /** Label before the footnote of a block. */
  footnoteLabel: string;
  // KPI (3.9).
  /** Label of the target value. */
  kpiTarget: string;
  /** Label of the achievement rate (value / target). */
  kpiAchievement: string;
  // Chart (3.10, 3.15).
  /** Name of the legend group (the buttons above / below the figure). */
  legendLabel: string;
  /** Accessible name of a legend button: 「{name} の表示を切り替え」. `{name}` */
  legendToggle: string;
  /** Suffix / note for a series that is switched off in the legend (also in print), brackets included: 「（非表示）」 / "(hidden)". */
  seriesHidden: string;
  /** Shown in place of the figure when every series is hidden. */
  allSeriesHidden: string;
  /** Accessible name of the value in the centre of a donut. */
  centerValueLabel: string;
  /** Name of the list of chart annotations. */
  annotationsLabel: string;
  /** Names of the chart types, for the automatic alt text (one per schema chartType). */
  chartTypeBar: string;
  chartTypeLine: string;
  chartTypeArea: string;
  chartTypePie: string;
  chartTypeDonut: string;
  chartTypeScatter: string;
  chartTypeHeatmap: string;
  chartTypeFunnel: string;
  chartTypeWaterfall: string;
  /** Automatic alt text with a block title: 「{type}: {title}。系列: {series}。{count} 行」. `{type}` `{title}` `{series}` `{count}` */
  chartAltWithTitle: string;
  /** The same without a title. `{type}` `{series}` `{count}` */
  chartAltNoTitle: string;
  /** Joins the series names inside the alt text. */
  chartAltSeriesSeparator: string;
  // Table row detail and sections (3.11, 3.12, 3.13).
  /** Button names of a row that can be expanded / collapsed. */
  expandRow: string;
  collapseRow: string;
  /** Name of the region that holds the detail of an expanded row. */
  rowDetailLabel: string;
  /** Name of the detail toggle inside a card of the cards view. */
  cardDetail: string;
  /** Screen-reader words for opening / closing a collapsible section. */
  sectionExpand: string;
  sectionCollapse: string;
  /** Label of the list of evidence (refs) of an insight. */
  refsLabel: string;
  // Image (3.6).
  imageLoadFailed: string;
  imageBlocked: string;
  // Paging and print of a block that is not fully loaded (3.19, 3.12).
  loadMore: string;
  /** Print note: the rows of a table, or the pages of the slides, were not ready; print with the print button. */
  printNotLoaded: string;
  /** Print note: the chart's rows, or the code that draws it, were never loaded; print with the print button. */
  chartPrintNotLoaded: string;
  /** Print note when rows are omitted and the total is unknown (a cursor-paged table). */
  rowsOmittedUnknown: string;
  // Editing (3.17).
  edit: string;
  save: string;
  cancel: string;
  saving: string;
  saveFailed: string;
  /** aria-live message after a successful save. */
  saved: string;
  editPreview: string;
  editSource: string;
  /** Accessible name of the menu next to the edit button (mark reviewed / restore). */
  editMenu: string;
  /** Labels of the edit fields: the insight summary, and the callout body. The two lists reuse highlightsLabel / concernsLabel. */
  summaryLabel: string;
  bodyLabel: string;
  /** Hint under a list field: one item per line. */
  editListHint: string;
  markReviewed: string;
  restoreOriginal: string;
  /** The review badge texts (not colour only). */
  reviewAi: string;
  reviewReviewed: string;
  reviewEdited: string;
  /** Characters left / over in an edit field that has a limit. `{count}` */
  charsRemaining: string;
  charsOver: string;
  /** A list field (insight highlights / concerns) has more items than allowed. `{max}` */
  itemsOver: string;
  /** Under an insight list whose items editing would split (line breaks) or drop (empty). */
  editListNote: string;
  /** Confirmation when cancelling an edit that has changes, and its two buttons. */
  discardChanges: string;
  discardConfirm: string;
  continueEditing: string;
  // Callout tones (3.5): screen-reader words for the tone icon.
  toneInfo: string;
  toneWarning: string;
  toneSuccess: string;
  // ----- M4: table of contents, slides, page preview, heatmap -----
  tocTitle: string;
  /** Title suffix of a continuation slide (not `continuedPage`, which marks a block over pages). */
  slideContinued: string;
  /** Accessible name of one slide; the second form is for a slide without a title. */
  slideLabel: string;
  slideLabelUntitled: string;
  slideRoleDescription: string;
  /** Live-region text after a move. */
  slideAnnouncement: string;
  slideNotes: string;
  slidePresent: string;
  slidePresentExit: string;
  slideOverview: string;
  slideOverviewClose: string;
  slidePrev: string;
  slideNext: string;
  /** Mark on a slide whose content is cut off. */
  slideOverflow: string;
  pagePreviewNotice: string;
  pagePreviewPage: string;
  /** Tooltip of a heatmap cell without a value. */
  heatmapNoValue: string;
  /** Announced after a cross filter writes (M5). `{label}` is the label of the filter. */
  crossFilterApplied: string;
  // ----- M8: empty, loading and failed blocks (m8.md §3.1) -----
  /** Shown instead of `empty` when the filters leave no rows. */
  emptyFiltered: string;
  /** Accessible names for a block with a title, instead of `loading` / `retry`. `{title}` */
  loadingBlock: string;
  retryBlock: string;
  // ----- M9: size limits (m9.md §3.1) -----
  /** Below a block whose dataset lost rows. `{count}` is how many are used. */
  rowsTruncated: string;
  /** Below a block whose dataset lost columns or over-long values. */
  valuesTruncated: string;
  /** At the end of a document that lost blocks. `{count}` */
  blocksTruncated: string;
  /** At the top of a document that lost filters, their defaults, some of their datasets or conditions of a block. `{count}` */
  filtersDropped: string;
  /** In place of a chart after `maxCharts`. */
  chartLimit: string;
  /** In place of a chart with more than `maxPointsPerChart` points. */
  chartTooManyPoints: string;
  // ----- 1.0: limits that add up over the document (m10-rc3.md §2) -----
  /** In place of a chart with more than `maxSeriesPerChart` series. */
  chartTooManySeries: string;
  /** In place of a table after `maxTableCells`. */
  tableLimit: string;
  /** In place of a block whose markdown tables come after `maxMarkdownTableCells`. */
  markdownTableLimit: string;
  /** In place of a `repeat` after `maxTotalReplicas`. */
  repeatLimit: string;
  /** When the slides end at `maxSlides`. `{count}` is how many are shown. */
  slidesTruncated: string;
}
