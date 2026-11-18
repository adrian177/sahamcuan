import { describe, expect, test } from "vitest";
import type { Indikator } from "@/lib/indicators";
import { alasanGugurTeknikal, saring, skorTeknikal, type DataSaham } from "@/lib/screener";
import { buatBars } from "./helpers/bars";

function indOk(o: Partial<Indikator> = {}): Indikator {
  return {
    close: 1000,
    ma20: 980,
    ma20_5hariLalu: 960,
    perubahanHariIni: 1,
    perubahan3Hari: 2,
    posisiPenutupan: 0.8,
    rasioVolume: 1.5,
    nilaiTransaksiRata20: 50e9,
    atr14: 30,
    ...o,
  };
}

describe("alasanGugurTeknikal", () => {
  test("indikator sehat lolos", () => expect(alasanGugurTeknikal(indOk())).toBeNull());

  test.each([
    [{ close: 970 }, "MA20"],
    [{ ma20_5hariLalu: 990 }, "MA20"],
    [{ perubahanHariIni: -1.5 }, "turun"],
    [{ perubahanHariIni: 7.5 }, "naik"],
    [{ perubahan3Hari: -6 }, "3 hari"],
    [{ posisiPenutupan: 0.5 }, "penutupan"],
    [{ rasioVolume: 0.9 }, "volume"],
    [{ rasioVolume: 0 }, "volume"],
    [{ nilaiTransaksiRata20: 10e9 }, "likuid"],
  ])("gugur: %o", (o, kata) => {
    expect(alasanGugurTeknikal(indOk(o))).toMatch(new RegExp(kata, "i"));
  });
});

describe("skorTeknikal", () => {
  test("0..100 integer dan naik bila penutupan lebih kuat", () => {
    const a = skorTeknikal(indOk({ posisiPenutupan: 0.7 }));
    const b = skorTeknikal(indOk({ posisiPenutupan: 1 }));
    expect(b).toBeGreaterThan(a);
    expect(Number.isInteger(b) && b >= 0 && b <= 100).toBe(true);
  });

  test("terlalu jauh di atas MA20 menurunkan skor", () => {
    const dekat = skorTeknikal(indOk({ close: 1000, ma20: 980 }));
    const jauh = skorTeknikal(indOk({ close: 1200, ma20: 980 }));
    expect(jauh).toBeLessThan(dekat);
  });
});

// Saham sehat: tren naik, volume besar, bar terakhir ditutup dekat high.
function sahamSehat(kode: string, posisi: number): DataSaham {
  const closes = Array.from({ length: 30 }, (_, i) => 1000 + 5 * i);
  const vol = [...Array(29).fill(30_000_000), 60_000_000];
  const bars = buatBars(closes, { volume: vol });
  const akhir = bars[bars.length - 1];
  akhir.low = akhir.close - 10 * posisi;
  akhir.high = akhir.close + 10 * (1 - posisi);
  return { kode, nama: `PT ${kode}`, bars };
}

describe("saring", () => {
  test("urut skor menurun, potong n, data pendek gugur", () => {
    const pendek: DataSaham = { kode: "PNDK", nama: "PT Pendek", bars: buatBars([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) };
    const hasil = saring([sahamSehat("LMAH", 0.7), sahamSehat("KUAT", 1), pendek], 10);
    expect(hasil.lolos.map((k) => k.kode)).toEqual(["KUAT", "LMAH"]);
    expect(hasil.lolos[0].skorTeknikal).toBeGreaterThanOrEqual(hasil.lolos[1].skorTeknikal);
    expect(hasil.lolos[0].tanggalBar).toBe("2026-01-30");
    expect(hasil.gugur).toContainEqual({ kode: "PNDK", alasan: "Data harga kurang" });
  });

  test("dipotong ke n teratas", () => {
    const hasil = saring([sahamSehat("AAAA", 0.7), sahamSehat("BBBB", 1)], 1);
    expect(hasil.lolos.map((k) => k.kode)).toEqual(["BBBB"]);
  });

  test("saham suspensi (volume nol) gugur, tidak lolos", () => {
    const s = sahamSehat("SUSP", 1);
    s.bars.forEach((b) => (b.volume = 0));
    const hasil = saring([s]);
    expect(hasil.lolos).toEqual([]);
    expect(hasil.gugur[0].kode).toBe("SUSP");
  });
});
