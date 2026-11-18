import { describe, expect, test } from "vitest";
import { HasilAnalisisSchema, KeputusanGeminiSchema, ekstrakJson } from "@/lib/schema";

const kondisiPasar = {
  arahIhsg: "Menguat 0,4% ke 7.850",
  support: "7.800",
  resistance: "7.900",
  netAsing: "Net buy Rp 350 miliar",
  sentimenGlobal: "Bursa Asia mayoritas hijau",
};

const pilihanContoh = {
  kode: "BBRI",
  skorBerita: 70,
  alasan: [{ poin: "Buyback Rp 3 T diumumkan", sumber: "CNBC Indonesia", tanggal: "19 Jul 2026" }],
  risiko: ["Tekanan jual asing jika rupiah melemah"],
};

const keputusanContoh = { kondisiPasar, pilihan: [pilihanContoh] };

describe("KeputusanGeminiSchema", () => {
  test("valid diterima, ditolak default []", () => {
    expect(KeputusanGeminiSchema.parse(keputusanContoh).ditolak).toEqual([]);
  });
  test("nol pilihan diterima", () => {
    expect(KeputusanGeminiSchema.parse({ ...keputusanContoh, pilihan: [] }).pilihan).toHaveLength(0);
  });
  test("skorBerita di luar 0..100 ditolak", () => {
    const rusak = { ...keputusanContoh, pilihan: [{ ...pilihanContoh, skorBerita: 120 }] };
    expect(() => KeputusanGeminiSchema.parse(rusak)).toThrow();
  });
  test("lebih dari 3 pilihan tetap diterima (dipotong oleh saringPilihan, panggilan tidak gagal)", () => {
    expect(KeputusanGeminiSchema.parse({ ...keputusanContoh, pilihan: Array(4).fill(pilihanContoh) }).pilihan).toHaveLength(4);
  });
  test("alasan lebih dari 4 dipotong ke 4, risiko kosong diterima", () => {
    const banyak = { ...pilihanContoh, alasan: Array(6).fill(pilihanContoh.alasan[0]), risiko: [] };
    const k = KeputusanGeminiSchema.parse({ ...keputusanContoh, pilihan: [banyak] });
    expect(k.pilihan[0].alasan).toHaveLength(4);
    expect(k.pilihan[0].risiko).toEqual([]);
  });
});

const sahamContoh = {
  kode: "BBRI",
  nama: "Bank Rakyat Indonesia",
  hargaTerkini: 5200,
  waktuHarga: "Senin, 20 Jul 2026 15.30 WIB",
  skor: { total: 74, teknikal: 76, berita: 70 },
  teknikal: { perubahanHariIni: 1.2, posisiPenutupan: 0.85, rasioVolume: 1.6, ma20: 5050 },
  alasan: pilihanContoh.alasan,
  trading: { entry: 5200, target: 5275, cutloss: 5125 },
  risiko: pilihanContoh.risiko,
};

const hasilContoh = {
  dibuatPada: "Senin, 20 Jul 2026 15.32 WIB",
  skenario: "penutupan-hari-ini",
  masukRapor: true,
  kondisiPasar: { ...kondisiPasar, ihsg: { close: 7850, perubahanHariIni: 0.4 } },
  saham: [sahamContoh],
};

describe("HasilAnalisisSchema", () => {
  test("menerima payload valid, kandidatGugur default []", () => {
    expect(HasilAnalisisSchema.parse(hasilContoh).kandidatGugur).toEqual([]);
  });
  test("ihsg boleh null", () => {
    const h = { ...hasilContoh, kondisiPasar: { ...kondisiPasar, ihsg: null } };
    expect(() => HasilAnalisisSchema.parse(h)).not.toThrow();
  });
  test("harga harus angka", () => {
    const h = { ...hasilContoh, saham: [{ ...sahamContoh, hargaTerkini: "5.200" }] };
    expect(() => HasilAnalisisSchema.parse(h)).toThrow();
  });
  test("menolak lebih dari 3 saham", () => {
    expect(() => HasilAnalisisSchema.parse({ ...hasilContoh, saham: Array(4).fill(sahamContoh) })).toThrow();
  });
  test("menolak skenario tak dikenal", () => {
    expect(() => HasilAnalisisSchema.parse({ ...hasilContoh, skenario: "lusa" })).toThrow();
  });
});

describe("ekstrakJson", () => {
  test("JSON polos", () => {
    expect(ekstrakJson('{"a":1}')).toEqual({ a: 1 });
  });
  test("JSON dalam pagar ```json", () => {
    expect(ekstrakJson('Berikut hasilnya:\n```json\n{"a":1}\n```\nSelesai.')).toEqual({ a: 1 });
  });
  test("JSON di tengah teks bebas", () => {
    expect(ekstrakJson('Analisis selesai. {"a":{"b":2}} Demikian.')).toEqual({ a: { b: 2 } });
  });
  test("tanpa JSON → melempar error", () => {
    expect(() => ekstrakJson("tidak ada data")).toThrow("Tidak ada JSON pada respons");
  });
});
