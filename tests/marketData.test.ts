import { describe, expect, test } from "vitest";
import fixture from "./fixtures/yahoo-bbca.json";
import { ambilBanyak, ambilHarian, parseChartYahoo } from "@/lib/marketData";

const jumlahTimestamp = fixture.chart.result[0].timestamp.length; // satu close di-null-kan (indeks 5)

const fetchFixture = (async () => new Response(JSON.stringify(fixture))) as unknown as typeof fetch;

describe("parseChartYahoo", () => {
  test("nama, bar urut, bar null dibuang", () => {
    const { nama, bars } = parseChartYahoo(fixture);
    expect(nama).toMatch(/Bank Central Asia/);
    expect(bars.length).toBe(jumlahTimestamp - 1);
    expect(bars.every((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.tanggal))).toBe(true);
    expect(bars.every((b, i) => i === 0 || b.waktu > bars[i - 1].waktu)).toBe(true);
  });

  test("tanggal bar dalam WIB", () => {
    const { bars } = parseChartYahoo(fixture);
    const akhir = bars[bars.length - 1];
    expect(akhir.tanggal).toBe(
      new Date(akhir.waktu * 1000 + 7 * 3_600_000).toISOString().slice(0, 10),
    );
  });

  test("waktuPasar dari meta.regularMarketTime", () => {
    expect(parseChartYahoo(fixture).waktuPasar).toBe(fixture.chart.result[0].meta.regularMarketTime);
  });

  test("bar dengan OHLC 0 dibuang, bar ganda di tanggal sama → simpan yang terakhir", () => {
    const t = (iso: string) => Math.floor(Date.parse(iso) / 1000);
    const json = {
      chart: {
        result: [
          {
            meta: { symbol: "TEST.JK", regularMarketTime: t("2026-07-21T15:40:00+07:00") },
            timestamp: [t("2026-07-17T09:00:00+07:00"), t("2026-07-20T09:00:00+07:00"), t("2026-07-21T09:00:00+07:00"), t("2026-07-21T15:40:00+07:00")],
            indicators: {
              quote: [
                {
                  open: [100, 0, 102, 102],
                  high: [105, 0, 106, 108],
                  low: [99, 0, 101, 101],
                  close: [104, 103, 103, 107],
                  volume: [10, 0, 5, 9],
                },
              ],
            },
          },
        ],
      },
    };
    const { bars } = parseChartYahoo(json);
    expect(bars.map((b) => [b.tanggal, b.close])).toEqual([
      ["2026-07-17", 104],
      ["2026-07-21", 107],
    ]);
  });

  test("bentuk salah → throw", () => {
    expect(() => parseChartYahoo({ chart: { result: null } })).toThrow();
    expect(() => parseChartYahoo("bukan json")).toThrow();
  });
});

describe("ambilHarian", () => {
  test("memakai simbol .JK, ^JKSE apa adanya", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      return new Response(JSON.stringify(fixture));
    }) as unknown as typeof fetch;
    const d = await ambilHarian("BBCA", f);
    await ambilHarian("^JKSE", f);
    expect(d.kode).toBe("BBCA");
    expect(urls[0]).toContain("/BBCA.JK?");
    expect(urls[1]).toContain("/%5EJKSE?");
  });

  test("retry sekali setelah HTTP gagal", async () => {
    let panggilan = 0;
    const f = (async () => {
      panggilan++;
      return panggilan === 1 ? new Response("x", { status: 500 }) : new Response(JSON.stringify(fixture));
    }) as unknown as typeof fetch;
    await ambilHarian("BBCA", f);
    expect(panggilan).toBe(2);
  });
});

describe("ambilBanyak", () => {
  test("kode yang selalu 429 masuk daftar gagal, urutan berhasil mengikuti input", async () => {
    const f = (async (u: string) =>
      u.includes("XXXX") ? new Response("x", { status: 429 }) : new Response(JSON.stringify(fixture))) as unknown as typeof fetch;
    const hasil = await ambilBanyak(["BBCA", "XXXX", "BBRI"], { fetchFn: f, konkurensi: 2 });
    expect(hasil.berhasil.map((d) => d.kode)).toEqual(["BBCA", "BBRI"]);
    expect(hasil.gagal).toEqual(["XXXX"]);
  });

  test("tanpa fetchFn tetap memakai default (fetch fixture)", async () => {
    const hasil = await ambilBanyak(["BBCA"], { fetchFn: fetchFixture });
    expect(hasil.berhasil).toHaveLength(1);
  });
});
