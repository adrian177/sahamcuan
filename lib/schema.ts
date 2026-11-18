import { z } from "zod";

const Skor100 = z.number().min(0).max(100);

const Alasan = z.object({
  poin: z.string().min(1),
  sumber: z.string().min(1),
  tanggal: z.string().min(1),
});

const KondisiPasar = z.object({
  arahIhsg: z.string().min(1),
  support: z.string().min(1),
  resistance: z.string().min(1),
  netAsing: z.string().min(1),
  sentimenGlobal: z.string().min(1),
});

// Yang dikembalikan Gemini: hanya penilaian berita. Tanpa harga atau level trading.
export const KeputusanGeminiSchema = z.object({
  kondisiPasar: KondisiPasar,
  pilihan: z
    .array(
      z.object({
        kode: z.string().min(1),
        skorBerita: Skor100,
        // Longgar: kelebihan dipotong, bukan menggagalkan panggilan Gemini berbayar.
        alasan: z
          .array(Alasan)
          .min(1)
          .transform((a) => a.slice(0, 4)),
        risiko: z.array(z.string().min(1)),
      }),
    ),
  // Jumlah pilihan dibatasi 3 oleh saringPilihan (lib/gemini.ts).
  ditolak: z.array(z.object({ kode: z.string().min(1), alasan: z.string().min(1) })).optional().default([]),
  catatan: z.string().optional(),
});

export type KeputusanGemini = z.infer<typeof KeputusanGeminiSchema>;

const SahamHasil = z.object({
  kode: z.string().min(2).max(6),
  nama: z.string().min(1),
  hargaTerkini: z.number(),
  waktuHarga: z.string().min(1),
  skor: z.object({ total: Skor100, teknikal: Skor100, berita: Skor100 }),
  teknikal: z.object({
    perubahanHariIni: z.number(),
    posisiPenutupan: z.number(),
    rasioVolume: z.number(),
    ma20: z.number(),
  }),
  alasan: z.array(Alasan),
  trading: z.object({ entry: z.number(), target: z.number(), cutloss: z.number() }),
  risiko: z.array(z.string().min(1)),
});

export type SahamHasil = z.infer<typeof SahamHasil>;

// Yang dikirim ke frontend: angka dari kode (data bursa), narasi dari Gemini.
export const HasilAnalisisSchema = z.object({
  dibuatPada: z.string().min(1),
  skenario: z.enum(["penutupan-hari-ini", "pembukaan-besok"]),
  masukRapor: z.boolean(),
  kondisiPasar: KondisiPasar.extend({
    ihsg: z.object({ close: z.number(), perubahanHariIni: z.number() }).nullable(),
  }),
  saham: z.array(SahamHasil).max(3),
  kandidatGugur: z.array(z.object({ kode: z.string().min(1), alasanGugur: z.string().min(1) })).optional().default([]),
  catatan: z.string().optional(),
});

export type HasilAnalisis = z.infer<typeof HasilAnalisisSchema>;

export function ekstrakJson(text: string): unknown {
  const pagar = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const sumber = pagar ? pagar[1] : text;
  const awal = sumber.indexOf("{");
  const akhir = sumber.lastIndexOf("}");
  if (awal === -1 || akhir <= awal) throw new Error("Tidak ada JSON pada respons");
  return JSON.parse(sumber.slice(awal, akhir + 1));
}
