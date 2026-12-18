import net from "node:net";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BERRIMAH_64, decodePng, distanceKm, echoClass, isFresh, pixelFor, rainAt, stampOf } from "@/lib/shared/lifeos/radar";
import { RADAR_REFRESH_MS, ftpClient, radarConfig, radarView, refreshRadarIfDue, resetRadar, type FtpClient } from "@/lib/server/services/radar";
import { currentWeather, resetWeatherCache, setWeatherOverride, weatherConfig, type Fetcher } from "@/lib/server/services/weather";

// ── a synthetic Berrimah-like picture: 4-bit indexed, index 0 transparent ──
const PALETTE: [number, number, number][] = [[0, 0, 0], [192, 192, 192], [0, 0, 0], [245, 245, 255], [0, 216, 195], [120, 120, 255], [20, 20, 255], [180, 180, 255], [0, 150, 144], [0, 102, 102], [255, 200, 0], [255, 150, 0], [255, 255, 0], [255, 100, 0], [255, 0, 0], [255, 255, 255]];
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]); // the decoder does not read the checksum
}
function makePng(size: number, paint: (set: (x: number, y: number, i: number) => void) => void, filter = 0): Buffer {
  const px = new Uint8Array(size * size);
  paint((x, y, i) => {
    px[y * size + x] = i;
  });
  const stride = size / 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(stride);
    for (let x = 0; x < size; x += 2) row[x / 2] = (px[y * size + x] << 4) | px[y * size + x + 1];
    // filter 2 (up) is applied on request, to prove the decoder undoes it
    const out = Buffer.alloc(stride + 1);
    out[0] = filter;
    for (let k = 0; k < stride; k++) out[k + 1] = filter === 2 ? (row[k] - (y > 0 ? rows[y - 1][k] : 0)) & 255 : row[k];
    rows.push(row);
    pending.push(out);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 4;
  ihdr[9] = 3;
  const idat = deflateSync(Buffer.concat(pending.splice(0)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("PLTE", Buffer.from(PALETTE.flat())), chunk("tRNS", Buffer.from([0])), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}
const pending: Buffer[] = [];
/** A blob of one palette index around a place. */
const blobAt = (lat: number, lon: number, index: number, half = 6) => (set: (x: number, y: number, i: number) => void) => {
  const c = pixelFor(BERRIMAH_64, lat, lon);
  for (let y = c.y - half; y <= c.y + half; y++) for (let x = c.x - half; x <= c.x + half; x++) set(x, y, index);
};
const DARWIN = { lat: -12.46, lon: 130.84 };

describe("radar: reading a Bureau picture", () => {
  it("decodes an indexed PNG, with and without row filters", () => {
    for (const f of [0, 2]) {
      const png = decodePng(makePng(512, (set) => { set(10, 10, 7); set(11, 10, 14); set(511, 511, 3); }, f));
      expect([png.width, png.height, png.palette.length]).toEqual([512, 512, 16]);
      expect(png.transparent.has(0)).toBe(true);
      expect([png.pixels[10 * 512 + 10], png.pixels[10 * 512 + 11], png.pixels[511 * 512 + 511], png.pixels[0]]).toEqual([7, 14, 3, 0]);
    }
  });
  it("refuses anything that is not what the Bureau sends", () => {
    expect(() => decodePng(Buffer.from("hello"))).toThrow();
    expect(() => decodePng(Buffer.alloc(100_000))).toThrow();
    const ok = makePng(512, () => {});
    expect(() => decodePng(ok.subarray(0, 40))).toThrow();
    const rgb = Buffer.from(ok);
    rgb[8 + 8 + 9] = 2; // colour type 2 (not indexed)
    expect(() => decodePng(rgb)).toThrow(/unsupported/);
    const huge = Buffer.from(ok);
    huge.writeUInt32BE(5000, 8 + 8); // width 5000
    expect(() => decodePng(huge)).toThrow();
  });
  it("puts places on the picture: Darwin and the airport land where the Bureau's own map has them", () => {
    expect(pixelFor(BERRIMAH_64, -12.4575, 130.9253)).toEqual({ x: 256, y: 256 });
    const d = pixelFor(BERRIMAH_64, DARWIN.lat, DARWIN.lon);
    expect(Math.abs(d.x - 220)).toBeLessThanOrEqual(3);
    expect(Math.abs(d.y - 258)).toBeLessThanOrEqual(3);
    const ap = pixelFor(BERRIMAH_64, -12.4147, 130.877); // the "Darwin Ap" dot on the Bureau's locations layer is at about (235, 236)
    expect(Math.abs(ap.x - 235)).toBeLessThanOrEqual(3);
    expect(Math.abs(ap.y - 236)).toBeLessThanOrEqual(3);
    expect(distanceKm(BERRIMAH_64, DARWIN.lat, DARWIN.lon)).toBeGreaterThan(8);
    expect(distanceKm(BERRIMAH_64, DARWIN.lat, DARWIN.lon)).toBeLessThan(11);
  });
  it("tells empty, light and heavy echoes apart; text and outlines are not rain", () => {
    expect(echoClass([245, 245, 255])).toBe(1);
    expect(echoClass([20, 20, 255])).toBe(1);
    expect(echoClass([0, 216, 195])).toBe(2);
    expect(echoClass([255, 0, 0])).toBe(2);
    expect(echoClass([0, 0, 0])).toBe(0);
    expect(echoClass([192, 192, 192])).toBe(0);
    expect(echoClass([255, 255, 255])).toBe(0);
  });
  it("rain over the place: none, light, heavy; a speck is noise; rain far away does not count", () => {
    const at = (paint: Parameters<typeof makePng>[1]) => rainAt(decodePng(makePng(512, paint)), BERRIMAH_64, DARWIN.lat, DARWIN.lon);
    expect(at(() => {})?.level).toBe(0);
    expect(at(blobAt(DARWIN.lat, DARWIN.lon, 7))?.level).toBe(1); // pale blue
    expect(at(blobAt(DARWIN.lat, DARWIN.lon, 14))?.level).toBe(2); // red
    expect(at(blobAt(DARWIN.lat, DARWIN.lon, 2))?.level).toBe(0); // black text
    expect(at((set) => { const c = pixelFor(BERRIMAH_64, DARWIN.lat, DARWIN.lon); set(c.x, c.y, 7); })?.level).toBe(0); // one speck
    expect(at(blobAt(-12.2, 131.19, 14))?.level).toBe(0); // a storm 40 km away is not over Darwin
  });
  it("places outside the radar's range get no answer; wrong picture sizes too", () => {
    const png = decodePng(makePng(512, () => {}));
    expect(rainAt(png, BERRIMAH_64, -14.5, 132.5)).toBeNull();
    expect(rainAt(png, { ...BERRIMAH_64, size: 256 }, DARWIN.lat, DARWIN.lon)).toBeNull();
  });
  it("reads the picture's time from its name, and only trusts a fresh one", () => {
    const t = stampOf("IDR634.T.202612180019.png") as number;
    expect(new Date(t).toISOString()).toBe("2026-12-18T00:19:00.000Z");
    expect(stampOf("IDR634.T.202612180019.png.tmp")).toBeNull();
    expect(stampOf("../etc/passwd")).toBeNull();
    expect(isFresh(t, t + 6 * 60_000)).toBe(true);
    expect(isFresh(t, t + 21 * 60_000)).toBe(false);
    expect(isFresh(t, t - 20 * 60_000)).toBe(false); // from the future: not trusted
  });
});

// ── a tiny fake FTP server on this computer ──
function fakeFtp(files: Record<string, Buffer>, opts: { pasvPort?: number; refuse?: boolean } = {}) {
  const log: string[] = [];
  const server = net.createServer((c) => {
    let dataServer: net.Server | null = null;
    let dataSock: net.Socket | null = null;
    c.write("220 fake\r\n");
    let buf = "";
    c.on("data", (d) => {
      buf += d.toString();
      while (buf.includes("\r\n")) {
        const i = buf.indexOf("\r\n");
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        log.push(line);
        const [cmd, arg] = [line.split(" ")[0], line.slice(line.indexOf(" ") + 1)];
        if (cmd === "USER") c.write("331 password\r\n");
        else if (cmd === "PASS") c.write("230 in\r\n");
        else if (cmd === "TYPE") c.write("200 binary\r\n");
        else if (cmd === "CWD") c.write("250 ok\r\n");
        else if (cmd === "PASV") {
          dataServer = net.createServer((s) => (dataSock = s)).listen(0, "127.0.0.1", () => {
            const p = opts.pasvPort ?? (dataServer!.address() as net.AddressInfo).port;
            c.write(`227 Entering Passive Mode (127,0,0,1,${p >> 8},${p & 255})\r\n`);
          });
        } else if (cmd === "NLST" || cmd === "RETR") {
          if (opts.refuse) return void c.write("550 no\r\n");
          const body = cmd === "NLST" ? Buffer.from(Object.keys(files).filter((n) => new RegExp("^" + arg.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$").test(n)).join("\r\n") + "\r\n") : files[arg];
          c.write("150 here it comes\r\n");
          setTimeout(() => {
            dataSock?.end(body);
            c.write("226 done\r\n");
          }, 20);
        } else if (cmd === "QUIT") c.end("221 bye\r\n");
      }
    });
    c.on("close", () => dataServer?.close());
    c.on("error", () => {});
  });
  return new Promise<{ port: number; log: string[]; close: () => void }>((res) => server.listen(0, "127.0.0.1", () => res({ port: (server.address() as net.AddressInfo).port, log, close: () => server.close() })));
}

describe("radar: the small FTP client", () => {
  it("logs in anonymously, lists with a pattern and downloads a file", async () => {
    const png = makePng(512, () => {});
    const s = await fakeFtp({ "IDR634.T.202612180014.png": Buffer.from("old"), "IDR634.T.202612180019.png": png, "IDR633.T.202612180019.png": Buffer.from("x") });
    try {
      const c = ftpClient("127.0.0.1", s.port);
      expect((await c.list("/anon/gen/radar", "IDR634.T.*.png")).sort()).toEqual(["IDR634.T.202612180014.png", "IDR634.T.202612180019.png"]);
      expect((await c.get("/anon/gen/radar", "IDR634.T.202612180019.png", 100_000)).equals(png)).toBe(true);
      expect(s.log).toContain("USER anonymous");
      expect(s.log.some((l) => l.startsWith("PASS ") && !l.includes("@"))).toBe(true); // a made-up password: no e-mail address
    } finally {
      s.close();
    }
  });
  it("refuses a download that is too large, a refused transfer, a bad data port, and odd arguments", async () => {
    const s = await fakeFtp({ "IDR634.T.202612180019.png": Buffer.alloc(5000, 1) });
    try {
      const c = ftpClient("127.0.0.1", s.port);
      await expect(c.get("/anon/gen/radar", "IDR634.T.202612180019.png", 1000)).rejects.toThrow();
      await expect(c.get("/anon/gen/radar", "../../etc/passwd", 1000)).rejects.toThrow(/bad ftp argument/);
      await expect(c.list("/anon gen", "*")).rejects.toThrow(/bad ftp argument/);
    } finally {
      s.close();
    }
    const refused = await fakeFtp({}, { refuse: true });
    try {
      await expect(ftpClient("127.0.0.1", refused.port).list("/anon/gen/radar", "IDR634.T.*.png")).rejects.toThrow(/refused/);
    } finally {
      refused.close();
    }
    const evil = await fakeFtp({}, { pasvPort: 80 }); // a server that sends us to a privileged port
    try {
      await expect(ftpClient("127.0.0.1", evil.port).list("/anon/gen/radar", "IDR634.T.*.png")).rejects.toThrow(/bad data port/);
    } finally {
      evil.close();
    }
  });
});

// ── the service ──
const T0 = Date.UTC(2026, 11, 18, 0, 25); // 6 minutes after the 00:19 picture
const NAME = "IDR634.T.202612180019.png";
const rainy = (index: number) => makePng(512, blobAt(DARWIN.lat, DARWIN.lon, index));
function fake(png: Buffer, names = [NAME]) {
  const calls = { list: 0, get: 0 };
  const ftp: FtpClient = { list: async () => (calls.list++, names), get: async () => (calls.get++, png) };
  return { ftp, calls };
}
const cfg = radarConfig({ enabled: true, ...DARWIN }, {});

describe("radar: the service", () => {
  beforeEach(resetRadar);

  it("is on for Darwin, off when switched off, when weather is off or when the place is out of range", () => {
    expect(cfg.enabled).toBe(true);
    expect(radarConfig({ enabled: true, ...DARWIN }, { LIFEOS_RADAR: "off" }).enabled).toBe(false);
    expect(radarConfig({ enabled: false, ...DARWIN }, {}).enabled).toBe(false);
    expect(radarConfig({ enabled: true, lat: -33.9, lon: 151.2 }, {}).enabled).toBe(false);
  });
  it("a fresh picture with rain over the place is used", async () => {
    const { ftp } = fake(rainy(7));
    await refreshRadarIfDue(T0, cfg, ftp);
    expect(radarView(T0, cfg)).toMatchObject({ enabled: true, used: true, level: 1, ageMin: 6 });
  });
  it("a fresh picture with no rain over the place says dry (and is used)", async () => {
    const { ftp } = fake(makePng(512, () => {}));
    await refreshRadarIfDue(T0, cfg, ftp);
    expect(radarView(T0, cfg)).toMatchObject({ used: true, level: 0 });
  });
  it("an old picture is not used and is not even downloaded", async () => {
    const { ftp, calls } = fake(rainy(14));
    await refreshRadarIfDue(T0 + 60 * 60_000, cfg, ftp);
    expect(calls.get).toBe(0);
    expect(radarView(T0 + 60 * 60_000, cfg)).toMatchObject({ used: false, level: null });
    expect(radarView(T0 + 60 * 60_000, cfg).why).toMatch(/minutes old/);
  });
  it("checks at most every 5 minutes, and downloads each picture once", async () => {
    const { ftp, calls } = fake(rainy(7));
    await refreshRadarIfDue(T0, cfg, ftp);
    await refreshRadarIfDue(T0 + RADAR_REFRESH_MS - 1, cfg, ftp);
    expect(calls.list).toBe(1);
    await refreshRadarIfDue(T0 + RADAR_REFRESH_MS, cfg, ftp);
    expect(calls.list).toBe(2);
    expect(calls.get).toBe(1); // same picture name: nothing new to download
  });
  it("when the Bureau cannot be reached it says so, backs off, and uses the forecast", async () => {
    let n = 0;
    const down: FtpClient = { list: async () => (n++, Promise.reject(new Error("ftp timeout"))), get: async () => Buffer.alloc(0) };
    await refreshRadarIfDue(T0, cfg, down);
    await refreshRadarIfDue(T0 + 60_000, cfg, down);
    expect(n).toBe(1);
    expect(radarView(T0 + 60_000, cfg)).toMatchObject({ used: false });
    expect(radarView(T0 + 60_000, cfg).why).toMatch(/not reachable/);
  });
  it("a broken picture is refused, never guessed", async () => {
    const { ftp } = fake(Buffer.from("not a png at all"));
    await refreshRadarIfDue(T0, cfg, ftp);
    expect(radarView(T0, cfg).used).toBe(false);
  });
  it("ignores file names that are not radar pictures", async () => {
    const { ftp, calls } = fake(rainy(7), ["IDR634.T.202612180019.png.tmp", "../x.png", "IDR634.gif"]);
    await refreshRadarIfDue(T0, cfg, ftp);
    expect(calls.get).toBe(0);
    expect(radarView(T0, cfg).used).toBe(false);
  });
  it("never touches the network when switched off", async () => {
    const { ftp, calls } = fake(rainy(7));
    await refreshRadarIfDue(T0, radarConfig({ enabled: true, ...DARWIN }, { LIFEOS_RADAR: "off" }), ftp);
    expect(calls.list).toBe(0);
  });
});

describe("radar: what the board gets (radar over forecast, you over radar)", () => {
  const on = weatherConfig({});
  const forecast = (over: Record<string, unknown> = {}): Fetcher => async () => ({
    ok: true,
    json: async () => ({ current: { temperature_2m: 31, precipitation: 0, weather_code: 2, cloud_cover: 40, wind_speed_10m: 5, wind_direction_10m: 90, ...over }, daily: { sunrise: ["2026-12-18T06:17"], sunset: ["2026-12-18T19:08"] } }),
  });
  beforeEach(() => {
    resetWeatherCache();
  });
  afterEach(() => {
    resetWeatherCache();
  });

  it("fresh radar rain beats a dry forecast", async () => {
    await refreshRadarIfDue(T0, radarConfig(on, {}), fake(rainy(7)).ftp);
    expect((await currentWeather(T0, on, forecast()))?.rain).toBe(1);
  });
  it("fresh radar dry beats a wet forecast (including the thunderstorm flag)", async () => {
    await refreshRadarIfDue(T0, radarConfig(on, {}), fake(makePng(512, () => {})).ftp);
    expect(await currentWeather(T0, on, forecast({ weather_code: 95, precipitation: 3 }))).toMatchObject({ rain: 0, storm: false });
  });
  it("heavy radar rain keeps the forecast's thunderstorm flag", async () => {
    await refreshRadarIfDue(T0, radarConfig(on, {}), fake(rainy(14)).ftp);
    expect(await currentWeather(T0, on, forecast({ weather_code: 95 }))).toMatchObject({ rain: 2, storm: true });
  });
  it("a stale radar picture is ignored: the forecast decides", async () => {
    await refreshRadarIfDue(T0, radarConfig(on, {}), fake(rainy(14)).ftp);
    expect((await currentWeather(T0 + 40 * 60_000, on, forecast()))?.rain).toBe(0);
  });
  it("what you say beats the radar", async () => {
    await refreshRadarIfDue(T0, radarConfig(on, {}), fake(rainy(14)).ftp);
    setWeatherOverride(0, T0, 60);
    expect((await currentWeather(T0, on, forecast()))?.rain).toBe(0);
  });
});
