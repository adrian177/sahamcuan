import { describe, expect, test } from "vitest";
import type { Bar } from "@/lib/indicators";
import {
  catatRun,
  entriDariHasil,
  nilaiEntri,
  perbaruiPenilaian,
  ringkasRapor,
  type EntriRapor,
} from "@/lib/rapor";
import type { HasilAnalisis } from "@/lib/schema";
import type { Kandidat } from "@/lib/screener";
import { buatBars } from "./helpers/bars";

function bar(tanggal: string, o: Partial<Bar> = {}): Bar {
  return { tanggal, waktu: 0, open: 1000, high: 1010, low: 990, close: 1000, volume: 1, ...o };
}

const beli: EntriRapor = {
  tanggal: "2026-07-17", // Jumat
  kode: "AAAA",
  jenis: "pick",
  hargaBeli: 1000,
  target: 1020,
  skorTotal: 70,
  skorTeknikal: 75,
  dinilai: false,
};

describe("nilaiEntri", () => {
  test("bar berikutnya Senin (melewati akhir pekan)", () => {
    const bars = [bar("2026-07-17"), bar("2026-07-20", { close: 1010, high: 1025 })];
    const e = nilaiEntri(beli, bars, new Date("2026-07-21T09:00:00+07:00"));
    expect(e).toMatchObject({ dinilai: true, tanggalBesok: "2026-07-20", closeBesok: 1010, highBesok: 1025, naik: true });
    expect(e.returnPersen).toBeCloseTo(1);
  });

  test("bar besok = hari ini sebelum 16:15 → belum dinilai", () => {
    const bars = [bar("2026-07-17"), bar("2026-07-20", { close: 990 })];
    expect(nilaiEntri(beli, bars, new Date("2026-07-20T15:00:00+07:00")).dinilai).toBe(false);
  });

  test("bar besok = hari ini setelah 16:15 → dinilai, turun", () => {
    const bars = [bar("2026-07-17"), bar("2026-07-20", { close: 990 })];
    expect(nilaiEntri(beli, bars, new Date("2026-07-20T16:20:00+07:00"))).toMatchObject({ dinilai: true, naik: false });
  });

  test("belum ada bar setelah tanggal beli → tidak berubah", () => {
    expect(nilaiEntri(beli, [bar("2026-07-17")], new Date("2026-07-20T09:00:00+07:00"))).toBe(beli);
  });

  test("harga sama dengan beli → tidak dihitung naik", () => {
    const e = nilaiEntri(beli, [bar("2026-07-20", { close: 1000 })], new Date("2026-07-21T09:00:00+07:00"));
    expect(e.naik).toBe(false);
  });
});

describe("catatRun", () => {
  test("run kedua di hari sama mengganti semua entri hari itu", () => {
    const r = catatRun(catatRun([], [beli]), [{ ...beli, kode: "BBBB" }]);
    expect(r.map((e) => e.kode)).toEqual(["BBBB"]);
  });
  test("hari lain tetap tersimpan", () => {
    const r = catatRun([{ ...beli, tanggal: "2026-07-16" }], [beli]);
    expect(r).toHaveLength(2);
  });
  test("entri baru bertanggal campur → semua tanggal itu diganti, tanpa dobel", () => {
    const lama = [beli, { ...beli, tanggal: "2026-07-20", kode: "LAMA" }];
    const baru = [{ ...beli, kode: "XXXX" }, { ...beli, tanggal: "2026-07-20", kode: "YYYY" }];
    expect(catatRun(lama, baru).map((e) => e.kode).sort()).toEqual(["XXXX", "YYYY"]);
  });

  test("baru kosong → rapor tidak berubah", () => {
    expect(catatRun([beli], [])).toEqual([beli]);
  });
});

