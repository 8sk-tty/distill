// The custom block of the `custom` example, as the parser takes it (strict parse in the test).
// CustomLiveExample.tsx registers the same name and schema with the Renderer.
// The props schema is one the schema package exports: this app has no dependency on zod.
import { defineSchemaBlock, insightSchema } from "@8sk-tty/distill-schema";

export const noteCard = defineSchemaBlock({ name: "note_card", props: insightSchema });

export const exampleBlocks = [noteCard];
