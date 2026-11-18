// Rapor akurasi strategi "beli di penutupan → jual besok". Fungsi murni,
// kecuali perbaruiPenilaian yang mengambil data lewat fungsi yang disuntikkan.
import type { Bar } from "@/lib/indicators";
import type { DataSaham, Kandidat } from "@/lib/screener";
import type { HasilAnalisis } from "@/lib/schema";
import { levelTrading } from "@/lib/trading";
import { menitWIB, tanggalWIB } from "@/lib/marketHours";

export type EntriRapor = {
  tanggal: string; // tanggal bar saat beli (YYYY-MM-DD WIB)
  kode: string;
  jenis: "pick" | "kandidat" | "ihsg";
  hargaBeli: number;
  target: number | null;
  skorTotal: number | null;
  skorTeknikal: number | null;
  dinilai: boolean;
  tanggalBesok?: string;
  closeBesok?: number;
  highBesok?: number;
  returnPersen?: number;
  naik?: boolean;
  // true bila saham tidak punya bar di hari bursa berikutnya (mis. suspensi):
  // tetap tercatat, tapi tidak masuk persen naik / rata-rata return.
  tidakTernilai?: boolean;
};

export type RingkasanKelompok = { dinilai: number; persenNaik: number | null; rataReturn: number | null };

export type RingkasanRapor = {
  pick: RingkasanKelompok & { persenSentuhTarget: number | null; tidakTernilai: number };
  kandidat: RingkasanKelompok;
  ihsg: RingkasanKelompok;
  terakhir: EntriRapor[];
};

// Bar harian dianggap final jam 17:00 WIB: post-trading selesai 16:15 dan
// data Yahoo tertunda ±10–15 menit, jadi beri jarak aman.
const MENIT_FINAL = 17 * 60;

const KODE_KALENDER = "^JKSE";

export function entriDariHasil(h: HasilAnalisis, kandidat: Kandidat[], ihsg: DataSaham | null): EntriRapor[] {
  const perKode = new Map(kandidat.map((k) => [k.kode, k]));
  const kodePick = new Set(h.saham.map((s) => s.kode));
  const entri: EntriRapor[] = [];

  for (const s of h.saham) {
    const k = perKode.get(s.kode);
    if (!k) continue;
    entri.push({
      tanggal: k.tanggalBar,
      kode: s.kode,
      jenis: "pick",
      hargaBeli: s.hargaTerkini,
      target: s.trading.target,
      skorTotal: s.skor.total,
      skorTeknikal: s.skor.teknikal,
      dinilai: false,
    });
  }

  for (const k of kandidat) {
    if (kodePick.has(k.kode)) continue;
    entri.push({
      tanggal: k.tanggalBar,
      kode: k.kode,
      jenis: "kandidat",
      hargaBeli: k.indikator.close,
      target: levelTrading(k.indikator.close, k.indikator.atr14).target,
      skorTotal: null,
      skorTeknikal: k.skorTeknikal,
      dinilai: false,
    });
  }

  const akhirIhsg = ihsg?.bars.at(-1);
  if (ihsg && akhirIhsg) {
    entri.push({
      tanggal: akhirIhsg.tanggal,
      kode: ihsg.kode,
      jenis: "ihsg",
      hargaBeli: akhirIhsg.close,
      target: null,
      skorTotal: null,
      skorTeknikal: null,
      dinilai: false,
    });
  }
  return entri;
}

export function catatRun(rapor: EntriRapor[], baru: EntriRapor[]): EntriRapor[] {
  if (baru.length === 0) return rapor;
  const tanggal = new Set(baru.map((e) => e.tanggal));
  return [...rapor.filter((e) => !tanggal.has(e.tanggal)), ...baru];
}

/**
 * `kalender` = tanggal hari bursa (dari bar IHSG). Bila ada, "besok" adalah hari
 * bursa berikutnya; saham tanpa bar di tanggal itu ditandai tidakTernilai.
 */
