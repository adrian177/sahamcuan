// Penyimpanan rapor di file JSON lokal (server lokal satu pengguna).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { catatRun, entriDariHasil, type EntriRapor } from "@/lib/rapor";
import type { HasilAnalisis } from "@/lib/schema";
import type { DataSaham, Kandidat } from "@/lib/screener";

export function defaultPath(): string {
  return path.join(process.cwd(), "data", "rapor.json");
}

export async function bacaRapor(p: string = defaultPath()): Promise<EntriRapor[]> {
  let mentah: string;
  try {
    mentah = await readFile(p, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  try {
    const data = JSON.parse(mentah);
    if (!Array.isArray(data)) throw new Error("rapor bukan array");
    return data as EntriRapor[];
  } catch (e) {
    const cadangan = path.join(path.dirname(p), `rapor.rusak-${Date.now()}.json`);
    console.error(`Rapor rusak, dicadangkan ke ${cadangan}:`, e);
    try {
      await rename(p, cadangan);
    } catch (galat) {
      // Pembaca lain sudah memindahkannya lebih dulu.
      if ((galat as NodeJS.ErrnoException).code !== "ENOENT") throw galat;
    }
    return [];
  }
}

export async function tulisRapor(r: EntriRapor[], p: string = defaultPath()): Promise<void> {
  await mkdir(path.dirname(p), { recursive: true });
  const sementara = `${p}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(sementara, JSON.stringify(r, null, 2), "utf8");
  await rename(sementara, p);
}

// Kunci di globalThis: setiap route bisa memuat salinan modul sendiri, jadi
// kunci di level modul tidak cukup untuk menyerialkan baca-ubah-tulis.
const KUNCI = Symbol.for("sahamcuan.kunciRapor");
type GlobalKunci = typeof globalThis & { [KUNCI]?: Promise<unknown> };

function denganKunci<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as GlobalKunci;
  const sebelum = g[KUNCI] ?? Promise.resolve();
  const jalan = sebelum.catch(() => {}).then(fn);
  g[KUNCI] = jalan.catch(() => {});
  return jalan;
}

/** Baca → ubah → tulis secara berurutan. `ubah` mengembalikan null bila tidak ada perubahan. */
export function perbaruiRapor(
  ubah: (r: EntriRapor[]) => EntriRapor[] | null | Promise<EntriRapor[] | null>,
  p: string = defaultPath(),
): Promise<EntriRapor[]> {
  return denganKunci(async () => {
    const lama = await bacaRapor(p);
    const baru = await ubah(lama);
    if (baru === null) return lama;
    await tulisRapor(baru, p);
    return baru;
  });
}

export async function catatHasilKeRapor(
  h: HasilAnalisis,
  kandidat: Kandidat[],
  ihsg: DataSaham | null,
): Promise<void> {
  try {
    await perbaruiRapor((rapor) => catatRun(rapor, entriDariHasil(h, kandidat, ihsg)));
  } catch (e) {
    // Rapor gagal ditulis tidak boleh menggagalkan analisis.
    console.error("Gagal menulis rapor:", e);
  }
}
