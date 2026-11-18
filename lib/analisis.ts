// Alur analisis "data dulu, AI belakangan":
// Yahoo (data harian) → saringan teknikal → Gemini (berita) → gabung → rapor.
import { ambilBanyak, ambilHarian } from "@/lib/marketData";
import { UNIVERSE } from "@/lib/universe";
import { saring, type DataSaham, type Kandidat } from "@/lib/screener";
import { hitungIndikator, type Indikator } from "@/lib/indicators";
import { levelTrading, skorTotal } from "@/lib/trading";
import { mintaKeputusan } from "@/lib/gemini";
import { skenario, formatWIB, menitWIB, tanggalWIB } from "@/lib/marketHours";

const MENIT_BUKA = 9 * 60;
import { catatHasilKeRapor } from "@/lib/raporStore";
import type { HasilAnalisis, KeputusanGemini, SahamHasil } from "@/lib/schema";

export class GalatDataHarga extends Error {
  constructor(pesan: string) {
    super(pesan);
    this.name = "GalatDataHarga";
  }
}

export type DepsAnalisis = {
  ambil: (kode: readonly string[]) => Promise<{ berhasil: DataSaham[]; gagal: string[] }>;
  ambilIhsg: () => Promise<DataSaham | null>;
  putuskan: (kandidat: Kandidat[], now: Date) => Promise<KeputusanGemini>;
  catatRapor: (h: HasilAnalisis, kandidat: Kandidat[], ihsg: DataSaham | null) => Promise<void>;
  now: () => Date;
};

const depsBawaan: DepsAnalisis = {
  ambil: (kode) => ambilBanyak(kode),
  ambilIhsg: async () => {
    try {
      return await ambilHarian("^JKSE");
    } catch (e) {
      console.error("Gagal mengambil data IHSG:", e);
      return null;
    }
  },
  putuskan: mintaKeputusan,
  catatRapor: catatHasilKeRapor,
  now: () => new Date(),
};

function ringkasIhsg(ihsg: Indikator | null): HasilAnalisis["kondisiPasar"]["ihsg"] {
  return ihsg ? { close: ihsg.close, perubahanHariIni: ihsg.perubahanHariIni } : null;
}

export function gabungkanHasil(a: {
  now: Date;
  kandidat: Kandidat[];
  keputusan: KeputusanGemini;
  ihsg: Indikator | null;
}): HasilAnalisis {
  const { now, kandidat, keputusan, ihsg } = a;
  const perKode = new Map(kandidat.map((k) => [k.kode, k]));
  const dipilih = new Set(keputusan.pilihan.map((p) => p.kode));
  const alasanTolak = new Map(keputusan.ditolak.map((d) => [d.kode, d.alasan]));

  const saham: SahamHasil[] = keputusan.pilihan
    .filter((p) => perKode.has(p.kode))
    .map((p) => {
      const k = perKode.get(p.kode)!;
      const ind = k.indikator;
      return {
        kode: k.kode,
        nama: k.nama,
        hargaTerkini: ind.close,
        waktuHarga: formatWIB(new Date(k.waktuBar * 1000)),
        skor: { total: skorTotal(k.skorTeknikal, p.skorBerita), teknikal: k.skorTeknikal, berita: p.skorBerita },
        teknikal: {
          perubahanHariIni: ind.perubahanHariIni,
          posisiPenutupan: ind.posisiPenutupan,
          rasioVolume: ind.rasioVolume,
          ma20: ind.ma20,
        },
        alasan: p.alasan,
        trading: levelTrading(ind.close, ind.atr14),
        risiko: p.risiko,
      };
    })
    .sort((x, y) => y.skor.total - x.skor.total);

  const kandidatGugur = kandidat
    .filter((k) => !dipilih.has(k.kode))
    .map((k) => ({
      kode: k.kode,
      alasanGugur: alasanTolak.get(k.kode) ?? "Tidak dipilih setelah pemeriksaan berita",
    }));

  return {
    dibuatPada: formatWIB(now),
    skenario: skenario(now),
    masukRapor: skenario(now) === "penutupan-hari-ini",
    kondisiPasar: { ...keputusan.kondisiPasar, ihsg: ringkasIhsg(ihsg) },
    saham,
    kandidatGugur,
    catatan: keputusan.catatan,
  };
}

export async function analisisSaham(depsSebagian: Partial<DepsAnalisis> = {}): Promise<HasilAnalisis> {
  const deps = { ...depsBawaan, ...depsSebagian };
  const now = deps.now();

  const [data, ihsgData] = await Promise.all([deps.ambil(UNIVERSE), deps.ambilIhsg()]);
  const total = data.berhasil.length + data.gagal.length;
  if (total === 0 || data.berhasil.length / total < 0.5) {
    throw new GalatDataHarga(`Data harga hanya berhasil ${data.berhasil.length} dari ${total} saham`);
  }
  const ihsg = ihsgData ? hitungIndikator(ihsgData.bars) : null;

  const { lolos } = saring(data.berhasil);

  let hasil: HasilAnalisis;
  if (lolos.length === 0) {
    hasil = gabungkanHasil({
      now,
      kandidat: [],
      keputusan: {
        kondisiPasar: { arahIhsg: "-", support: "-", resistance: "-", netAsing: "-", sentimenGlobal: "-" },
        pilihan: [],
        ditolak: [],
        catatan: "Tidak ada saham yang lolos saringan teknikal hari ini",
      },
      ihsg,
    });
  } else {
    const keputusan = await deps.putuskan(lolos, now);
    hasil = gabungkanHasil({ now, kandidat: lolos, keputusan, ihsg });
  }

  // Rapor hanya untuk run di jam bursa hari ini, dengan data bertanggal hari
  // ini. Run pagi sebelum 09:00 atau di hari libur bursa (bar terbaru =
  // kemarin) tidak boleh menimpa catatan hari bursa sebelumnya.
  const tanggalTerbaru = data.berhasil.reduce((t, d) => {
    const tg = d.bars.at(-1)?.tanggal ?? "";
    return tg > t ? tg : t;
  }, "");
  hasil.masukRapor =
    hasil.masukRapor && menitWIB(now) >= MENIT_BUKA && tanggalTerbaru === tanggalWIB(now);

  if (hasil.masukRapor) {
    await deps.catatRapor(hasil, lolos, ihsgData);
  }
  return hasil;
}
