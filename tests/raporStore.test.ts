import { beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bacaRapor, perbaruiRapor, tulisRapor } from "@/lib/raporStore";
import type { EntriRapor } from "@/lib/rapor";

const beli: EntriRapor = {
  tanggal: "2026-07-17",
  kode: "AAAA",
  jenis: "pick",
  hargaBeli: 1000,
  target: 1020,
  skorTotal: 70,
  skorTeknikal: 75,
  dinilai: false,
};

let dir: string;
let p: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "rapor-"));
  p = join(dir, "data", "rapor.json");
});

describe("raporStore", () => {
  test("file tidak ada → []", async () => {
    expect(await bacaRapor(p)).toEqual([]);
  });

  test("tulis lalu baca kembali sama (folder dibuat otomatis)", async () => {
    await tulisRapor([beli], p);
    expect(await bacaRapor(p)).toEqual([beli]);
  });

  test("file rusak → [] dan dicadangkan", async () => {
    await tulisRapor([], p);
    await writeFile(p, "{rusak");
    expect(await bacaRapor(p)).toEqual([]);
    expect((await readdir(join(dir, "data"))).some((f) => f.startsWith("rapor.rusak-"))).toBe(true);
  });

  test("bukan array → [] dan dicadangkan", async () => {
    await tulisRapor([], p);
    await writeFile(p, '{"a":1}');
    expect(await bacaRapor(p)).toEqual([]);
  });

  test("dua tulisRapor paralel tidak gagal dan file tetap valid", async () => {
    await Promise.all([tulisRapor([beli], p), tulisRapor([{ ...beli, kode: "BBBB" }], p)]);
    expect((await bacaRapor(p)).length).toBe(1);
  });

  test("dua perbaruiRapor paralel tidak kehilangan update", async () => {
    const tambah = (kode: string) => (r: EntriRapor[]) => [...r, { ...beli, kode, tanggal: kode }];
    await Promise.all([perbaruiRapor(tambah("2026-07-01"), p), perbaruiRapor(tambah("2026-07-02"), p)]);
    expect((await bacaRapor(p)).map((e) => e.kode).sort()).toEqual(["2026-07-01", "2026-07-02"]);
  });

  test("perbaruiRapor mengembalikan null → file tidak ditulis", async () => {
    const r = await perbaruiRapor(() => null, p);
    expect(r).toEqual([]);
    await expect(readdir(join(dir, "data"))).rejects.toThrow();
  });
});
