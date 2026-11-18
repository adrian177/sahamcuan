import { beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bacaRapor, tulisRapor } from "@/lib/raporStore";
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
});
