import { describe, expect, test } from "vitest";
import { buatPromptPengguna, saringPilihan } from "@/lib/gemini";
import type { Kandidat } from "@/lib/screener";
import type { KeputusanGemini } from "@/lib/schema";

function kand(kode: string): Kandidat {
  return {
    kode,
    nama: `PT ${kode}`,
    indikator: {
      close: 1000,
      perubahanHariIni: 1.2,
      ma20: 980,
      ma20_5hariLalu: 960,
      posisiPenutupan: 0.8,
      rasioVolume: 1.5,
      nilaiTransaksiRata20: 50e9,
      atr14: 30,
      perubahan3Hari: 2,
    },
    skorTeknikal: 75,
    waktuBar: 1784538000,
    tanggalBar: "2026-07-20",
  };
}

function denganKode(kode: string[]): KeputusanGemini {
  return {
    kondisiPasar: { arahIhsg: "-", support: "-", resistance: "-", netAsing: "-", sentimenGlobal: "-" },
    pilihan: kode.map((k) => ({
      kode: k,
      skorBerita: 60,
      alasan: [{ poin: "x", sumber: "Kontan", tanggal: "20 Jul 2026" }],
      risiko: ["y"],
    })),
    ditolak: [],
  };
}

describe("buatPromptPengguna", () => {
  test("memuat skenario, WIB, dan setiap kode kandidat", () => {
    const p = buatPromptPengguna(new Date("2026-07-20T15:30:00+07:00"), [kand("BBCA"), kand("TLKM")]);
    expect(p).toContain("penutupan-hari-ini");
    expect(p).toContain("WIB");
    expect(p).toContain("BBCA");
    expect(p).toContain("TLKM");
  });
  test("akhir pekan → skenario pembukaan besok", () => {
    const p = buatPromptPengguna(new Date("2026-07-19T10:00:00+07:00"), [kand("BBCA")]);
    expect(p).toContain("pembukaan-besok");
  });
});

describe("saringPilihan", () => {
  test("normalisasi, buang di luar daftar, buang duplikat", () => {
    const k = saringPilihan(denganKode(["bbca", "BBCA.JK", "GOTO", " tlkm "]), ["BBCA", "TLKM"]);
    expect(k.pilihan.map((p) => p.kode)).toEqual(["BBCA", "TLKM"]);
  });
});
