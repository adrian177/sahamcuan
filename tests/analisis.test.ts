import { describe, expect, test, vi } from "vitest";
import { analisisSaham, GalatDataHarga, type DepsAnalisis } from "@/lib/analisis";
import type { DataSaham } from "@/lib/screener";
import type { KeputusanGemini } from "@/lib/schema";
import { buatBars, sahamSehat, sahamTurun } from "./helpers/bars";

const SENIN_1530 = new Date("2026-07-20T15:30:00+07:00");

function keputusan(pilih: string[]): KeputusanGemini {
  return {
    kondisiPasar: { arahIhsg: "Menguat", support: "7.800", resistance: "7.900", netAsing: "Net buy", sentimenGlobal: "Positif" },
    pilihan: pilih.map((kode) => ({
      kode,
      skorBerita: 70,
      alasan: [{ poin: "Katalis", sumber: "Kontan", tanggal: "20 Jul 2026" }],
      risiko: ["Risiko pasar"],
    })),
    ditolak: [],
  };
}

function depsPalsu(o: {
  pilih?: string[];
  semuaTurun?: boolean;
  persenGagal?: number;
  putuskan?: DepsAnalisis["putuskan"];
  catatRapor?: DepsAnalisis["catatRapor"];
  now?: Date;
  akhir?: string;
} = {}): Partial<DepsAnalisis> {
  const akhir = o.akhir ?? "2026-07-20";
  const data: DataSaham[] = o.semuaTurun
    ? [sahamTurun("AAAA", akhir), sahamTurun("BBBB", akhir), sahamTurun("CCCC", akhir)]
    : [sahamSehat("AAAA", 1, akhir), sahamSehat("BBBB", 0.8, akhir), sahamTurun("CCCC", akhir)];
  const jumlahGagal = o.persenGagal ? Math.round((data.length * o.persenGagal) / (1 - o.persenGagal)) : 0;
  return {
    ambil: async () => ({ berhasil: data, gagal: Array.from({ length: jumlahGagal }, (_, i) => `GGL${i}`) }),
    ambilIhsg: async () => ({ kode: "^JKSE", nama: "IHSG", bars: buatBars(Array.from({ length: 30 }, (_, i) => 7000 + i), { akhir }) }),
    putuskan: o.putuskan ?? (async () => keputusan(o.pilih ?? ["AAAA"])),
    catatRapor: o.catatRapor ?? (async () => {}),
    now: () => o.now ?? SENIN_1530,
  };
}

const closeTerakhir = sahamSehat("AAAA").bars.at(-1)!.close;

describe("analisisSaham", () => {
  test("alur penuh: hanya kode pilihan Gemini, harga dan level dari kode", async () => {
    const h = await analisisSaham(depsPalsu({ pilih: ["AAAA"] }));
    expect(h.saham.map((s) => s.kode)).toEqual(["AAAA"]);
    expect(h.saham[0].hargaTerkini).toBe(closeTerakhir);
    expect(h.saham[0].trading.entry).toBe(closeTerakhir);
    expect(h.saham[0].trading.target).toBeGreaterThan(closeTerakhir);
    expect(h.saham[0].skor.berita).toBe(70);
    expect(h.kandidatGugur.map((k) => k.kode)).toContain("BBBB");
    expect(h.kondisiPasar.ihsg?.close).toBe(7029);
    expect(h.masukRapor).toBe(true);
  });

  test("urut skor total menurun", async () => {
    const h = await analisisSaham(depsPalsu({ pilih: ["BBBB", "AAAA"] }));
    expect(h.saham.map((s) => s.kode)).toEqual(["AAAA", "BBBB"]);
  });

  test("tidak ada yang lolos saringan → Gemini tidak dipanggil", async () => {
    const putuskan = vi.fn();
    const h = await analisisSaham(depsPalsu({ semuaTurun: true, putuskan }));
    expect(putuskan).not.toHaveBeenCalled();
    expect(h.saham).toEqual([]);
    expect(h.catatan).toMatch(/saringan teknikal/);
  });

  test("< 50% data berhasil → GalatDataHarga", async () => {
    await expect(analisisSaham(depsPalsu({ persenGagal: 0.6 }))).rejects.toBeInstanceOf(GalatDataHarga);
  });

  test("IHSG gagal diambil → ihsg null, analisis tetap jalan", async () => {
    const deps = { ...depsPalsu(), ambilIhsg: async () => null };
    const h = await analisisSaham(deps);
    expect(h.kondisiPasar.ihsg).toBeNull();
    expect(h.saham).toHaveLength(1);
  });

  test("run hari Sabtu → masukRapor false, catatRapor tidak dipanggil", async () => {
    const catatRapor = vi.fn();
    const h = await analisisSaham(depsPalsu({ now: new Date("2026-07-25T15:30:00+07:00"), catatRapor }));
    expect(h.masukRapor).toBe(false);
    expect(catatRapor).not.toHaveBeenCalled();
  });

  test("run Selasa 07:30 dengan bar terakhir Senin → tidak masuk rapor", async () => {
    const catatRapor = vi.fn(async () => {});
    const h = await analisisSaham(depsPalsu({ now: new Date("2026-07-21T07:30:00+07:00"), catatRapor }));
    expect(h.masukRapor).toBe(false);
    expect(catatRapor).not.toHaveBeenCalled();
  });

  test("hari kerja jam bursa tapi bar terbaru kemarin (libur bursa) → tidak masuk rapor", async () => {
    const catatRapor = vi.fn(async () => {});
    const h = await analisisSaham(depsPalsu({ now: new Date("2026-07-21T15:30:00+07:00"), catatRapor }));
    expect(h.masukRapor).toBe(false);
    expect(catatRapor).not.toHaveBeenCalled();
  });

  test("run Senin 15:30 → catatRapor dipanggil sekali", async () => {
    const catatRapor = vi.fn(async () => {});
    await analisisSaham(depsPalsu({ catatRapor }));
    expect(catatRapor).toHaveBeenCalledTimes(1);
  });
});
