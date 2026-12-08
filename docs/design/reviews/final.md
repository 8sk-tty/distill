❯ You are doing a FINAL, independent design review before implementation starts. Read-only: do not edit files; do not
  use plan-mode tools such as ExitPlanMode; reply with the review as your final message, in English. Target:
  .devflow/design.html (an HTML design doc; read its text, it is long). Do not read other files under .devflow. Context:
  'Distill' is a React library that deterministically renders a JSON document (pre-aggregated data + AI-written insight
  text from a batch job) as a dashboard, a multi-page A4 report, and (v0.3) 16:9 slides. Owner decisions that are
  fixed: personal npm scope @8sk-tty, ESM-only, Recharts, TanStack Table/Virtual, Zod 4, tsdown, precompiled CSS with
  ds: prefix + @layer, own UI components (no shadcn code), switch container in v0.1, slides in v0.3, no PPTX, mobile
  required, no deadline, may stay internal. Do not re-argue these unless you find a concrete defect. Answer one
  question: is this design ready to start v0.1 implementation? Report: (1) a verdict (ready / ready with fixes / not
  ready); (2) blocking issues only if they would force a breaking schema/API change after v0.1 or make a v0.1
  done-criterion impossible, each with evidence (section + quote) and a concrete fix; (3) non-blocking issues, at most
  10, ranked; (4) internal contradictions between sections or phase badges. Be concise; skip praise.

  Read 1 file, did not run 1 other call
  ⎿  $ wc -c .devflow/design.html && python3 -c "
     import re,html,sys…
  ⎿  1 action not run · permission denied
     │ Reason: PreToolUse:Bash hook error: devflow role-guard (reviewer): reviewers are read-only (python3 is not
     │ allowed, including as a wrapper)

