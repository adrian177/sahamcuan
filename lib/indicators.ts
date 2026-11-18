// Indikator teknikal dari bar harian. Fungsi murni; bar terakhir = hari ini.

export type Bar = {
  tanggal: string; // YYYY-MM-DD (WIB)
  waktu: number; // unix detik
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Indikator = {
  close: number;
  perubahanHariIni: number; // %
  ma20: number;
  ma20_5hariLalu: number;
  posisiPenutupan: number; // 0..1
  rasioVolume: number;
  nilaiTransaksiRata20: number; // rupiah
  atr14: number;
  perubahan3Hari: number; // %
};

export const MIN_BAR = 25;

function rataRata(nilai: number[]): number {
  return nilai.length === 0 ? 0 : nilai.reduce((a, b) => a + b, 0) / nilai.length;
}

export function hitungIndikator(bars: Bar[]): Indikator | null {
  const n = bars.length;
  if (n < MIN_BAR) return null;

  const hariIni = bars[n - 1];
  const close = hariIni.close;
  const closes = bars.map((b) => b.close);

  const rentang = hariIni.high - hariIni.low;
  const rataVolumeSebelum = rataRata(bars.slice(n - 21, n - 1).map((b) => b.volume));

  const tr = bars.slice(n - 14).map((b, i) => {
    const sebelum = bars[n - 15 + i].close;
    return Math.max(b.high - b.low, Math.abs(b.high - sebelum), Math.abs(b.low - sebelum));
  });

  return {
    close,
    perubahanHariIni: (close / closes[n - 2] - 1) * 100,
    ma20: rataRata(closes.slice(n - 20)),
    ma20_5hariLalu: rataRata(closes.slice(n - 25, n - 5)),
    posisiPenutupan: rentang === 0 ? 0.5 : (close - hariIni.low) / rentang,
    rasioVolume: rataVolumeSebelum === 0 ? 0 : hariIni.volume / rataVolumeSebelum,
    nilaiTransaksiRata20: rataRata(bars.slice(n - 20).map((b) => b.close * b.volume)),
    atr14: rataRata(tr),
    perubahan3Hari: (close / closes[n - 4] - 1) * 100,
  };
}
