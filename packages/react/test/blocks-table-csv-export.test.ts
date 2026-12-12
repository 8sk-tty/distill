// What happens when the CSV file cannot be built or saved: the event, the guard, the object URL.
// Pure functions with their DOM dependencies passed in, so no DOM is needed.
import { describe, expect, mock, test } from "bun:test";
import {
  csvExportReporter,
  downloadCsv,
  exportInlineCsv,
  type DownloadEnv,
} from "../src/blocks/table/csv-export.ts";
import { exportRefCsv } from "../src/blocks/table/csv-ref.ts";
import type { CsvFile } from "../src/blocks/table/csv.ts";
import type { CollectRows } from "../src/internal/contracts.ts";
import type { DistillErrorEvent } from "../src/types.ts";

const file: CsvFile = { filename: "orders.csv", text: "a,b\r\n1,2\r\n" };

function env(overrides: { click?: () => void; append?: () => void; createLink?: () => void } = {}) {
  const calls: string[] = [];
  const deferred: Array<() => void> = [];
  const link = {
    href: "",
    download: "",
    click: () => {
      calls.push("click");
      overrides.click?.();
    },
    remove: () => calls.push("remove"),
  };
  const value: DownloadEnv = {
    createObjectURL: () => {
      calls.push("create");
      return "blob:1";
    },
    revokeObjectURL: (url) => calls.push(`revoke ${url}`),
    createLink: () => {
      calls.push("createLink");
      overrides.createLink?.();
      return link;
    },
    append: () => {
      calls.push("append");
      overrides.append?.();
    },
    defer: (fn) => deferred.push(fn),
  };
  return { value, calls, link, deferred };
}

describe("csv: downloadCsv", () => {
  test("clicks a link to the object URL and revokes it later, not at once", () => {
    const e = env();
    downloadCsv(file, e.value);
    expect(e.link.href).toBe("blob:1");
    expect(e.link.download).toBe("orders.csv");
    expect(e.calls).toEqual(["create", "createLink", "append", "click", "remove"]);
    e.deferred.forEach((fn) => fn());
    expect(e.calls.at(-1)).toBe("revoke blob:1");
  });

  test("a click that throws revokes the URL, takes the link out and rethrows", () => {
    const cause = new Error("blocked");
    const e = env({
      click: () => {
        throw cause;
      },
    });
    expect(() => downloadCsv(file, e.value)).toThrow(cause);
    expect(e.calls).toEqual(["create", "createLink", "append", "click", "remove", "revoke blob:1"]);
    expect(e.deferred).toHaveLength(0);
  });

  // The URL exists before the link does, so a link that cannot be made must not leak it.
  test("a link that cannot be created revokes the URL and rethrows the cause", () => {
    const cause = new Error("no document");
    const e = env({
      createLink: () => {
        throw cause;
      },
    });
    expect(() => downloadCsv(file, e.value)).toThrow(cause);
    expect(e.calls).toEqual(["create", "createLink", "revoke blob:1"]);
    expect(e.deferred).toHaveLength(0);
  });

  test("a link that cannot be created reaches onError as kind export", () => {
    const cause = new Error("no document");
    const emit = mock<(event: DistillErrorEvent) => void>(() => {});
    const e = env({
      createLink: () => {
        throw cause;
      },
    });
    const outcome = exportInlineCsv({
      build: () => file,
      save: (f) => downloadCsv(f, e.value),
      onError: csvExportReporter(emit, "orders"),
    });
    expect(outcome).toBe("failed");
    expect(emit.mock.calls).toEqual([[{ kind: "export", blockId: "orders", error: cause }]]);
  });

  test("an append that throws revokes the URL too", () => {
    const e = env({
      append: () => {
        throw new Error("no body");
      },
    });
    expect(() => downloadCsv(file, e.value)).toThrow("no body");
    expect(e.calls.at(-1)).toBe("revoke blob:1");
  });
});

describe("csv: exportInlineCsv (the table with inline data)", () => {
  const events = () => mock<(event: DistillErrorEvent) => void>(() => {});

  test("a save that throws reaches emit as kind export, and nothing escapes", () => {
    const cause = new Error("download blocked");
    const emit = events();
    expect(() =>
      exportInlineCsv({
        build: () => file,
        save: () => {
          throw cause;
        },
        onError: csvExportReporter(emit, "orders"),
      }),
    ).not.toThrow();
    expect(emit.mock.calls).toEqual([[{ kind: "export", blockId: "orders", error: cause }]]);
  });

  test("a build that throws is reported the same way", () => {
    const cause = new Error("toCsv broke");
    const emit = events();
    const save = mock<(f: CsvFile) => void>(() => {});
    exportInlineCsv({
      build: () => {
        throw cause;
      },
      save,
      onError: csvExportReporter(emit, "orders"),
    });
    expect(save).not.toHaveBeenCalled();
    expect(emit.mock.calls).toEqual([[{ kind: "export", blockId: "orders", error: cause }]]);
  });

  test("a save that throws and an emit that throws: nothing escapes", () => {
    const emit = mock<(event: DistillErrorEvent) => void>(() => {
      throw new Error("the host's onError broke");
    });
    expect(() =>
      exportInlineCsv({
        build: () => file,
        save: () => {
          throw new Error("download blocked");
        },
        onError: csvExportReporter(emit, "orders"),
      }),
    ).not.toThrow();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  test("a save that works emits nothing", () => {
    const emit = events();
    const save = mock<(f: CsvFile) => void>(() => {});
    const outcome = exportInlineCsv({
      build: () => file,
      save,
      onError: csvExportReporter(emit, "orders"),
    });
    expect(outcome).toBe("done");
    expect(save.mock.calls).toEqual([[file]]);
    expect(emit).not.toHaveBeenCalled();
  });

  // The toolbar shows the failed note from this outcome, so it must not depend on the host's onError.
  test("a failure comes back as the outcome, whatever the host's onError does", () => {
    const fail = (): never => {
      throw new Error("download blocked");
    };
    const throwingEmit = () => {
      throw new Error("the host's onError broke");
    };
    const noEmit = () => {};
    for (const emit of [noEmit, throwingEmit]) {
      expect(
        exportInlineCsv({
          build: () => file,
          save: fail,
          onError: csvExportReporter(emit, "orders"),
        }),
      ).toBe("failed");
      expect(
        exportInlineCsv({
          build: fail,
          save: () => {},
          onError: csvExportReporter(emit, "orders"),
        }),
      ).toBe("failed");
    }
  });
});

describe("csv: a ref dataset's save failure arrives as kind export", () => {
  test("through exportRefCsv with the reporter the toolbar uses", async () => {
    const cause = new Error("download blocked");
    const emit = mock<(event: DistillErrorEvent) => void>(() => {});
    const collectRows: CollectRows = async () => ({ rows: [{ n: 1 }], total: 1, truncated: false });
    const outcome = await exportRefCsv({
      collectRows,
      block: { id: "tbl", title: "Orders", dataset: "orders" },
      columns: [{ key: "n", label: "N", type: "number" }],
      sort: [],
      filters: [],
      signal: new AbortController().signal,
      save: () => {
        throw cause;
      },
      onError: csvExportReporter(emit, "tbl"),
    });
    expect(outcome).toBe("failed");
    expect(emit.mock.calls).toEqual([[{ kind: "export", blockId: "tbl", error: cause }]]);
  });
});
