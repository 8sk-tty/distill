/** The report cover and, with `report.pageNumbers`, the margin stylesheet (ADR 0002 D-1, D-4). */
import type { Meta, ReportOptions } from "@8sk-tty/distill-schema";
import { useContext, useId, type ReactNode } from "react";
import type { Messages } from "../../internal/contracts.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import type { Formatters } from "../../types.ts";
import { pageNames, pageStyle } from "./page-style.ts";

export interface ReportCoverProps {
  meta: Meta;
  report: ReportOptions | undefined;
  formatters: Formatters;
  messages: Messages;
}

export function ReportCover({ meta, report, formatters, messages }: ReportCoverProps): ReactNode {
  const dataPurpose = useContext(InternalsContext)?.dataPurpose;
  const id = useId();
  // Only the print button and `target="print"`. Ctrl+P on a screen view ("snapshot") prints the
  // host page too, so page counts there would be wrong. Outside a renderer there is no print route.
  if (dataPurpose !== "print") return null;
  const page = pageNames(id).body;
  return (
    <>
      {report?.pageNumbers && (
        <style
          data-distill-page-scope={page}
          dangerouslySetInnerHTML={{
            __html: pageStyle({ reactId: id, confidentiality: meta.confidentiality }),
          }}
        />
      )}
      {report?.cover && (
        <Cover page={page} meta={meta} formatters={formatters} messages={messages} />
      )}
    </>
  );
}

function Cover({
  page,
  meta,
  formatters,
  messages,
}: Omit<ReportCoverProps, "report"> & { page: string }) {
  const { period, author, generatedAt, confidentiality } = meta;
  const rows: [label: string, value: string | undefined][] = [
    [
      messages.coverPeriod,
      period && `${formatters.date(period.from)} – ${formatters.date(period.to)}`,
    ],
    [messages.coverAuthor, author],
    [messages.coverGeneratedAt, generatedAt && formatters.datetime(generatedAt)],
    [messages.coverConfidentiality, confidentiality],
  ];
  const shown = rows.filter(([, value]) => value);
  return (
    <div data-distill-cover={page} className="ds:break-after-page ds:pt-48">
      <h1 className="ds:[margin:revert] ds:text-3xl ds:font-semibold ds:break-words">
        {meta.title}
      </h1>
      {shown.length > 0 && (
        <dl className="ds:mt-12 ds:[margin-block-end:revert] ds:grid ds:grid-cols-[auto_1fr] ds:gap-x-8 ds:gap-y-3 ds:text-sm">
          {shown.map(([label, value]) => (
            <div key={label} className="ds:contents">
              <dt className="ds:text-muted-fg">{label}</dt>
              <dd className="ds:[margin:revert] ds:break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
