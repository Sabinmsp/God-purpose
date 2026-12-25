import { addDays, isValidDate } from "./time";
import { PHONE_HISTORY_DAYS, type PhoneDay } from "./wellbeing";

/**
 * Reads daily steps, screen time and sleep out of a spreadsheet-style export
 * (CSV) or pasted table. Columns are recognised by their heading, so exports
 * from different health apps work as long as there is a date column. Nothing
 * is saved here: the player sees what was found first.
 */
export interface PhoneImport {
  days: PhoneDay[];
  /** Rows left out: no usable date or number, in the future, or too old. */
  skipped: number;
  error: string | null;
}

type Field = "steps" | "screenMinutes" | "sleepMinutes";
type Unit = "ms" | "hours" | "minutes" | null;

const clean = (h: string) => h.toLowerCase().replace(/^\ufeff/, "").replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

function isDateHeading(h: string) {
  return /^(date|day|day time|start date|local date)$/.test(h);
}
function fieldOf(h: string): Field | null {
  if (/goal|target|distance|calorie|speed|cadence/.test(h)) return null;
  if (/^(total |daily )?steps?( count| taken)?$/.test(h)) return "steps";
  if (/^(total |daily |phone )*(screen ?time|phone use|phone usage)\b/.test(h)) return "screenMinutes";
  if (/^(total |time )*(sleep|asleep)( time| duration| minutes| hours)?\b/.test(h) && !/start|end|score|stage/.test(h)) return "sleepMinutes";
  return null;
}
function unitOf(h: string): Unit {
  if (/\bms\b|millisecond/.test(h)) return "ms";
  if (/\b(h|hrs?|hours?)\b/.test(h)) return "hours";
  if (/\b(min|mins|minutes?)\b/.test(h)) return "minutes";
  return null;
}

/** One line into cells, honouring "quoted, cells". */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === sep && !quoted) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** 2026-12-21, 2026-12-21 08:00, 21/12/2026 (day first), or a millisecond timestamp. */
export function parseDay(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return check(m[1], m[2], m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T ,].*)?$/.exec(s);
  if (m) return check(m[3], m[2], m[1]);
  if (/^\d{13}$/.test(s)) return new Date(Number(s)).toISOString().slice(0, 10);
  return null;
}
function check(y: string, m: string, d: string) {
  const date = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isValidDate(date) ? date : null;
}

/** "3h 20m", "3:20", "45 min", "3.5" → minutes. A bare number is read in `bare` units. */
export function parseMinutes(raw: string, bare: Exclude<Unit, null>): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let minutes: number;
  let m = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(s);
  if (m) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = /^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)(?:\s*,?\s*(\d+)\s*(?:m|min|mins|minutes?)?)?$/.exec(s))) minutes = Number(m[1]) * 60 + Number(m[2] ?? 0);
  else if ((m = /^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes?)$/.exec(s))) minutes = Number(m[1]);
  else if (/^\d+(?:\.\d+)?$/.test(s)) minutes = bare === "hours" ? Number(s) * 60 : bare === "ms" ? Number(s) / 60_000 : Number(s);
  else return null;
  minutes = Math.round(minutes);
  return minutes <= 1440 ? minutes : null;
}

export function parseSteps(raw: string): number | null {
  const s = raw.trim().replace(/[, ]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return n <= 200_000 ? n : null;
}

export function parsePhoneData(text: string, today: string): PhoneImport {
  const none = (error: string): PhoneImport => ({ days: [], skipped: 0, error });
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return none("There is nothing to read yet.");

  // Some exports put a title line first, so the headings are looked for in the first few lines.
  let head = -1;
  let sep = ",";
  let columns: { index: number; field: Field; unit: Unit }[] = [];
  let dateAt = -1;
  for (let i = 0; i < Math.min(5, lines.length) && head < 0; i++) {
    for (const s of ["\t", ";", ","]) {
      const h = cells(lines[i], s).map(clean);
      const at = h.findIndex(isDateHeading);
      const cols = h.flatMap((x, index) => {
        const field = fieldOf(x.replace(/[()]/g, " ").replace(/\s+/g, " ").trim());
        return field ? [{ index, field, unit: unitOf(x) }] : [];
      });
      if (at >= 0 && cols.length) {
        [head, sep, columns, dateAt] = [i, s, cols, at];
        break;
      }
    }
  }
  if (head < 0) return none('No matching columns found. The first line needs "date" and at least one of "steps", "screen time" or "sleep".');

  const oldest = addDays(today, -(PHONE_HISTORY_DAYS - 1));
  const days = new Map<string, PhoneDay>();
  let skipped = 0;
  for (const line of lines.slice(head + 1)) {
    const c = cells(line, sep);
    const date = parseDay(c[dateAt] ?? "");
    if (!date || date > today || date < oldest) {
      skipped++;
      continue;
    }
    const found: Partial<Record<Field, number>> = {};
    for (const col of columns) {
      const raw = c[col.index] ?? "";
      const v =
        col.field === "steps"
          ? parseSteps(raw)
          : // A bare sleep number up to 24, or any decimal, can only sensibly be hours.
            parseMinutes(raw, col.unit ?? (/^\d+\.\d+$/.test(raw) || (col.field === "sleepMinutes" && Number(raw) <= 24) ? "hours" : "minutes"));
      if (v !== null) found[col.field] = v;
    }
    if (!Object.keys(found).length) {
      skipped++;
      continue;
    }
    // The same day can appear once per device; the largest count is the most complete one.
    const day = days.get(date) ?? { date };
    for (const [k, v] of Object.entries(found) as [Field, number][]) day[k] = Math.max(day[k] ?? 0, v);
    days.set(date, day);
  }
  const list = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { days: list, skipped, error: list.length ? null : "The columns were found, but no row had a usable date and number." };
}
