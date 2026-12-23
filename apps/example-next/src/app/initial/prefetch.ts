// Server side of `initialData`: ask your own resolvers for the queries the renderer will make first.
// Your authorization applies here as it does when the browser calls them.
import type { InitialData, Mode, Resolver } from "@8sk-tty/distill";
import { getInitialQueries } from "@8sk-tty/distill-schema";

export async function prefetch(
  document: unknown,
  mode: Mode,
  resolvers: Record<string, Resolver>,
): Promise<InitialData> {
  const answers = getInitialQueries(document, { mode }).map(async (query) => {
    const resolver = resolvers[query.sourceKey];
    if (!resolver) return [];
    const { datasetKey: _, ...asked } = query;
    const result = await resolver({ ...asked, signal: new AbortController().signal });
    return [{ query, result }];
  });
  return (await Promise.all(answers)).flat();
}
