// "Import CSV" next to the editor (m5.md 3.7): a button or a dropped file, a table of guessed column types, then an
// inline dataset added to the editor's JSON. Everything read from the file is rendered as React text, never as HTML.
import type { ColumnType } from "@8sk-tty/distill-schema";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { addDataset, hasDataset, MAX_DATASET_TEXT, type AddResult } from "./document.ts";
import { COLUMN_TYPES, readTable, toDataset, type Table } from "./infer.ts";
import {
  decodeCsv,
  MAX_BYTES,
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_ROWS,
  parseCsv,
  type CsvError,
  type Decoded,
} from "./parse.ts";

interface Draft {
  /** A new number for every file read, so the form below starts over. */
  id: number;
  fileName: string;
  encoding: Decoded["encoding"];
  table: Table;
}

const count = (n: number, noun: string) =>
  `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

function messageOf(error: CsvError): string {
  switch (error.code) {
    case "unclosed_quote":
      return `The quote opened on line ${error.line} is never closed.`;
    case "too_many_rows":
      return `The file has more than ${count(MAX_ROWS, "row")}.`;
    case "too_many_columns":
      return `The file has more than ${count(MAX_COLUMNS, "column")}.`;
    case "too_many_cells":
      return `The file has more than ${count(MAX_CELLS, "cell")} (rows × columns).`;
  }
}

async function readDraft(file: File): Promise<Omit<Draft, "id"> | string> {
  if (file.size > MAX_BYTES) return `The file is larger than ${MAX_BYTES / 1024 / 1024} MB.`;
  const { text, encoding } = decodeCsv(new Uint8Array(await file.arrayBuffer()));
  const parsed = parseCsv(text);
  if (!parsed.ok) return messageOf(parsed.error);
  if (parsed.rows.length === 0) return "The file is empty: there is no header row.";
  return { fileName: file.name, encoding, table: readTable(parsed.rows) };
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

export function CsvImport({ text, onImport }: { text: string; onImport: (next: string) => void }) {
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const latest = useRef(0);

  const open = useCallback(async (file: File) => {
    const id = ++latest.current;
    setDraft(undefined);
    setError("");
    setDone("");
    const result = await readDraft(file).catch(() => "The file could not be read.");
    // A file chosen later wins over one that took longer to read.
    if (id !== latest.current) return;
    if (typeof result === "string") setError(result);
    else setDraft({ id, ...result });
  }, []);

  // A file can be dropped anywhere on the page; without this the browser would open it instead.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      if (file) void open(file);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [open]);

  const close = () => {
    setDraft(undefined);
    setError("");
    buttonRef.current?.focus();
  };

  const add = (name: string, types: ColumnType[], table: Table) => {
    let result: AddResult;
    try {
      result = addDataset(text, name, toDataset(table, types));
    } catch (e) {
      setError(`The dataset could not be added: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!result.ok) {
      setError(
        result.reason === "too_large"
          ? `The dataset is too large: its JSON would be longer than ${count(MAX_DATASET_TEXT, "character")}.`
          : "The document JSON cannot take a dataset: it must be a JSON object whose “datasets”, if present, is an object.",
      );
      return;
    }
    // oxlint-disable-next-line eslint/no-alert -- a local tool: the native dialog is the confirmation
    if (hasDataset(text, name) && !window.confirm(`Replace the existing dataset "${name}"?`))
      return;
    onImport(result.text);
    setDone(`Added dataset “${name}” (${count(table.rows.length, "row")}).`);
    close();
  };

  return (
    <div className="pg-csv">
      <button
        ref={buttonRef}
        type="button"
        className="pg-button"
        onClick={() => inputRef.current?.click()}
      >
        Import CSV
      </button>
      <input
        ref={inputRef}
        data-testid="csv-file"
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so that choosing the same file again is a change.
          e.target.value = "";
          if (file) void open(file);
        }}
      />
      {error !== "" && (
        <p role="alert" className="pg-csv-error" data-testid="csv-error">
          {error}
        </p>
      )}
      <output className="pg-status pg-csv-done" data-testid="csv-done">
        {done}
      </output>
      {draft && <DraftForm key={draft.id} draft={draft} onAdd={add} onCancel={close} />}
    </div>
  );
}

function DraftForm({
  draft: { fileName, encoding, table },
  onAdd,
  onCancel,
}: {
  draft: Draft;
  onAdd: (name: string, types: ColumnType[], table: Table) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(() => fileName.replace(/\.[^.]*$/, ""));
  const [types, setTypes] = useState(table.types);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() !== "") onAdd(name.trim(), types, table);
  };

  return (
    <section className="pg-csv-panel" aria-label="CSV import">
      <form onSubmit={submit}>
        <p className="pg-csv-file">
          {fileName} · {encoding} · {count(table.rows.length, "row")} ·{" "}
          {count(table.keys.length, "column")}
        </p>
        <label className="pg-csv-name">
          Dataset name
          <input ref={nameRef} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="pg-csv-columns">
          <table aria-label="Column types">
            <thead>
              <tr>
                <th scope="col">Column</th>
                <th scope="col">Type</th>
                <th scope="col">First value</th>
              </tr>
            </thead>
            <tbody>
              {table.keys.map((key, i) => (
                <tr key={key}>
                  <th scope="row">{key}</th>
                  <td>
                    <select
                      aria-label={`Type of ${key}`}
                      value={types[i]}
                      onChange={(e) =>
                        setTypes(
                          types.map((t, at) => (at === i ? (e.target.value as ColumnType) : t)),
                        )
                      }
                    >
                      {COLUMN_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{table.rows.find((row) => (row[i] ?? "") !== "")?.[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pg-csv-note">
          Values that do not fit a column’s type are added as empty (null).
        </p>
        <div className="pg-csv-actions">
          <button type="submit" className="pg-button">
            Add dataset
          </button>
          <button type="button" className="pg-button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
