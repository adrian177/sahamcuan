import type { Bar } from "@/lib/indicators";

// Bar buatan untuk test: high = close + rentang, low = close − rentang,
// open = close, tanggal berurutan harian mulai 2026-01-01.
export function buatBars(
  closes: number[],
  opsi: { volume?: number | number[]; rentang?: number } = {},
): Bar[] {
  const rentang = opsi.rentang ?? 1;
  const mulai = Date.UTC(2026, 0, 1);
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
