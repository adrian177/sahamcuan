import type { Bar } from "@/lib/indicators";
import type { DataSaham } from "@/lib/screener";

// Bar buatan untuk test: high = close + rentang, low = close − rentang,
// open = close, tanggal berurutan harian mulai 2026-01-01.
export function buatBars(
  closes: number[],
  opsi: { volume?: number | number[]; rentang?: number; akhir?: string } = {},
): Bar[] {
  const rentang = opsi.rentang ?? 1;
  // akhir: tanggal bar terakhir (YYYY-MM-DD); default bar pertama 2026-01-01.
  const mulai = opsi.akhir
    ? Date.parse(`${opsi.akhir}T00:00:00Z`) - (closes.length - 1) * 86_400_000
    : Date.UTC(2026, 0, 1);
  return closes.map((close, i) => {
    const volume = Array.isArray(opsi.volume) ? opsi.volume[i] : (opsi.volume ?? 1_000_000);
    const waktu = Math.floor((mulai + i * 86_400_000) / 1000);
    return {
      tanggal: new Date(mulai + i * 86_400_000).toISOString().slice(0, 10),
      waktu,
      open: close,
      high: close + rentang,
      low: close - rentang,
      close,
      volume,
    };
  });
}

// Saham sehat: tren naik, volume besar, bar terakhir ditutup dekat high
// (posisi = posisi penutupan 0..1). Lolos semua aturan saringan.
export function sahamSehat(kode: string, posisi = 1, tanggalAkhir?: string): DataSaham {
  const closes = Array.from({ length: 30 }, (_, i) => 1000 + 5 * i);
  const vol = [...Array(29).fill(30_000_000), 60_000_000];
  const bars = buatBars(closes, { volume: vol, akhir: tanggalAkhir });
  const akhir = bars[bars.length - 1];
  akhir.low = akhir.close - 10 * posisi;
  akhir.high = akhir.close + 10 * (1 - posisi);
  return { kode, nama: `PT ${kode}`, bars };
}

// Saham tren turun: gugur di aturan MA20.
export function sahamTurun(kode: string, akhir?: string): DataSaham {
  const closes = Array.from({ length: 30 }, (_, i) => 2000 - 10 * i);
  return { kode, nama: `PT ${kode}`, bars: buatBars(closes, { volume: 30_000_000, akhir }) };
}
