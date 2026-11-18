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
    await rename(p, cadangan);
    return [];
  }
}

export async function tulisRapor(r: EntriRapor[], p: string = defaultPath()): Promise<void> {
  await mkdir(path.dirname(p), { recursive: true });
  const sementara = `${p}.tmp`;
  await writeFile(sementara, JSON.stringify(r, null, 2), "utf8");
  await rename(sementara, p);
}

export async function catatHasilKeRapor(
  h: HasilAnalisis,
  kandidat: Kandidat[],
  ihsg: DataSaham | null,
): Promise<void> {
  try {
    const rapor = await bacaRapor();
    await tulisRapor(catatRun(rapor, entriDariHasil(h, kandidat, ihsg)));
  } catch (e) {
    // Rapor gagal ditulis tidak boleh menggagalkan analisis.
    console.error("Gagal menulis rapor:", e);
  }
}
