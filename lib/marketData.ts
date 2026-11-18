// Klien data harian Yahoo Finance (gratis, tertunda ±10–15 menit).
import type { Bar } from "@/lib/indicators";
import type { DataSaham } from "@/lib/screener";
import { tanggalWIB } from "@/lib/marketHours";

const URL_DASAR = "https://query1.finance.yahoo.com/v8/finance/chart/";
const TIMEOUT_MS = 10_000;

type Kuotasi = {
  open: (number | null)[];
  high: (number | null)[];
  low: (number | null)[];
  close: (number | null)[];
  volume: (number | null)[];
};

export function parseChartYahoo(json: unknown): { nama: string; bars: Bar[]; waktuPasar?: number } {
  const hasil = (json as { chart?: { result?: unknown[] | null } })?.chart?.result?.[0] as
    | { meta?: Record<string, unknown>; timestamp?: number[]; indicators?: { quote?: Kuotasi[] } }
    | undefined;
  const q = hasil?.indicators?.quote?.[0];
  if (!hasil || !Array.isArray(hasil.timestamp) || !q) {
    throw new Error("Bentuk respons Yahoo tidak dikenali");
  }
  const meta = hasil.meta ?? {};
  const nama = String(meta.longName ?? meta.shortName ?? meta.symbol ?? "");

  const bars: Bar[] = [];
  hasil.timestamp.forEach((waktu, i) => {
    const [open, high, low, close, volume] = [q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i]];
    if ([open, high, low, close, volume].some((v) => v == null)) return;
    // Hari tanpa transaksi kadang berisi 0 untuk OHLC — merusak ATR & perubahan harga.
    if ([open, high, low, close].some((v) => v! <= 0)) return;
    const tanggal = tanggalWIB(new Date(waktu * 1000));
    // Yahoo kadang mengirim dua bar untuk hari berjalan: simpan yang terakhir.
    if (bars.length > 0 && bars[bars.length - 1].tanggal === tanggal) bars.pop();
    bars.push({
      tanggal,
      waktu,
      open: open!,
      high: high!,
      low: low!,
      close: close!,
      volume: volume!,
    });
  });
  // Yahoo memberi stempel waktu bar harian di awal sesi (09:00 WIB);
  // waktu harga terakhir yang sebenarnya ada di meta.regularMarketTime.
  const waktuPasar = typeof meta.regularMarketTime === "number" ? meta.regularMarketTime : undefined;
  return { nama, bars, waktuPasar };
}

function simbol(kode: string): string {
  return kode.startsWith("^") ? kode : `${kode}.JK`;
}

async function sekaliAmbil(kode: string, fetchFn: typeof fetch): Promise<DataSaham> {
  const url = `${URL_DASAR}${encodeURIComponent(simbol(kode))}?range=6mo&interval=1d`;
  const res = await fetchFn(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status} untuk ${kode}`);
  const { nama, bars, waktuPasar } = parseChartYahoo(await res.json());
  return { kode, nama, bars, waktuPasar };
}

export async function ambilHarian(kode: string, fetchFn: typeof fetch = fetch): Promise<DataSaham> {
  try {
    return await sekaliAmbil(kode, fetchFn);
  } catch {
    return await sekaliAmbil(kode, fetchFn); // satu retry
  }
}

export async function ambilBanyak(
  kode: readonly string[],
  opsi: { konkurensi?: number; fetchFn?: typeof fetch } = {},
): Promise<{ berhasil: DataSaham[]; gagal: string[] }> {
  const konkurensi = opsi.konkurensi ?? 8;
  const fetchFn = opsi.fetchFn ?? fetch;
  const hasil: (DataSaham | null)[] = new Array(kode.length).fill(null);
  let berikut = 0;

  async function pekerja() {
    while (berikut < kode.length) {
      const i = berikut++;
      try {
        hasil[i] = await ambilHarian(kode[i], fetchFn);
      } catch (e) {
        console.error(`Gagal mengambil data ${kode[i]}:`, e);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(konkurensi, kode.length) }, pekerja));

  return {
    berhasil: hasil.filter((d): d is DataSaham => d !== null),
    gagal: kode.filter((_, i) => hasil[i] === null),
  };
}
