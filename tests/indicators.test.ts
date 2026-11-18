import { describe, expect, test } from "vitest";
import { hitungIndikator } from "@/lib/indicators";
import { buatBars } from "./helpers/bars";

const naik = Array.from({ length: 30 }, (_, i) => i + 1); // close 1..30

describe("hitungIndikator", () => {
  test("kurang dari 25 bar → null", () => {
    expect(hitungIndikator(buatBars(naik.slice(0, 24)))).toBeNull();
  });

  test("ma20 dan ma20_5hariLalu", () => {
    const ind = hitungIndikator(buatBars(naik))!;
    expect(ind.ma20).toBeCloseTo(20.5); // close 11..30
    expect(ind.ma20_5hariLalu).toBeCloseTo(15.5); // close 6..25
  });

  test("perubahan hari ini dan 3 hari", () => {
    const ind = hitungIndikator(buatBars(naik))!;
    expect(ind.perubahanHariIni).toBeCloseTo((30 / 29 - 1) * 100);
    expect(ind.perubahan3Hari).toBeCloseTo((30 / 27 - 1) * 100);
  });

  test("posisi penutupan 0.5 untuk rentang simetris, 0.5 bila high = low", () => {
    expect(hitungIndikator(buatBars(naik))!.posisiPenutupan).toBeCloseTo(0.5);
    expect(hitungIndikator(buatBars(naik, { rentang: 0 }))!.posisiPenutupan).toBe(0.5);
  });

  test("rasio volume dan nilai transaksi", () => {
    const vol = [...Array(29).fill(1_000_000), 2_500_000];
    const ind = hitungIndikator(buatBars(naik, { volume: vol }))!;
    expect(ind.rasioVolume).toBeCloseTo(2.5);
    // rata-rata close×volume 20 bar terakhir: (sum 11..29 × 1e6 + 30 × 2.5e6) / 20
    const harapan = ((Array.from({ length: 19 }, (_, i) => i + 11).reduce((a, b) => a + b, 0)) * 1e6 + 30 * 2.5e6) / 20;
    expect(ind.nilaiTransaksiRata20).toBeCloseTo(harapan);
  });

  test("ATR14: rentang 1 dan kenaikan 1 per hari → TR = 2", () => {
    expect(hitungIndikator(buatBars(naik))!.atr14).toBeCloseTo(2);
  });

  test("volume nol (suspensi) → rasioVolume 0, tanpa NaN", () => {
    const ind = hitungIndikator(buatBars(naik, { volume: 0 }))!;
    expect(ind.rasioVolume).toBe(0);
    expect(Object.values(ind).every(Number.isFinite)).toBe(true);
  });
});
