// Where focus and fullscreen are read from. In a shadow root the document names only the host, so the
// root the element is in has to be asked. A detached element, or none, is read from the document.
export function scopeOf(node: Node | null | undefined): DocumentOrShadowRoot {
  const root = node?.getRootNode?.();
  return root && "activeElement" in root ? (root as unknown as DocumentOrShadowRoot) : document;
}
