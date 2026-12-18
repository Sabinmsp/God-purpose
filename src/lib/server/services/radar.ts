import "server-only";
import net from "node:net";
import { BERRIMAH_64, MAX_DISTANCE_KM, decodePng, distanceKm, isFresh, rainAt, stampOf, type RainReading } from "@/lib/shared/lifeos/radar";

/**
 * RadarService: is it raining over Darwin right now? From the Bureau of Meteorology's anonymous FTP service
 * (public radar pictures, ftp://ftp.bom.gov.au/anon/gen/radar/, Berrimah 64 km).
 *
 *  - Anonymous and generic: the login is "anonymous" with a made-up password. No name, e-mail, token or place is sent;
 *    the picture is the whole 128 km square, so the Bureau does not even learn which spot you care about.
 *  - At most one check every 5 minutes (the Bureau publishes a picture every 5 to 6 minutes), two small requests each
 *    (a name list for one radar, then one picture of about 2 KB). Nothing is stored on disk; only the answer is kept.
 *  - Only a FRESH picture (20 minutes or less) is used. Older or missing: the forecast is used instead and Device Studio says so.
 *  - Configure in .env.local: LIFEOS_RADAR=off to switch it off. Credit: © Bureau of Meteorology.
 */
export const RADAR_HOST = "ftp.bom.gov.au";
export const RADAR_DIR = "/anon/gen/radar";
export const RADAR_REFRESH_MS = 5 * 60_000;
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
const FTP_TIMEOUT_MS = 8_000;
const MAX_LIST_BYTES = 20_000;
const MAX_PICTURE_BYTES = 200_000;

export interface RadarConfig {
  enabled: boolean;
  lat: number;
  lon: number;
}
export function radarConfig(weather: { enabled: boolean; lat: number; lon: number }, env: Record<string, string | undefined> = process.env): RadarConfig {
  const near = distanceKm(BERRIMAH_64, weather.lat, weather.lon) <= MAX_DISTANCE_KM;
  return { enabled: (env.LIFEOS_RADAR ?? "on").toLowerCase() !== "off" && weather.enabled && near, lat: weather.lat, lon: weather.lon };
}

/** The two things we do over FTP. Replaceable in tests. */
export interface FtpClient {
  /** Names matching a pattern in the directory (the server expands the pattern). */
  list(dir: string, pattern: string): Promise<string[]>;
  /** One file, at most `max` bytes. */
  get(dir: string, name: string, max: number): Promise<Buffer>;
}

/** A very small FTP client: passive mode, binary, anonymous. Only what is needed here. */
export function ftpClient(host = RADAR_HOST, port = 21): FtpClient {
  async function session<T>(run: (cmd: (line: string) => Promise<{ code: number; text: string }>, data: (pasv: string, max: number) => Promise<Buffer>) => Promise<T>): Promise<T> {
    const sock = net.connect({ host, port });
    sock.setTimeout(FTP_TIMEOUT_MS, () => sock.destroy(new Error("ftp timeout")));
    let buf = "";
    const waiting: ((r: { code: number; text: string }) => void)[] = [];
    let failed: Error | null = null;
    let multi: string | null = null; // the code of a multi-line reply we are inside
    const lines: string[] = [];
    const deliver = () => {
      // A reply ends with a line "NNN text" (a space after the code); "NNN-" lines continue it.
      while (buf.includes("\n")) {
        const i = buf.indexOf("\n");
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        lines.push(line);
        const m = /^(\d{3})([ -])/.exec(line);
        if (multi === null && m && m[2] === "-") multi = m[1];
        else if (m && (multi === null || m[1] === multi) && m[2] === " ") {
          multi = null;
          const w = waiting.shift();
          const text = lines.splice(0).join("\n");
          w?.({ code: Number(m[1]), text });
        }
      }
    };
    sock.on("data", (d) => {
      buf += d.toString("latin1");
      if (buf.length > 64_000) sock.destroy(new Error("ftp reply too long"));
      else deliver();
    });
    sock.on("error", (e) => {
      failed = e;
      waiting.splice(0).forEach((w) => w({ code: 0, text: String(e.message) }));
    });
    sock.on("close", () => waiting.splice(0).forEach((w) => w({ code: 0, text: failed ? String(failed.message) : "closed" })));
    const reply = () => new Promise<{ code: number; text: string }>((res) => waiting.push(res));
    const cmd = async (line: string) => {
      if (/[\r\n]/.test(line)) throw new Error("bad ftp command");
      const r = reply();
      sock.write(line + "\r\n");
      return r;
    };
    const data = async (pasv: string, max: number) => {
      // The server names an address; we only ever connect back to the host we logged in to, on the port it gave.
      const m = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(pasv);
      if (!m) throw new Error("bad PASV reply");
      const p = Number(m[5]) * 256 + Number(m[6]);
      if (p < 1024 || p > 65535) throw new Error("bad data port");
      return new Promise<Buffer>((resolve, reject) => {
        const d = net.connect({ host, port: p });
        const chunks: Buffer[] = [];
        let n = 0;
        d.setTimeout(FTP_TIMEOUT_MS, () => d.destroy(new Error("ftp data timeout")));
        d.on("data", (c) => {
          n += c.length;
          if (n > max) d.destroy(new Error("ftp data too large"));
          else chunks.push(c);
        });
        d.on("error", reject);
        d.on("close", () => resolve(Buffer.concat(chunks)));
      });
    };
    try {
      const hello = await reply();
      if (hello.code !== 220) throw new Error("ftp: not ready");
      if ((await cmd("USER anonymous")).code !== 331) throw new Error("ftp: login refused");
      if ((await cmd("PASS guest")).code !== 230) throw new Error("ftp: login refused");
      if ((await cmd("TYPE I")).code !== 200) throw new Error("ftp: no binary mode");
      return await run(cmd, data);
    } finally {
      sock.write("QUIT\r\n");
      sock.destroy();
    }
  }

  const transfer = (kind: "NLST" | "RETR", dir: string, arg: string, max: number) =>
    session(async (cmd, data) => {
      if (!/^\/[A-Za-z0-9_/]+$/.test(dir) || !/^[A-Za-z0-9_.*]+$/.test(arg)) throw new Error("bad ftp argument");
      if ((await cmd(`CWD ${dir}`)).code !== 250) throw new Error("ftp: no such directory");
      const pasv = await cmd("PASV");
      if (pasv.code !== 227) throw new Error("ftp: no passive mode");
      const bytes = data(pasv.text, max);
      bytes.catch(() => {});
      const start = await cmd(`${kind} ${arg}`);
      if (start.code !== 150 && start.code !== 125) throw new Error("ftp: transfer refused");
      return await bytes;
    });

  return {
    list: async (dir, pattern) => (await transfer("NLST", dir, pattern, MAX_LIST_BYTES)).toString("latin1").split(/\r?\n/).filter(Boolean),
    get: (dir, name, max) => transfer("RETR", dir, name, max),
  };
}

