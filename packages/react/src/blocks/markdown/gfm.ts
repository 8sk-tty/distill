import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

interface ParserData {
  micromarkExtensions?: unknown[];
  fromMarkdownExtensions?: unknown[];
}

/**
 * The reading half of `remark-gfm` (tables, footnotes, strikethrough, task lists, bare links). Its other half writes a
 * tree back to markdown, which nothing here does, and would be sent to every reader.
 */
export function remarkGfmReading(this: { data: () => object }): void {
  const data = this.data() as ParserData;
  (data.micromarkExtensions ??= []).push(gfm());
  (data.fromMarkdownExtensions ??= []).push(gfmFromMarkdown());
}
