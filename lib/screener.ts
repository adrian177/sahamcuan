// Saringan teknikal: saham dengan tren turun tidak pernah sampai ke AI.
import { hitungIndikator, type Bar, type Indikator } from "@/lib/indicators";
import { tanggalWIB } from "@/lib/marketHours";

// Ambang awal — disetel ulang setelah rapor akurasi terkumpul.
export const AMBANG = {
  perubahanHariIniMin: -1, // %
  perubahanHariIniMaks: 7, // %
  perubahan3HariMin: -5, // %
  posisiPenutupanMin: 0.6,
  rasioVolumeMin: 1.0,
  nilaiTransaksiMin: 20_000_000_000, // Rp per hari (rata-rata 20 hari)
} as const;

export type DataSaham = { kode: string; nama: string; bars: Bar[]; waktuPasar?: number };

export type Kandidat = {
  kode: string;
  nama: string;
  indikator: Indikator;
  skorTeknikal: number;
  waktuBar: number;
  tanggalBar: string;
};

export function alasanGugurTeknikal(ind: Indikator): string | null {
  if (ind.close <= ind.ma20) return "Harga di bawah MA20";
  if (ind.ma20 <= ind.ma20_5hariLalu) return "MA20 sedang turun";
  if (ind.perubahanHariIni < AMBANG.perubahanHariIniMin) return "Harga hari ini turun lebih dari 1%";
  if (ind.perubahanHariIni > AMBANG.perubahanHariIniMaks) return "Sudah naik lebih dari 7% hari ini (rawan dekat ARA)";
  if (ind.perubahan3Hari <= AMBANG.perubahan3HariMin) return "Turun lebih dari 5% dalam 3 hari";
  if (ind.posisiPenutupan < AMBANG.posisiPenutupanMin) return "Posisi penutupan lemah (jauh dari harga tertinggi)";
  if (ind.rasioVolume < AMBANG.rasioVolumeMin) return "Volume di bawah rata-rata 20 hari";
  if (ind.nilaiTransaksiRata20 < AMBANG.nilaiTransaksiMin) return "Kurang likuid (nilai transaksi < Rp 20 miliar/hari)";
  return null;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function skorTeknikal(ind: Indikator): number {
  const kPos = clamp((ind.posisiPenutupan - 0.6) / 0.4);
  const kVol = clamp((Math.min(ind.rasioVolume, 3) - 1) / 2);
  const jarak = (ind.close / ind.ma20 - 1) * 100;
  const kJarak = jarak >= 0 && jarak <= 5 ? 1 : clamp(1 - (jarak - 5) / 10);
  const kMiring = clamp(((ind.ma20 / ind.ma20_5hariLalu - 1) * 100) / 3);
  return Math.round(100 * (0.35 * kPos + 0.25 * kVol + 0.25 * kJarak + 0.15 * kMiring));
}

export function saring(
  data: DataSaham[],
  n = 10,
): { lolos: Kandidat[]; gugur: { kode: string; alasan: string }[] } {
  const lolos: Kandidat[] = [];
  const gugur: { kode: string; alasan: string }[] = [];
  // Tanggal bar terbaru di seluruh batch; saham tanpa bar di tanggal itu
  // (suspensi / data basi) tidak boleh dinilai seolah datanya hari ini.
  const tanggalTerbaru = data.reduce((t, d) => {
    const tg = d.bars.at(-1)?.tanggal ?? "";
    return tg > t ? tg : t;
  }, "");

  for (const d of data) {
    const ind = hitungIndikator(d.bars);
    if (!ind) {
      gugur.push({ kode: d.kode, alasan: "Data harga kurang" });
      continue;
    }
    if (d.bars[d.bars.length - 1].tanggal !== tanggalTerbaru) {
      gugur.push({ kode: d.kode, alasan: "Data harga hari ini belum tersedia" });
      continue;
    }
    const alasan = alasanGugurTeknikal(ind);
    if (alasan) {
      gugur.push({ kode: d.kode, alasan });
      continue;
    }
    const akhir = d.bars[d.bars.length - 1];
    lolos.push({
      kode: d.kode,
      nama: d.nama,
      indikator: ind,
      skorTeknikal: skorTeknikal(ind),
      waktuBar:
        d.waktuPasar !== undefined && tanggalWIB(new Date(d.waktuPasar * 1000)) === akhir.tanggal
          ? d.waktuPasar
          : akhir.waktu,
      tanggalBar: akhir.tanggal,
    });
  }

  lolos.sort((a, b) => b.skorTeknikal - a.skorTeknikal);
  return { lolos: lolos.slice(0, n), gugur };
}
