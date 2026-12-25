// A React island: an editable JSON document and the Renderer showing it.
import { DistillRenderer, type DistillRendererProps } from "@8sk-tty/distill";
import { useState, version } from "react";

type Parsed = { document: unknown } | { error: string };

function parse(text: string): Parsed {
  try {
    return { document: JSON.parse(text) as unknown };
  } catch (error) {
    return { error: String(error) };
  }
}

type Props = { initial: unknown } & Pick<DistillRendererProps, "mode" | "blocks">;

export function LiveExample({ initial, mode, blocks }: Props) {
  const [text, setText] = useState(() => JSON.stringify(initial, null, 2));
  // Text that is not JSON keeps the last document on screen.
  const [shown, setShown] = useState<unknown>(initial);
  const [error, setError] = useState<string | null>(null);

  const edit = (next: string) => {
    setText(next);
    const result = parse(next);
    if ("document" in result) setShown(result.document);
    setError("error" in result ? result.error : null);
  };

  return (
    // `not-content` keeps Starlight's Markdown styles (margins between siblings, tables) off the Renderer.
    <div className="live-example not-content" data-react-version={version}>
      <textarea
        aria-label="文書の JSON"
        rows={16}
        spellCheck={false}
        value={text}
        onChange={(event) => edit(event.target.value)}
      />
      {error !== null && <p role="alert">JSON として読めません: {error}</p>}
      <DistillRenderer document={shown} mode={mode} blocks={blocks} />
    </div>
  );
}