⏺ Distill design review (.devflow/design.html): is it ready for v0.1?

  (1) Verdict

  Ready with fixes. One gap blocks v0.1: the documented API cannot pass the PDF done-criterion (#6). The other fixes are
  wording changes or schema decisions that belong in ADR 002 before the first schema PR.

  (2) Blocking issues

  B1. Automated PDF has no documented way to render the print tree, so done-criterion #6 cannot pass as specified.
  - What the doc says:
    - The responsibility section: 「利用者がPlaywrightなどで data-distill-ready を待ってから page.pdf() を呼ぶ」
    - Ch.7 pipeline: the print tree (target="print", resolver called with purpose:"print", native table, maxRows) is
      built only inside print()/useDistillPrint, and that path ends in window.print().
    - Ch.7: hiding the host page applies only while html[data-distill-printing] is set, which only print() sets.
    - Ch.13 props: there is no target prop.
  - Why it fails: Playwright cannot drive window.print(). So page.pdf() gets the screen report tree with the Ctrl+P
    fallback: virtual-scrolled ref tables, no purpose:"print" fetch, and the host page visible. #6 requires the opposite:
    repeated header rows, the "他 N 件" truncation line, "ホストアプリの画面が写らない", and ready only after the 2s
    resolver finishes.
  - Fix:
    - Add target?: "screen" | "print" to DistillRenderer in v0.1.
    - With target="print", the renderer builds the same tree as the print pipeline and sets data-distill-printing while
      mounted (or the example-next print route has no host chrome).
    - example-next gets a /print route that renders mode="report" target="print".
    - While editing, also specify how useDistillPrint binds to a renderer and what the ref={ref} handle type is. Both
      appear in Ch.13 and neither is defined.

  (3) Non-blocking issues, ranked

  1. Make zod a peerDependency. It is listed under dependencies, but defineBlock({ props: FunnelProps /* zod */ }) and
     toJSONSchema({ blocks }) take the user's own Zod schemas. Two Zod copies can lose .meta() registry data and break
     instanceof checks. Adding a peer dependency after v0.1 is a breaking install change, so declare zod@^4 as a peer of
     both packages now.
  2. minRenderer cannot be checked where Ch.0 puts it. Ch.0: 「満たさない場合は safeParseDocument が警告として返し」. But
     safeParseDocument lives in the schema package, which does not know the @8sk-tty/distill version. Either the
     Renderer does the check, or safeParseDocument(doc, { rendererVersion }) takes it as a parameter. Use a Changesets
     fixed group either way. Also decide whether an unmet minRenderer blocks rendering or shows a banner and renders
     best-effort.
  3. The Ctrl+P fallback cannot be done with CSS alone. Ch.7: 「@media print で…inline テーブルの仮想スクロールを解除して
     print.maxRows まで表示」. Rows that were never rendered cannot be added by CSS. Specify a beforeprint listener plus
     flushSync that renders up to maxRows, and define what ref tables show under Ctrl+P (rows loaded so far plus a
     note).
  4. Behaviour of a nested grid in v0.1 is undefined, including a grid inside a switch. The schema allows nesting
     (「入れ子はスキーマ上 v0.1 から許可」) but rendering is v0.2. A tab holding KPI + chart needs a grid child under the
     switch. Either render nested grids in v0.1 (cheap) or state the v0.1 fallback explicitly.
  5. KPI colour and comparison format sit at the wrong level. sentiment is per KPI item, but v0.2 shows several
     comparisons (前月比, 前年比) whose good/bad direction can differ. The comparison's own format ("−0.2pt" vs "%") is
     also undefined. Add optional sentiment and format on each comparison now; the item-level value stays as the default.
  6. Column type values and cell encoding are unspecified. Ch.5 mentions date/datetime but not the full type list. Fix in
     ADR 002: date = "YYYY-MM-DD", datetime = ISO 8601 with offset, numbers as JSON numbers, null for missing.
     Tightening these later is breaking.
  7. The print namespace collides.
     - v0.1, table only: print.maxRows (Ch.4, Ch.7).
     - v0.2, common to all blocks: print { breakBefore, keepTogether } (Ch.2).
     - Fix: define one optional print object in the v0.1 schema now and state which keys each block type uses.
  8. Layout precedence is undefined.
     - Which wins when dashboard and narrow overrides both apply?
     - Does order take effect in v0.1? (「v0.1 で描画に使うのは colSpan・dashboard・report」 is ambiguous.)
     - In the report flow layout, how are half-width blocks paired, and where does an odd one go?
  9. Readiness scope, re-arming and initial tier.
     - State that only mounted, visible blocks count toward ready (hidden switch candidates and visibility-hidden blocks
       do not).
     - Re-arm on state changes too, not only on document or mode changes.
     - Make the 10s timeout configurable: a 500-row print fetch can exceed it.
     - Define the tier passed to JS on SSR and first render; CSS layout uses @container, but JS needs a tier immediately.
  10. Narrow-width virtualization assumes the window is the scroller. Ch.5: 「スマホではページ全体のスクロールに合わせ」.
      This breaks in hosts where an inner element (e.g. main { overflow: auto }) scrolls. Add a scrollElement option.
      Separately, Recharts 3 may need react-is as a peer dependency; I recall this but have not verified it.

  (4) Internal contradictions

  - Ch.10 text vs CSS sample. The text says the shadcn variables are read only with theme="shadcn". The styles.css sample
    reads var(--background) and var(--primary) unconditionally. That breaks Tailwind v3 hosts whose shadcn variables are
    bare HSL numbers, which done-criterion #8 says must render unchanged. Also, no theme prop exists in Ch.13, and theme
    is a v0.2 document field in Ch.1.
  - Ch.4 vs Ch.9 and criterion #4. Ch.4 chart: 「report と印刷では…幅と高さを固定値で描く」. Ch.9: 「report
    の画面表示…狭いときは1列」 and #4 says nothing may overflow at 390px. Fixed-size charts would overflow. Fix: fixed
    size only when target="print"; on screen, report charts are responsive with animation off.
  - Responsibility section vs Ch.11. The responsibility section says the batch gives the LLM the JSON Schema that
    @8sk-tty/distill-schema outputs, read naturally as the whole-document schema. Ch.11 says only the insight schema is
    made strict-mode compatible, and the full document schema (recursive, unions, patternProperties) will not pass LLM
    strict modes. Reword to insightSchema.
  - Criterion #12 vs Ch.4. #12: 「reportSettled を呼ばないカスタムブロックがあっても10秒で完了」. Ch.4: a custom block
    counts as settled on first render by default. The test needs a block declared with async: true.
  - Ch.1 example. It references datasets sales_tokyo and sales_osaka, which are not defined. Under Ch.0's load-time
    validation those blocks would render as fallbacks.
  - Ch.13 BlockComponentProps vs Ch.2. block: { id, title?, props } omits description and the dataset key, which Ch.2
    lists as common fields. Decide now, since this type is "fixed in v0.1".
  - Ch.13 mode vs Ch.8. The mode prop comment says v0.1 accepts "dashboard" | "report", but Ch.8 says v0.1 accepts
    "slides", warns, and renders as report. BlockComponentProps.mode already includes "slides". Include "slides" in the
    prop type from v0.1.

  I found no mismatch between the roadmap cards and the per-feature phase badges. The 15/8 block counts and the 13
  done-criteria are consistent.

✻ Brewed for 3m 19s · done 09:03

─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
❯
─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   ~/workspace/oss-dev/distill   main Opus 5.5 ctx: 88%, 5h: 96% (13:00), 7d: 75% (12/10) 8sk ✨ 09:03
  ⏸ plan mode on (shift+tab to cycle)