export function nilaiEntri(e: EntriRapor, bars: Bar[], now: Date, kalender?: string[]): EntriRapor {
  const tanggalBesok = kalender
    ? kalender.find((t) => t > e.tanggal)
    : bars.find((b) => b.tanggal > e.tanggal)?.tanggal;
  if (!tanggalBesok) return e;
  const hariIni = tanggalWIB(now);
  const final = tanggalBesok < hariIni || (tanggalBesok === hariIni && menitWIB(now) >= MENIT_FINAL);
  if (!final) return e;
  const besok = bars.find((b) => b.tanggal === tanggalBesok);
  if (!besok) return { ...e, dinilai: true, tidakTernilai: true, tanggalBesok };
  return {
    ...e,
    dinilai: true,
    tanggalBesok: besok.tanggal,
    closeBesok: besok.close,
    highBesok: besok.high,
    returnPersen: (besok.close / e.hargaBeli - 1) * 100,
    naik: besok.close > e.hargaBeli,
  };
}

function ringkasKelompok(r: EntriRapor[]): RingkasanKelompok {
  const d = r.filter((e) => e.dinilai && !e.tidakTernilai);
  if (d.length === 0) return { dinilai: 0, persenNaik: null, rataReturn: null };
  return {
    dinilai: d.length,
    persenNaik: (d.filter((e) => e.naik).length / d.length) * 100,
    rataReturn: d.reduce((a, e) => a + (e.returnPersen ?? 0), 0) / d.length,
  };
}

export function ringkasRapor(r: EntriRapor[]): RingkasanRapor {
  const pick = r.filter((e) => e.jenis === "pick");
  const pickDinilai = pick.filter((e) => e.dinilai && !e.tidakTernilai);
  // Pembanding IHSG hanya pada hari-hari yang sama dengan pick yang dinilai.
  const tanggalPick = new Set(pickDinilai.map((e) => e.tanggal));
  const sentuh = pickDinilai.filter((e) => e.target != null && (e.highBesok ?? 0) >= e.target);
  return {
    pick: {
      ...ringkasKelompok(pick),
      persenSentuhTarget: pickDinilai.length === 0 ? null : (sentuh.length / pickDinilai.length) * 100,
      tidakTernilai: pick.filter((e) => e.tidakTernilai).length,
    },
    kandidat: ringkasKelompok(r.filter((e) => e.jenis === "kandidat")),
    ihsg: ringkasKelompok(r.filter((e) => e.jenis === "ihsg" && tanggalPick.has(e.tanggal))),
    terakhir: [...pick].sort((a, b) => b.tanggal.localeCompare(a.tanggal)).slice(0, 20),
  };
}

export async function perbaruiPenilaian(
  r: EntriRapor[],
  ambil: (kode: string) => Promise<DataSaham>,
  now: Date,
): Promise<{ rapor: EntriRapor[]; berubah: boolean }> {
  const hariIni = tanggalWIB(now);
  const perlu = (e: EntriRapor) => !e.dinilai && e.tanggal < hariIni;
  const kode = [...new Set(r.filter(perlu).map((e) => e.kode))];

  const barsPerKode = new Map<string, Bar[]>();
  let kalender: string[] | undefined;
  if (kode.length > 0) {
    try {
      const ihsg = await ambil(KODE_KALENDER);
      barsPerKode.set(KODE_KALENDER, ihsg.bars);
      kalender = ihsg.bars.map((b) => b.tanggal);
    } catch (e) {
      console.error("Rapor: kalender bursa (IHSG) tidak tersedia:", e);
    }
  }
  for (const k of kode) {
    if (barsPerKode.has(k)) continue;
    try {
      barsPerKode.set(k, (await ambil(k)).bars);
    } catch (e) {
      console.error(`Rapor: gagal mengambil data ${k}:`, e);
    }
  }

  let berubah = false;
  const rapor = r.map((e) => {
    const bars = barsPerKode.get(e.kode);
    if (!perlu(e) || !bars) return e;
    const baru = nilaiEntri(e, bars, now, kalender);
    if (baru !== e) berubah = true;
    return baru;
  });
  return { rapor, berubah };
}
