⏺ Round 2 review: Distill design doc

  I re-read the whole updated .devflow/design.html. No files were edited. Of the 28 round-1 findings, 20 are
  resolved, 6 are partially resolved and 1 is not resolved (M3 is resolved after a re-check; see the note in that
  row). The changes also introduce 5 major and 9 minor new issues, listed in part (b).

  (a) Status of round-1 findings

  ┌──────────────────┬────────────┬────────────────────────────────────────────────────────────────────────────┐
  │        #         │   Status   │                                   Reason                                   │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ C1 compatibility │            │ §0 adds two-stage parsing, ignore-and-warn for unknown blocks and keys,    │
  │  policy          │ Resolved   │ minRenderer, versioned schema files and forward-compatibility fixtures.    │
  │                  │            │ Gaps are in N7 and N8.                                                     │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ C2 field types   │ Partially  │ comparisons[], highlights[{text}], the final layout type, the row shape,   │
  │ that must change │ resolved   │ the recursive schema and the page_break/divider split are all done. But    │
  │  later           │            │ the layout.slides type contradicts the shared override shape (N6).         │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │                  │            │ Readiness is now "every block settled + fonts + 2 frames". But nothing     │
  │ C3 PDF readiness │ Partially  │ says to turn off Recharts animation in report or print. The only mention   │
  │                  │ resolved   │ is "アニメーション削減の設定に従う" (§10), which follows the user's        │
  │                  │            │ setting rather than forcing it off.                                        │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M1 container     │ Resolved   │ The span table is in §9 and queries are limited to @media screen. That fix │
  │ queries in print │            │  creates N4 and N5.                                                        │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M2 screen state  │            │ state / onStateChange arrive in v0.1 and are handed to the print tree      │
  │ in the print     │ Resolved   │ (§7). The type is undefined (N12).                                         │
  │ tree             │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M3 Ctrl+P and    │ Resolved   │ @media print fallback added, plus "afterprint                              │
  │ iOS              │            │ が来ない環境では、画面に戻ったときに破棄". This fix creates N2.            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M4 print         │            │ Named page distill-a4, print-color-adjust: exact, forced light theme, and  │
  │ isolation and    │ Resolved   │ !important inside the layer.                                               │
  │ @page            │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M5 CSS layers    │ Partially  │ Layer order and width: 100% are done. shadcn v3 is "not supported", but in │
  │ and theme        │ resolved   │  practice it breaks the colours (N1). The @property --tw-* check was       │
  │                  │            │ dropped.                                                                   │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M6 data          │            │ Charts take inline data only, the cache key is defined, total is required, │
  │ resolution       │ Resolved   │  fixed row height, re-fetch on return, abort on sort, page-level scrolling │
  │                  │            │  on phones.                                                                │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M7 time zones    │ Resolved   │ meta.timezone moved to v0.1, date treated as a calendar date, datetime     │
  │                  │            │ shown in meta.timezone, determinism scope stated.                          │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M8 insightSchema │ Partially  │ The strict-mode form plus a test is specified. But the doc does not say    │
  │  strict mode     │ resolved   │ the document schema accepts the null values the LLM will emit (N9).        │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │                  │            │ "use client" only on the react package, server helpers only in schema, the │
  │ M9 RSC boundary  │ Resolved   │  wrapper pattern, and next build as a criterion. ESM-only output removes   │
  │                  │            │ the CJS problem.                                                           │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M10 x-* parity   │ Partially  │ patternProperties post-processing and the parity test are specified. Which │
  │                  │ resolved   │  Zod mode the parity test uses is unclear (N7).                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M11 custom block │ Resolved   │ BlockComponentProps, collision error, toJSONSchema({ blocks }). New risk   │
  │  contract        │            │ N3.                                                                        │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M12 print layout │ Resolved   │ Print tree uses block flow instead of grid, and Chromium is the supported  │
  │                  │            │ engine for automated PDF.                                                  │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ M13              │ Resolved   │ 11 criteria. Small gaps are in N14.                                        │
  │ done-criteria    │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 1 block    │ Resolved   │ 15 total and 8 in v0.1 now match the catalogue.                            │
  │ counts           │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 2 PDF      │ Resolved   │ Recipe moved to v0.1 inside example-next.                                  │
  │ recipe phase     │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 3 markdown │ Resolved   │ remark-gfm, no images, http/https/mailto only.                             │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 4 Intl     │ Resolved   │ Allowlist of keys and ranges.                                              │
  │ format           │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 5          │ Resolved   │ Written in §10.                                                            │
  │ precedence       │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 6 switch   │ Partially  │ segmented is now "name reserved only", but what v0.1 does when it receives │
  │                  │ resolved   │  it is undefined (N11).                                                    │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 7          │ Resolved   │ Warn and render as report.                                                 │
  │ mode="slides"    │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 8 print    │ Resolved   │ Renamed to printAs; maxRows moved to the table.                            │
  │ naming           │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 9          │ Resolved   │ Mock rows generated from column definitions.                               │
  │ Playground ref   │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 10 JSON    │ Resolved   │ Dependency of the Playground app only.                                     │
  │ parser           │            │                                                                            │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 11         │ Partially  │ The split is defined, but whether each failure hits one block or the whole │
  │ validation       │ resolved   │  document is not (N8). Whether inline datasets require columns is also not │
  │ layering         │            │  stated, and the x/series check depends on it.                             │
  ├──────────────────┼────────────┼────────────────────────────────────────────────────────────────────────────┤
  │ minor 12 size    │ Not        │ Only bundle size is recorded. There is still no budget for inline document │
  │ budget           │ resolved   │  size or row count.                                                        │
  └──────────────────┴────────────┴────────────────────────────────────────────────────────────────────────────┘

  (b) New issues

  MAJOR

  N1. "shadcn v3 unsupported" breaks colours instead of falling back, and contradicts done-criterion 8
  - Evidence: §10 says "v3 の HSL の数値だけを書く形式には対応しない". Done-criterion 8 says "Tailwind v3 +
    shadcn…で Distill の見た目が変わらない".
  - Why it breaks: a var() fallback only applies when the variable is undefined. In a v3 app --background: 0 0% 100%
    is defined, so --ds-bg becomes 0 0% 100%. background: var(--ds-bg) is then invalid at computed-value time and
    ends up transparent, never #fff.
  - Fix: make reading shadcn variables opt-in (for example <DistillRenderer theme="shadcn"> or
    .ds-root[data-ds-inherit]). With the default off, the chain is --distill-* → built-in default. Keep criterion 8.

  N2. The host-hiding print rule will hide host pages on Ctrl+P
  - Evidence: §7 "ホスト画面を隠す指定は layer 内で !important" alongside the Ctrl+P fallback row.
  - Why it breaks: styles.css is usually imported once in a Next root layout. If the hiding rule applies whenever
    printing, Ctrl+P on any page of the app prints a blank page, including pages with no Distill at all.
  - Fix: scope it to an active print session. useDistillPrint sets html[data-distill-printing], and the rule matches
    html[data-distill-printing] body > :not(.ds-print-root). Add an e2e test: Ctrl+P on a host page without Distill
    prints the host.

  N3. A custom block that never calls reportSettled blocks readiness forever
  - Evidence: §13 reportSettled(status) together with §7 "全ブロックが…落ち着き".
  - Why it breaks: one third-party component that forgets the call (or throws before calling it) makes headless PDF
    jobs hang.
  - Fix: custom blocks count as settled after first commit by default. Blocks that load asynchronously opt in with
    defineBlock({ async: true }). Add a per-block settle timeout (for example 10 s), which counts as an error in
    data-distill-errors.

  N4. Report on screen: "1 column" vs "2-up" contradiction
  - Evidence: the §9 row "report の画面表示：1列で縦に流す" contradicts the §9 span table row
    "report（印刷、画面表示の広い・中）…半分の幅（2つ横並び）".
  - Fix: change the row to "narrow → 1 column; medium/wide follow the span table".

  N5. @media screen scoping still applies container queries to the off-screen print tree
  - Evidence: §9 "印刷用ツリーではコンテナクエリを効かせない（@media screen に限定）" and §7 step 2
    "描画ツリーを画面外に作る".
  - Why it breaks: the print tree is built and measured while the media type is still screen. Its A4-width root
    (~718 px) hits the medium tier, so layout and readiness are computed with different rules from the printed
    result.
  - Fix: scope by target, not by media. Use .ds-root:not([data-ds-target="print"]) around the queries, or give the
    print root no container-type at all.

  MINOR

  - N6. §2 says every override is the same shape ("colSpan・hidden・order"), but layout.slides needs template (§8).
    → Define SlidesOverride = LayoutOverride & { template? }.
  - N7. The meaning of "Zod と Ajv の判定が全件で一致" is unclear. Lenient Zod accepts unknown keys; if the JSON
    Schema uses additionalProperties: false, Ajv rejects them. → State that the parity test runs Zod in strict mode,
    and that the published schema is strict (for editors) while the runtime is lenient.
  - N8. Failure granularity is undefined for checks done at load time (duplicate id, missing dataset, chart on a ref
    dataset). → Duplicates make both blocks fail; reference errors fail only that block. Never fail the whole
    document.
  - N9. insightSchema emits null for omitted values, but the document schema's insight props must also accept null
    wherever the strict schema emits it. Otherwise LLM output fails parseDocument. → Add a parity fixture.
  - N10. layout.{mode}.hidden duplicates visibility. → Remove hidden from the mode overrides (keep it only in
    narrow/medium), or define the precedence.
  - N11. Behaviour on receiving control: "segmented" in v0.1 is unspecified. → Treat it as tabs and warn.
  - N12. The state prop is v0.1 public API but its type is not written. → Fix it now, for example { switch:
    Record<blockId, string>; sort: Record<blockId, Sort[]>; filters?: … }.
  - N13. The Ctrl+P fallback "inline テーブルの仮想スクロールを解除" could print tens of thousands of rows. → Apply
    print.maxRows in this path too.
  - N14. Done-criteria gaps:
    - No time-zone test (for example Playwright timezoneId: "America/Los_Angeles" with a date column).
    - No Ctrl+P test.
    - No test that a sample is not mid-animation.
  - N15 (cosmetic). Hero section:
    - The slides badge uses class="v v2" but reads v0.3.
    - The sample JSON blocks and root have no id, although id is required (§2). The samples will get copied.
  - N16. The minRenderer format and its target package are unstated. → Make it semver of @8sk-tty/distill;
    safeParseDocument returns it as a warning.

✻ Cogitated for 1m 44s · done 08:14
