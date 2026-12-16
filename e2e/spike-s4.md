# Spike S4: can the zlib PDF reader (`e2e/fixtures/pdf.ts`) check the M3 print output?

Question (strategy.md S4): does `parsePdf` give per-page text, line y and paints on the M3 samples (Japanese, Arabic,
callout, image, grouped table, closed sections), so that `print-structure.spec.ts` can take its m3.md §5 checks from the
PDF? No pdfjs-dist, no new dependency.

## Method

- Host: `/e2e-print.html?fixture=m3-sample&sample=clean/<name>&path=button|direct|ctrlp`
  (`apps/playground/src/e2e-print/m3-sample.tsx`). It takes the same state parameters as `/e2e.html`, and renders the
  samples the manifest marks `pending` by name (`allSamples`).
- Samples: `m3-parts`, `m3-charts` (also with `hiddenSeries={"combo":["cost"]}`), `m3-tables`, `m3-collapse-report`,
  `m3-rtl-ar` (`dir=rtl`), `m3-insight-edit`; each on all 3 paths. 21 PDFs in Chromium (`page.pdf()` with
  `format: A4, preferCSSPageSize, printBackground`), each passed through `parsePdf` and dumped to JSON (a throwaway
  spec, removed from the commit: it wrote to a local scratch directory and was not part of the owned files).
- The button path needs `window.print` stubbed before the click (as `pages.spec.ts` does), or the print copy is gone
  before `page.pdf()` runs. A first probe run without the stub showed the button PDF without a cover; that was the
  probe, not the product (with the stub: cover and "Internal n / 6" on button and direct, none on Ctrl+P, as ADR 0002
  says).

## Result per check

| Check | PDF reader | Note |
| --- | --- | --- |
| Page count, A4 size | pass | MediaBox is 594.96 x 841.92 pt on `direct`, 595.92 x 842.88 pt on button and Ctrl+P: compare with a tolerance of 1.5 pt, not with 595.28 x 841.89 exactly. |
| Per-page text, Japanese | pass | `月次レポート (PAGE-JA)` is extracted as typed (the reader NFKC-normalises). |
| Per-page text, Arabic | pass with care | Text comes out in visual order with stray spaces. Assert on ASCII markers (`(PAGE-AR)`) and counts, never on Arabic strings. |
| Closed-section text | pass | `CLOSED-A-MARKER`, `CLOSED-B-MARKER`, `SOLO-MARKER` and the closed-A table rows are in the PDF on all 3 paths. |
| Callout, divider, caption, `Source:` / `Note:` text | pass | |
| Chart axis labels, legend text | pass | `Sales(hidden)` is in the legend of `m3-charts` with `hiddenSeries`, so the 「（非表示）」 check can read the PDF. |
| Line y (plain text) | pass | Heading, paragraph and table-row lines have the right y. |
| Line y (chart text, margin-box text) | **fail as is** | The reader ignores `q` / `Q` / `cm`. Chart text sits under its own `cm` translate, so its y is wrong (-2051 for a y-axis label on a page whose heading is at 21), and the margin-box text ("Internal n / N") is at -959, -1991, -3023, ... (about -1032 per page). The y of plain text on page i is also +92 x i px off the physical y. Chart lines of different charts that share a raw y are merged into one line. |
| Paints | pass | `parsePaints` gives the fill / stroke colour per painting operator (no geometry). It sees the white page fill, the grey table fills, the callout fills (224,241,255 / 255,239,205 / 220,247,225) and the series colours. "No dark fills" = no `kind: "fill"` with a low luminance. Text colours are not paints (they are set with `rg` before `Tj`, which is not a painting operator). |
| Images | not covered | The reader does not see image XObjects. The image is checked by the DOM under print emulation (`img` is inside the content box, has its alt text and caption), and its caption is checked in the PDF text. |

## Branch taken

- Text, page structure, paints: PDF (all §5 checks that need only text and the page of each line).
- Line y: the reader gets CTM tracking (`q`, `Q`, `cm`) and a new `rows` array (`top` = baseline in CSS px from the page
  top, `left`; runs on the same `top` to 0.5 px are one row). `lines` and its `y` stay as they are, so `print.spec.ts`
  and `pages.spec.ts` read what they read before (both re-run after the change: 40 passed, 11 skipped as before). Checked
  on `m3-collapse-report`: the content starts at `top` 45 (12 mm), headings at 66-112, the "Internal n / N" margin text
  at 1105 on every page, and chart axis labels sit under their chart's heading.
- Images and the toggled-state attributes: DOM under `emulateMedia({ media: "print" })`.

## Checks neither can cover (for the parent)

- A real image's pixels: neither the PDF text nor the DOM shows that the image is drawn; the DOM check only shows that
  it is laid out inside the content box with its alt text. (Needs pdfjs-dist or a rasteriser; not asked for.)
- Arabic shaping and bidi: the order of the glyphs is not checked, only the page, the counts and the ASCII markers.

## Added while writing the print-structure spec (X1)

- **Hidden legend label is not in the PDF text.** Text under `opacity < 1` is drawn inside a Form XObject
  (`/Subtype /Form`), which the reader does not read. With `hiddenSeries` the legend row reads `Sales(hidden)`: the
  label "Cost" is missing, only the "(hidden)" suffix (its own span, full opacity) is there. The spec counts "(hidden)"
  in the PDF and names the hidden series from the DOM (`[data-distill-legend-hidden]` in its legend entry). The table
  row above ("`Sales(hidden)` is in the legend") is true, but it does not name the hidden series.
- **"No dark fills".** Measured on `m3-charts`, `m3-parts`, `m3-collapse-report`, `m3-insight-edit`, `m3-tables`, all
  3 paths: no rectangle fill has a relative luminance under 0.23 (the red callout bar); series blues are about 0.4. A
  dark page or card background would be a rectangle fill near 0. The text colour (10,10,10, luminance 0.04) and icon
  glyphs are fills of curves, not rectangles. The threshold in `darkFills` is rectangle fills under 0.1.
- **Cover and margin text.** `button` and `direct` print the cover and "Internal n / N"; Ctrl+P prints neither. The
  version banner ("This document needs Distill 0.3.0 or later") is drawn on every path until the renderer is bumped.
- **A table title can end a page.** In `m3-tables`, on all 3 paths, the title "Row detail" is the last row of page 0
  (baseline 1038) and its table starts on page 1. `base.css` keeps a section heading with the content below it, a block
  title has no such rule. m3.md section 5 asks for the section heading only, so the spec does not check it.
