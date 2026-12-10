export type MiValue =
  | string
  | MiValue[]
  | { readonly [key: string]: MiValue };

export type MiRecordKind =
  | "result"
  | "exec"
  | "status"
  | "notify"
  | "console"
  | "target"
  | "log"
  | "prompt"
  | "unknown";

export interface MiRecord {
  readonly kind: MiRecordKind;
  readonly raw: string;
  readonly token?: number;
  readonly recordClass?: string;
  readonly results?: Readonly<Record<string, MiValue>>;
  readonly stream?: string;
}

class MiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MiParseError";
  }
}

class Cursor {
  position = 0;

  constructor(readonly source: string) {}

  peek(): string | undefined {
    return this.source[this.position];
  }

  take(): string {
    const value = this.source[this.position];
    if (value === undefined) throw new MiParseError("Unexpected end of MI record.");
    this.position += 1;
    return value;
  }

  expect(expected: string): void {
    const actual = this.take();
    if (actual !== expected) {
      throw new MiParseError(`Expected "${expected}", received "${actual}".`);
    }
  }

  readIdentifier(): string {
    const start = this.position;
    while (/[A-Za-z0-9_-]/.test(this.peek() ?? "")) this.position += 1;
    if (this.position === start) throw new MiParseError("Expected an MI result variable.");
    return this.source.slice(start, this.position);
  }

  readBareValue(): string {
    const start = this.position;
    while (this.position < this.source.length && !",]}".includes(this.peek() ?? "")) {
      this.position += 1;
    }
    if (this.position === start) throw new MiParseError("Expected an MI value.");
    return this.source.slice(start, this.position);
  }

  readCString(): string {
    this.expect('"');
    let result = "";

    while (this.position < this.source.length) {
      const character = this.take();
      if (character === '"') return result;
      if (character !== "\\") {
        result += character;
        continue;
      }

      const escaped = this.take();
      switch (escaped) {
        case "a": result += "\\x07"; break;
        case "b": result += "\\b"; break;
        case "f": result += "\\f"; break;
        case "n": result += "\\n"; break;
        case "r": result += "\\r"; break;
        case "t": result += "\\t"; break;
        case "v": result += "\\x0b"; break;
        case "\\": result += "\\"; break;
        case '"': result += '"'; break;
        case "x": {
          const start = this.position;
          while (/[0-9A-Fa-f]/.test(this.peek() ?? "")) this.position += 1;
          const digits = this.source.slice(start, this.position);
          if (!digits) throw new MiParseError("Invalid hexadecimal escape in MI string.");
          result += String.fromCodePoint(Number.parseInt(digits, 16));
          break;
        }
        default: {
          if (/[0-7]/.test(escaped)) {
            let digits = escaped;
            for (let index = 0; index < 2 && /[0-7]/.test(this.peek() ?? ""); index += 1) {
              digits += this.take();
            }
            result += String.fromCodePoint(Number.parseInt(digits, 8));
          } else {
            // GDB may emit an escaped character not covered by the common C escapes.
            result += escaped;
          }
        }
      }
    }

    throw new MiParseError("Unterminated MI C string.");
  }

  parseValue(): MiValue {
    const next = this.peek();
    if (next === '"') return this.readCString();

    if (next === "{") {
      this.take();
      const tuple = this.parseResults("}");
      this.expect("}");
      return tuple;
    }

    if (next === "[") {
      this.take();
      if (this.peek() === "]") {
        this.take();
        return [];
      }

      const resultList = this.looksLikeResult();
      if (resultList) {
        const values = this.parseResults("]");
        this.expect("]");
        return values;
      }

      const values: MiValue[] = [];
      while (this.position < this.source.length && this.peek() !== "]") {
        values.push(this.parseValue());
        if (this.peek() === ",") {
          this.take();
        } else if (this.peek() !== "]") {
          throw new MiParseError("Expected a comma or closing bracket in MI list.");
        }
      }
      this.expect("]");
      return values;
    }

    return this.readBareValue();
  }

  parseResults(terminator?: string): Record<string, MiValue> {
    const results: Record<string, MiValue> = {};
    const seen = new Set<string>();
    const repeated = new Set<string>();

    while (this.position < this.source.length && this.peek() !== terminator) {
      const key = this.readIdentifier();
      this.expect("=");
      const value = this.parseValue();

      if (!seen.has(key)) {
        results[key] = value;
        seen.add(key);
      } else if (repeated.has(key)) {
        const existing = results[key];
        if (Array.isArray(existing)) {
          results[key] = [...existing, value];
        } else {
          results[key] = [existing, value];
        }
      } else {
        results[key] = [results[key]!, value];
        repeated.add(key);
      }

      if (this.peek() === ",") {
        this.take();
      } else if (this.peek() !== terminator && this.position < this.source.length) {
        throw new MiParseError("Expected a comma between MI results.");
      }
    }

    return results;
  }

  private looksLikeResult(): boolean {
    let index = this.position;
    while (/[A-Za-z0-9_-]/.test(this.source[index] ?? "")) index += 1;
    return index > this.position && this.source[index] === "=";
  }
}

export function parseMiRecord(line: string): MiRecord | null {
  const raw = line.trimEnd();
  if (!raw) return null;
  if (raw === "(gdb)") return { kind: "prompt", raw };

  let offset = 0;
  while (/[0-9]/.test(raw[offset] ?? "")) offset += 1;
  const tokenText = raw.slice(0, offset);
  const token = tokenText ? Number(tokenText) : undefined;
  const marker = raw[offset];

  if (!marker) return { kind: "unknown", raw };

  const kindByMarker: Record<string, MiRecordKind> = {
    "^": "result",
    "*": "exec",
    "+": "status",
    "=": "notify",
    "~": "console",
    "@": "target",
    "&": "log",
  };
  const kind = kindByMarker[marker];
  if (!kind) return { kind: "unknown", raw };

  const body = raw.slice(offset + 1);
  const base = {
    kind,
    raw,
    ...(token !== undefined ? { token } : {}),
  };

  if (kind === "console" || kind === "target" || kind === "log") {
    try {
      const cursor = new Cursor(body);
      const stream = cursor.readCString();
      return { ...base, stream };
    } catch {
      return { ...base, stream: body };
    }
  }

  const comma = body.indexOf(",");
  const recordClass = comma < 0 ? body : body.slice(0, comma);
  const resultsText = comma < 0 ? "" : body.slice(comma + 1);

  try {
    const results = resultsText ? new Cursor(resultsText).parseResults() : {};
    return {
      ...base,
      recordClass,
      ...(Object.keys(results).length > 0 ? { results } : {}),
    };
  } catch (error) {
    throw new MiParseError(
      `Unable to parse GDB/MI record "${raw}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function getMiString(
  value: MiValue | undefined,
): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function getMiObject(
  value: MiValue | undefined,
): Readonly<Record<string, MiValue>> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value;
}

export function getMiArray(value: MiValue | undefined): readonly MiValue[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const entries = Object.values(value);
    if (entries.length !== 1) return [];
    return Array.isArray(entries[0]) ? entries[0] : [entries[0]!];
  }
  return [];
}

/** Encode a value as a GDB/MI C string (not a shell-quoted argument). */
export function quoteMiString(value: string): string {
  if (value.includes("\0")) {
    throw new Error("GDB/MI string arguments cannot contain NUL characters.");
  }

  return `"${value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(/[\x00-\x1f\x7f]/g, (character) =>
      `\\${character.charCodeAt(0).toString(8).padStart(3, "0")}`,
    )}"`;
}
