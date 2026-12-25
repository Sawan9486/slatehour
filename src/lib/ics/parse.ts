// A small reader for the ICS we write: unfolds lines and splits each into name, parameters and
// value, unescaping text. Used by the tests and the outbox's "What's inside" summary.

export type IcsProperty = { name: string; params: Record<string, string>; value: string };

export function unfold(ics: string): string[] {
  return ics
    .split("\r\n")
    .reduce<string[]>((lines, line) => {
      if (/^[ \t]/.test(line) && lines.length > 0) lines[lines.length - 1] += line.slice(1);
      else lines.push(line);
      return lines;
    }, [])
    .filter((l) => l !== "");
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

/** Splits at the first colon outside a quoted parameter value. */
export function parseLine(line: string): IcsProperty {
  let quoted = false;
  let cut = -1;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) {
      cut = i;
      break;
    }
  }
  const head = cut === -1 ? line : line.slice(0, cut);
  const value = cut === -1 ? "" : line.slice(cut + 1);
  const [name, ...rest] = head.split(";");
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf("=");
    params[p.slice(0, eq)] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name!, params, value };
}

export type IcsSummary = {
  method: string | null;
  uid: string | null;
  sequence: number | null;
  start: Date | null;
  end: Date | null;
  location: string | null;
  summary: string | null;
  status: string | null;
};

function utc(value: string | undefined): Date | null {
  const m = value ? /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value) : null;
  return m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!)) : null;
}

export function summarizeIcs(ics: string): IcsSummary {
  const props = unfold(ics).map(parseLine);
  const get = (name: string) => props.find((p) => p.name === name)?.value;
  const seq = get("SEQUENCE");
  return {
    method: get("METHOD") ?? null,
    uid: get("UID") ?? null,
    sequence: seq === undefined ? null : Number(seq),
    start: utc(get("DTSTART")),
    end: utc(get("DTEND")),
    location: get("LOCATION") === undefined ? null : unescapeText(get("LOCATION")!),
    summary: get("SUMMARY") === undefined ? null : unescapeText(get("SUMMARY")!),
    status: get("STATUS") ?? null,
  };
}
