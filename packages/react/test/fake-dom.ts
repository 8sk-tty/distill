// A DOM small enough for `react-dom/client` to mount, update and unmount host elements in `bun test` (the repo has no
// DOM library, and no new dependency is allowed). It does no layout: `box` is the size every element reports, and
// `styles` answers `getComputedStyle`. Only what the chart block and its contract tests touch is here.

export class FakeNode {
  parentNode: FakeElement | null = null;
  constructor(
    readonly ownerDocument: FakeDocument | null,
    readonly nodeType: number,
    readonly nodeName: string,
  ) {}
  get parentElement(): FakeElement | null {
    return this.parentNode?.nodeType === 1 ? this.parentNode : null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

export class FakeText extends FakeNode {
  constructor(
    doc: FakeDocument,
    public nodeValue: string,
    type = 3,
  ) {
    super(doc, type, "#text");
  }
  get textContent(): string {
    return this.nodeType === 3 ? this.nodeValue : "";
  }
  set textContent(v: string) {
    this.nodeValue = v;
  }
}

export class FakeElement extends FakeNode {
  childNodes: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, unknown> & { setProperty(k: string, v: string): void } = {
    setProperty(k: string, v: string) {
      this[k] = v;
    },
  };
  constructor(
    doc: FakeDocument | null,
    readonly tagName: string,
    readonly namespaceURI = "http://www.w3.org/1999/xhtml",
    nodeType = 1,
  ) {
    super(doc, nodeType, tagName);
  }
  appendChild(node: FakeNode): FakeNode {
    node.parentNode?.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    node.parentNode = this;
    const at = before === null ? -1 : this.childNodes.indexOf(before);
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes = this.childNodes.filter((c) => c !== node);
    node.parentNode = null;
    return node;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get textContent(): string {
    return this.childNodes.map((c) => (c as FakeText).textContent).join("");
  }
  set textContent(v: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v !== "") this.appendChild(new FakeText(this.ownerDocument!, v));
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  setAttributeNS(_ns: string | null, name: string, value: string): void {
    this.setAttribute(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  get box(): { width: number; height: number } {
    return this.ownerDocument!.box;
  }
  set box(size: { width: number; height: number }) {
    this.ownerDocument!.box = size;
  }
  get clientWidth(): number {
    return this.box.width;
  }
  get clientHeight(): number {
    return this.box.height;
  }
  getBoundingClientRect(): { width: number; height: number } {
    return { ...this.box };
  }
  closest(selector: string): FakeElement | null {
    const name = selector.replace(/^\./, "");
    if ((this.getAttribute("class") ?? "").split(" ").includes(name)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }
  /** Every element below (and including) this one that matches. */
  find(match: (el: FakeElement) => boolean): FakeElement[] {
    const own: FakeElement[] = match(this) ? [this] : [];
    const below = this.childNodes.flatMap((c): FakeElement[] =>
      c instanceof FakeElement ? c.find(match) : [],
    );
    return [...own, ...below];
  }
  /** A canvas that takes `#rrggbb` only, as a browser ignores a `fillStyle` it cannot parse. */
  getContext(): unknown {
    let fill = "#000000";
    return {
      get fillStyle() {
        return fill;
      },
      set fillStyle(value: string) {
        if (/^#[0-9a-f]{6}$/.test(value)) fill = value;
      },
      clearRect() {},
      fillRect() {},
      getImageData: () => ({
        data: [1, 3, 5].map((at) => Number.parseInt(fill.slice(at, at + 2), 16)),
      }),
    };
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
}

export class FakeDocument extends FakeElement {
  private size = { width: 600, height: 240 };
  override get box(): { width: number; height: number } {
    return this.size;
  }
  override set box(size: { width: number; height: number }) {
    this.size = size;
  }
  readonly documentElement: FakeElement;
  readonly body: FakeElement;
  readonly defaultView: unknown = globalThis;
  activeElement: FakeElement | null = null;
  constructor() {
    super(null, "#document", undefined, 9);
    this.documentElement = this.createElement("HTML");
    this.body = this.createElement("BODY");
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(this, tag.toUpperCase());
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(this, tag, ns);
  }
  createTextNode(text: string): FakeText {
    return new FakeText(this, text);
  }
  createComment(text: string): FakeText {
    return new FakeText(this, text, 8);
  }
}

export interface FakeDom {
  document: FakeDocument;
  /** The `ResizeObserver` and `MutationObserver` callbacks that are connected. */
  resize(width: number, height: number): void;
  /** Runs the `MutationObserver`s whose `attributeFilter` has the attribute. */
  mutate(attribute?: string): void;
  /** The computed `color-scheme` of every element. */
  computed: Record<string, string>;
  /** What a `color` computes to; null: invalid at computed-value time, so the parent's colour is inherited. */
  paint: (css: string, el: FakeElement) => string | null;
  restore(): void;
}

/** Installs the globals; `restore` puts the previous ones back. Install BEFORE importing `react-dom/client`. */
export function installFakeDom(): FakeDom {
  const document = new FakeDocument();
  const resizers = new Set<() => void>();
  const mutators = new Map<() => void, Set<string>>();
  const computed: Record<string, string> = { colorScheme: "light" };
  const mutationObserver = class {
    private readonly run: () => void;
    constructor(callback: (entries: never[]) => void) {
      this.run = () => callback([]);
    }
    observe(_target: unknown, options: { attributeFilter: string[] }): void {
      mutators.set(this.run, new Set(options.attributeFilter));
    }
    disconnect(): void {
      mutators.delete(this.run);
    }
  };
  const observer = (set: Set<() => void>) =>
    class {
      private readonly run: () => void;
      constructor(callback: (entries: never[]) => void) {
        this.run = () => callback([]);
      }
      observe(): void {
        set.add(this.run);
      }
      disconnect(): void {
        set.delete(this.run);
      }
    };
  const globals: Record<string, unknown> = {
    window: globalThis,
    document,
    HTMLIFrameElement: FakeText,
    Element: FakeElement,
    ResizeObserver: observer(resizers),
    MutationObserver: mutationObserver,
    getComputedStyle: (el: FakeElement) => ({ ...computed, color: computedColor(el) }),
    matchMedia: (query: string) => ({
      matches: query.includes("reduced-motion"),
      addEventListener() {},
      removeEventListener() {},
    }),
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const before = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const computedColor = (el: FakeElement | null): string => {
    if (el === null) return "#000000";
    const own = String(el.style.color ?? "");
    return (own === "" ? null : dom.paint(own, el)) ?? computedColor(el.parentElement);
  };
  const dom: FakeDom = {
    document,
    computed,
    paint: (css) => (css.startsWith("#") ? css : "#336699"),
    resize(width, height) {
      document.box = { width, height };
      for (const run of resizers) run();
    },
    mutate(attribute = "class") {
      for (const [run, filter] of mutators) if (filter.has(attribute)) run();
    },
    restore() {
      for (const [key, descriptor] of before) {
        if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[key];
        else Object.defineProperty(globalThis, key, descriptor);
      }
    },
  };
  return dom;
}
