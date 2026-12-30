// The `allowedUrls` matcher on its own, for the browser's URL parser. Spec: e2e/tests/url-allowlist.spec.ts.
// URL: /url-allowlist.html. The matcher is internal to the package, so it is read from the source by path.
import { matchUrl } from "../../../../packages/react/src/data/url-allowlist.ts";

declare global {
  interface Window {
    __matchUrl: typeof matchUrl;
  }
}

window.__matchUrl = matchUrl;
