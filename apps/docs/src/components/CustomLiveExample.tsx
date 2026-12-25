// The live example of the `custom` page: the same editor, with one block registered. It is its own
// island because a component cannot be handed to an island from an MDX page.
import { defineBlock } from "@8sk-tty/distill";
import { noteCard } from "./example-blocks.ts";
import { LiveExample } from "./LiveExample.tsx";

const noteCardBlock = defineBlock({
  ...noteCard,
  component: ({ block }) => (
    <div>
      <p>{block.props.summary}</p>
      <ul>
        {block.props.highlights?.map((item) => (
          <li key={item.text}>{item.text}</li>
        ))}
      </ul>
    </div>
  ),
});

export function CustomLiveExample({ initial }: { initial: unknown }) {
  return <LiveExample initial={initial} blocks={[noteCardBlock]} />;
}
