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
  3 paths, light and dark colour scheme: no rectangle fill has a relative luminance (sRGB linearised, WCAG weights)
  under 0.109 (the red callout bar); the series colours are 0.12 to 0.18. The dark theme's own fills are far below: the
  muted #262626 is 0.019, a dark tone background about 0.03, the card and page near 0. The text colour (10,10,10,
  luminance 0.003) and icon glyphs are fills of curves, not rectangles. The threshold in `darkFills` is rectangle fills
  under 0.05.
- **Cover and margin text.** `button` and `direct` print the cover and "Internal n / N"; Ctrl+P prints neither. The
  version banner ("This document needs Distill 0.3.0 or later") is drawn on every path until the renderer is bumped.
- **A table title can end a page (found here; fixed since, 2026-12-17).** In `m3-tables`, on all 3 paths, the title
  "Row detail" was the last row of page 0 (baseline 1038) and its table started on page 1. `base.css` kept a section
  heading with the content below it, a block title had no such rule, and m3.md section 5 asks for the section heading
  only, so the spec did not check it. Now a block's header (title, and description when there is one) is kept with its
  block (`data-ds-block-title`), `print-structure.spec.ts` checks "Row detail" like a heading on all 3 paths, and the
  sweep in `pages.spec.ts` covers a titled and described table. The 1038 below is the measurement of that time.
  Redesigned (2026-12-17, after three rounds of px reserves of 160 / 100 / 240px under a heading or a header, each
  with a new stranded heading or blank space found by the next review): no px reserve is left. The cause was the
  chain of boxes, not the missing room. Chromium breaks between a header and content it cannot split, and even loses
  the content after a split table, when the Card is a flex container or the Grid above it is a CSS grid. In print the
  Card is block-level (`data-ds-card`), a Grid whose cells are all full width is a flex column, and the keep rules are the
  native `break-after: avoid` on the headings and on `[data-ds-block-title]`; a table block whose body is one unit
  that cannot split (a header and one row) leaves its title behind, so its card gets `break-inside: avoid`. The table
  block marks itself (`data-distill-unsplittable` on its `<table>`, set by `PrintTable` when its body has one unit: one
  row, a row with its expanded detail, a group heading with its row); a GFM table in markdown is never marked, so a
  tall markdown that holds one splits as usual. A markdown block whose whole content is one GFM table with one body row
  is matched by its structure instead (its wrapper holds only the table's `<div>`), because the markdown block has
  nothing else that could split. `print-keep-with-next.spec.ts` checks every combination (block kind
  x title lines x description x context, 144 cells), and the sweeps in `pages.spec.ts` compare the page count with
  and without the rules. Before the redesign 35 of the first 96 cells failed (table and markdown with a table), see
  the report of that change. In Chromium the one-row table strands its title without the card rule (16 of its 24
  cells fail with it off) and the expanded-detail table does not (all 24 pass either way); the marker covers it
  anyway, as the same unit. Paired (two-column) grids are still grids; the matrix has no such cell. `:has()` is
  used for the card rule; Firefox and WebKit were not run.

## Added after the review of b5fbf19 (right edge, margin text)

- **Run widths.** Sample PDFs use Type3 fonts with an inline `/Widths`, `/FirstChar` and a `/FontMatrix` of 1/2048;
  Skia writes one `Td` per glyph run and only `Tj` (no `TJ`, 21 PDFs: 15180 `Td`, 17418 `Tj`). So a run's start is the
  `Tm` origin plus the sum of the `Td` steps (the flipped `Tm` makes a text-space `ty` step `y - ty`), and its end is that
  plus the glyph advances. A system font Chromium embeds as TrueType is a Type0 font with 2-byte glyph ids and a `/W`
  array in its CID font: read as well. A font whose widths cannot be read counts as zero wide. `PdfRow.right` is the
  right-most run's end; `left` and `top` stay at the `Tm` origin (a rotated y-axis label is then one row).
- **Measured on the 21 sample PDFs, body rows.** Right edge at most 748.4 (the "月次レポート" row of
  `m3-rtl-ar-state`), left edge at least 44.9, lowest baseline 1038 (`m3-tables`, "Row detail", as measured then: the
  title is kept with its table now and no longer ends page 0). The content box is 45.4..748.3, so `BOX` has 1.5px of
  slack (left 44, right 750).
- **Margin text.** The footer is the only text in the margin (baseline about 1105): the page counter bottom right and
  the document's confidentiality bottom left (`page-style.ts`; free text, "Internal" in `m3-collapse-report`, "Internal
  use only" in `report-cover`). The runs of one baseline merge and the spaces are lost: "Internal2 / 6", "Internal use
  only2 / 3", or "1 / 2" when the document has no classification. A row is a footer when it is BELOW the content box
  (baseline > `BOX.bottom`), its text ends in `\d+\s*\/\s*\d+`, and the path prints margin boxes (`hasMarginBox`: not
  Ctrl+P). Both conditions are needed: position alone hides body text that spills into the bottom margin from the box
  check, text alone hides body text that looks like a counter ("1 / 2" in a table) wherever it is. What is left unseen
  is body text that spills into the margin AND ends in "n / N".
- **What a PDF shows of an overflow.** Chromium clips the body at the content box (`re W* n` at the top of each page's
  stream) and writes a glyph whole when it starts inside the clip, so overflow shows only as a glyph straddling the
  edge (its right edge is past the box). A layout that overflows the page sideways is shrunk to fit instead (a nowrap
  word of 80 or 140 characters ends at about 749, everything on the page scaled down): the right-edge check does not
  see that. The spec's real-PDF case uses an `overflow: hidden` box with one large glyph that starts at 705px.