describe("ringkasRapor", () => {
  test("kosong → persen null", () => {
    const r = ringkasRapor([]);
    expect(r.pick.persenNaik).toBeNull();
    expect(r.pick.dinilai).toBe(0);
    expect(r.terakhir).toEqual([]);
  });

  test("persen naik, rata-rata return, sentuh target, dipisah per jenis", () => {
    const naik: EntriRapor = { ...beli, dinilai: true, closeBesok: 1010, highBesok: 1025, returnPersen: 1, naik: true };
    const turun: EntriRapor = { ...beli, kode: "BBBB", dinilai: true, closeBesok: 990, highBesok: 1005, returnPersen: -1, naik: false };
    const kand: EntriRapor = { ...naik, kode: "CCCC", jenis: "kandidat" };
    const belum: EntriRapor = { ...beli, kode: "DDDD", tanggal: "2026-07-20" };
    const r = ringkasRapor([naik, turun, kand, belum]);
    expect(r.pick).toEqual({ dinilai: 2, persenNaik: 50, rataReturn: 0, persenSentuhTarget: 50 });
    expect(r.kandidat).toEqual({ dinilai: 1, persenNaik: 100, rataReturn: 1 });
    expect(r.ihsg.dinilai).toBe(0);
    expect(r.terakhir.map((e) => e.kode)).toEqual(["DDDD", "AAAA", "BBBB"]);
  });
});

describe("entriDariHasil", () => {
  test("pick, kandidat non-pick, dan IHSG", () => {
    const kandidat = [{ kode: "AAAA", skorTeknikal: 80 }, { kode: "BBBB", skorTeknikal: 60 }].map(
      (k) =>
        ({
          ...k,
          nama: k.kode,
          tanggalBar: "2026-07-20",
          waktuBar: 0,
          indikator: { close: 1000, atr14: 30 },
        }) as unknown as Kandidat,
    );
    const hasil = {
      saham: [{ kode: "AAAA", hargaTerkini: 1000, skor: { total: 74, teknikal: 80, berita: 65 }, trading: { entry: 1000, target: 1020, cutloss: 980 } }],
    } as unknown as HasilAnalisis;
    const ihsg = { kode: "^JKSE", nama: "IHSG", bars: buatBars(Array.from({ length: 30 }, (_, i) => 7000 + i)) };
    const e = entriDariHasil(hasil, kandidat, ihsg);
    expect(e).toContainEqual(expect.objectContaining({ kode: "AAAA", jenis: "pick", hargaBeli: 1000, target: 1020, skorTotal: 74, tanggal: "2026-07-20" }));
    expect(e).toContainEqual(expect.objectContaining({ kode: "BBBB", jenis: "kandidat", target: 1020, skorTotal: null, skorTeknikal: 60 }));
    expect(e).toContainEqual(expect.objectContaining({ kode: "^JKSE", jenis: "ihsg", hargaBeli: 7029, target: null }));
    expect(e).toHaveLength(3);
  });
});

describe("perbaruiPenilaian", () => {
  test("satu ambil per kode unik, kode gagal dilewati", async () => {
    const panggil: string[] = [];
    const r: EntriRapor[] = [beli, { ...beli, jenis: "kandidat" }, { ...beli, kode: "GAGL" }];
    const hasil = await perbaruiPenilaian(
      r,
      async (kode) => {
        panggil.push(kode);
        if (kode === "GAGL") throw new Error("x");
        return { kode, nama: kode, bars: [bar("2026-07-17"), bar("2026-07-20", { close: 1010 })] };
      },
      new Date("2026-07-21T09:00:00+07:00"),
    );
    expect(panggil.sort()).toEqual(["AAAA", "GAGL"]);
    expect(hasil.berubah).toBe(true);
    expect(hasil.rapor.filter((e) => e.dinilai)).toHaveLength(2);
  });

  test("entri hari ini tidak diambil", async () => {
    const ambil = async () => {
      throw new Error("tidak boleh dipanggil");
    };
    const hasil = await perbaruiPenilaian([beli], ambil, new Date("2026-07-17T17:00:00+07:00"));
    expect(hasil.berubah).toBe(false);
  });
});