export interface RadarState {
  reading: RainReading | null;
  /** Picture time (UTC, ms) and when we checked. */
  stampMs: number;
  checkedAt: number;
  name: string;
}
let state: RadarState | null = null;
let lastFailure = 0;
let lastError = "";
let inflight: Promise<void> | null = null;

/** For tests. */
export function resetRadar() {
  state = null;
  lastFailure = 0;
  lastError = "";
  inflight = null;
}

async function refresh(c: RadarConfig, now: number, ftp: FtpClient): Promise<void> {
  try {
    const pattern = `${BERRIMAH_64.id}.T.*.png`;
    const names = (await ftp.list(RADAR_DIR, pattern)).filter((n) => stampOf(n) !== null).sort();
    const name = names[names.length - 1];
    if (!name) throw new Error("no radar pictures listed");
    const stampMs = stampOf(name) as number;
    if (state?.name === name) {
      state = { ...state, checkedAt: now }; // same picture as last time: nothing to download
    } else {
      if (!isFresh(stampMs, now)) {
        state = { reading: null, stampMs, checkedAt: now, name }; // too old to use: remember its age, skip the download
      } else {
        const png = decodePng(await ftp.get(RADAR_DIR, name, MAX_PICTURE_BYTES));
        state = { reading: rainAt(png, BERRIMAH_64, c.lat, c.lon), stampMs, checkedAt: now, name };
      }
    }
    lastFailure = 0;
    lastError = "";
  } catch (e) {
    lastFailure = now;
    lastError = e instanceof Error ? e.message.slice(0, 80) : "failed";
  }
}

/** Check the Bureau if the last check is older than 5 minutes (and we did not just fail). Safe to call often. */
export async function refreshRadarIfDue(now = Date.now(), c: RadarConfig, ftp: FtpClient = ftpClient()): Promise<void> {
  if (!c.enabled) return;
  const fresh = state && now - state.checkedAt < RADAR_REFRESH_MS;
  if (fresh || (lastFailure && now - lastFailure < RETRY_AFTER_FAILURE_MS)) return;
  inflight ??= refresh(c, now, ftp).finally(() => {
    inflight = null;
  });
  await inflight;
}

export interface RadarView {
  enabled: boolean;
  /** Used for the board right now (fresh picture, place in range). */
  used: boolean;
  level: 0 | 1 | 2 | null;
  /** Minutes since the picture was made (not since we looked). */
  ageMin: number | null;
  why: string;
}
/** What the radar says now, for the board and for Device Studio. Never fetches. */
export function radarView(now = Date.now(), c: RadarConfig): RadarView {
  if (!c.enabled) return { enabled: false, used: false, level: null, ageMin: null, why: "off, or the place is out of the Darwin radar's range" };
  if (!state) return { enabled: true, used: false, level: null, ageMin: null, why: lastError ? `not reachable (${lastError}); using the forecast` : "no picture yet; using the forecast" };
  const ageMin = Math.max(0, Math.round((now - state.stampMs) / 60_000));
  if (!isFresh(state.stampMs, now) || !state.reading) return { enabled: true, used: false, level: null, ageMin, why: `latest picture is ${ageMin} minutes old; using the forecast` };
  return { enabled: true, used: true, level: state.reading.level, ageMin, why: "fresh radar picture" };
}
