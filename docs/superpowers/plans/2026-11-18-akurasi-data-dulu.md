# Akurasi "Data Dulu, AI Belakangan" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saring saham IDX dengan data harga nyata dari Yahoo sebelum Gemini, hitung harga/skor/level trading di kode, dan catat rapor akurasi "beli penutupan → jual besok".

**Architecture:** Fungsi murni untuk indikator, saringan, level trading, penggabungan, dan rapor (semua dites Vitest). Klien Yahoo dan Gemini disuntikkan sebagai dependensi ke orkestrator `lib/analisis.ts`, sehingga alur penuh bisa dites tanpa jaringan. Rapor disimpan di file lokal `data/rapor.json` lewat modul store tipis.

**Tech Stack:** Next.js 16.2 (App Router, route handlers), React 19, TypeScript, Zod 4, `@google/genai`, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-11-18-akurasi-data-dulu-design.md`

## Global Constraints

- Baca `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` sebelum menulis route. Route handler `GET` tidak di-cache secara default; tetap tambahkan `export const dynamic = "force-dynamic"` di `app/api/rapor/route.ts`.
- Semua teks yang terlihat pengguna dan semua pesan error ke pengguna dalam bahasa Indonesia. Detail teknis hanya di `console.error`.
- Nama fungsi/tipe mengikuti gaya proyek (bahasa Indonesia, camelCase), alias impor `@/`.
- Tanpa dependensi baru. Pakai `fetch` bawaan.
- Endpoint Yahoo: `https://query1.finance.yahoo.com/v8/finance/chart/{SIMBOL}?range=6mo&interval=1d`, header `User-Agent: Mozilla/5.0`. Simbol = `{KODE}.JK`, kecuali kode diawali `^` (mis. `^JKSE`) dipakai apa adanya.
- Ambang saringan (konstanta bernama, satu tempat): close > ma20; ma20 > ma20_5hariLalu; perubahanHariIni −1% s.d. +7%; perubahan3Hari > −5%; posisiPenutupan ≥ 0.6; rasioVolume ≥ 1.0; nilaiTransaksiRata20 ≥ 20_000_000_000.
- Top kandidat ke Gemini: 10. Pick maksimal 3.
- Skor total = round(0.6 × teknikal + 0.4 × berita).
- Target/cutloss = close ± 0.7 × ATR14, dibulatkan ke fraksi IDX terdekat: <200 → 1; 200–<500 → 2; 500–<2.000 → 5; 2.000–<5.000 → 10; ≥5.000 → 25.
- Yahoo: konkurensi 8, timeout 10 detik per permintaan, 1 retry. Bila < 50% kode universe berhasil → gagal tanpa memanggil Gemini.
- Rapor hanya mencatat run dengan `skenario(now) === "penutupan-hari-ini"`. Bar besok dianggap final bila tanggalnya < hari ini WIB, atau sama dengan hari ini dan jam WIB ≥ 16:15.
- `data/` masuk `.gitignore`.
- Kunci riwayat localStorage baru: `sahamcuan-riwayat-v2`.

## Review Focus

1. **Saham suspensi / tanpa transaksi** (volume 0, high = low, atau rata-rata volume 0): indikator tidak boleh menghasilkan `NaN`/`Infinity`. Saham ini harus gugur, bukan lolos. Test di Task 1 dan Task 2.
2. **Gemini mengembalikan kode dengan format lain** (`"bbca"`, `"BBCA.JK"`, duplikat): dinormalisasi lalu dicocokkan ke daftar kandidat. Selain itu dibuang. Test di Task 4.
3. **Run di akhir pekan / setelah 15:50**: hasil tetap tampil dengan `masukRapor: false`, dan rapor tidak ditulis. Test di Task 5.
4. **Penilaian rapor saat pasar besok masih buka**: bar besok yang belum final tidak boleh dinilai. Test di Task 6.
5. **`data/rapor.json` belum ada atau rusak**: mulai dari kosong. File rusak dicadangkan, aplikasi tetap jalan. Test di Task 6.

---

### Task 1: Indikator teknikal

**Files:**
- Create: `lib/indicators.ts`
- Create: `tests/helpers/bars.ts`
- Test: `tests/indicators.test.ts`

**Interfaces:**
- Produces:
  - `type Bar = { tanggal: string /* YYYY-MM-DD WIB */; waktu: number /* unix detik */; open: number; high: number; low: number; close: number; volume: number }`
  - `type Indikator = { close: number; perubahanHariIni: number /* % */; ma20: number; ma20_5hariLalu: number; posisiPenutupan: number /* 0..1 */; rasioVolume: number; nilaiTransaksiRata20: number; atr14: number; perubahan3Hari: number /* % */ }`
  - `MIN_BAR = 25`
  - `hitungIndikator(bars: Bar[]): Indikator | null` — `null` bila `bars.length < MIN_BAR`. Bar terakhir = hari ini.
  - Test helper `buatBars(closes: number[], opsi?: { volume?: number | number[]; rentang?: number }): Bar[]` — high = close + rentang, low = close − rentang (default rentang 1), open = close, volume default 1_000_000, tanggal berurutan mulai `2026-01-01`.

Definisi (semua "N bar terakhir" termasuk hari ini kecuali disebut lain):
- `perubahanHariIni` = (close / closeKemarin − 1) × 100
- `ma20` = rata-rata close 20 bar terakhir
- `ma20_5hariLalu` = rata-rata close bar indeks [len−25, len−5)
- `posisiPenutupan` = (close − low) / (high − low); 0.5 bila high = low
- `rasioVolume` = volume hari ini / rata-rata volume 20 bar sebelum hari ini; 0 bila rata-rata itu 0
- `nilaiTransaksiRata20` = rata-rata (close × volume) 20 bar terakhir
- `atr14` = rata-rata sederhana True Range 14 bar terakhir; TR = max(high − low, |high − closeSebelumnya|, |low − closeSebelumnya|)
- `perubahan3Hari` = (close / close[len−4] − 1) × 100

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, test } from "vitest";
import { hitungIndikator } from "@/lib/indicators";
import { buatBars } from "./helpers/bars";

const naik = Array.from({ length: 30 }, (_, i) => i + 1); // close 1..30

describe("hitungIndikator", () => {
  test("kurang dari 25 bar → null", () => {
    expect(hitungIndikator(buatBars(naik.slice(0, 24)))).toBeNull();
  });
  test("ma20 dan ma20_5hariLalu", () => {
    const ind = hitungIndikator(buatBars(naik))!;
    expect(ind.ma20).toBeCloseTo(20.5);          // close 11..30
    expect(ind.ma20_5hariLalu).toBeCloseTo(15.5); // close 6..25
  });
  test("perubahan hari ini dan 3 hari", () => {
    const ind = hitungIndikator(buatBars(naik))!;
    expect(ind.perubahanHariIni).toBeCloseTo((30 / 29 - 1) * 100);
    expect(ind.perubahan3Hari).toBeCloseTo((30 / 27 - 1) * 100);
  });
  test("posisi penutupan 0.5 untuk rentang simetris, 0.5 bila high = low", () => {
    expect(hitungIndikator(buatBars(naik))!.posisiPenutupan).toBeCloseTo(0.5);
    expect(hitungIndikator(buatBars(naik, { rentang: 0 }))!.posisiPenutupan).toBe(0.5);
  });
  test("rasio volume dan nilai transaksi", () => {
    const vol = [...Array(29).fill(1_000_000), 2_500_000];
    const ind = hitungIndikator(buatBars(naik, { volume: vol }))!;
    expect(ind.rasioVolume).toBeCloseTo(2.5);
    expect(ind.nilaiTransaksiRata20).toBeGreaterThan(0);
  });
  test("ATR14: rentang 1 dan kenaikan 1 per hari → TR = 2", () => {
    expect(hitungIndikator(buatBars(naik))!.atr14).toBeCloseTo(2);
  });
  test("volume nol (suspensi) → rasioVolume 0, tanpa NaN", () => {
    const ind = hitungIndikator(buatBars(naik, { volume: 0 }))!;
    expect(ind.rasioVolume).toBe(0);
    expect(Object.values(ind).every(Number.isFinite)).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run tests/indicators.test.ts`
Expected: FAIL, modul `@/lib/indicators` tidak ditemukan.

- [ ] **Step 3: Implement `buatBars` dan `hitungIndikator` sesuai definisi di atas**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/indicators.test.ts`
Expected: PASS (7 test).

- [ ] **Step 5: Commit**

```bash
git add lib/indicators.ts tests/indicators.test.ts tests/helpers/bars.ts
git commit -m "feat: indikator teknikal dari bar harian"
```

---

### Task 2: Saringan, skor teknikal, level trading

**Files:**
- Create: `lib/screener.ts`
- Create: `lib/trading.ts`
- Test: `tests/screener.test.ts`, `tests/trading.test.ts`

**Interfaces:**
- Consumes: `Bar`, `Indikator`, `hitungIndikator` (Task 1).
- Produces (`lib/screener.ts`):
  - `AMBANG` — objek konstanta sesuai Global Constraints.
  - `alasanGugurTeknikal(ind: Indikator): string | null` — teks Indonesia aturan pertama yang gagal, mis. `"Harga di bawah MA20"`. `null` bila lolos.
  - `skorTeknikal(ind: Indikator): number` — integer 0–100.
  - `type DataSaham = { kode: string; nama: string; bars: Bar[] }`
  - `type Kandidat = { kode: string; nama: string; indikator: Indikator; skorTeknikal: number; waktuBar: number; tanggalBar: string }`
  - `saring(data: DataSaham[], n = 10): { lolos: Kandidat[]; gugur: { kode: string; alasan: string }[] }` — `lolos` diurutkan skor menurun lalu dipotong `n`. Data kurang bar → gugur dengan alasan `"Data harga kurang"`.
- Produces (`lib/trading.ts`):
  - `fraksiHarga(harga: number): number`
  - `bulatkanFraksi(harga: number): number` — ke kelipatan fraksi terdekat (fraksi ditentukan dari `harga`).
  - `FAKTOR_ATR = 0.7`
  - `levelTrading(close: number, atr14: number): { entry: number; target: number; cutloss: number }`
  - `skorTotal(teknikal: number, berita: number): number` — `Math.round(0.6 * t + 0.4 * b)`.

Normalisasi skor teknikal (keputusan perencana; `clamp` ke 0..1):
- kPos = clamp((posisiPenutupan − 0.6) / 0.4)
- kVol = clamp((min(rasioVolume, 3) − 1) / 2)
- jarak = (close / ma20 − 1) × 100; kJarak = 1 bila 0 ≤ jarak ≤ 5, selain itu clamp(1 − (jarak − 5) / 10)
- kMiring = clamp(((ma20 / ma20_5hariLalu − 1) × 100) / 3)
- skor = round(100 × (0.35·kPos + 0.25·kVol + 0.25·kJarak + 0.15·kMiring))

- [ ] **Step 1: Write the failing tests**

`tests/screener.test.ts` memakai `Indikator` buatan lewat helper lokal `indOk(override)`. Nilai dasar: close 1000, ma20 980, ma20_5hariLalu 960, perubahanHariIni 1, perubahan3Hari 2, posisiPenutupan 0.8, rasioVolume 1.5, nilaiTransaksiRata20 50e9, atr14 30.

```ts
test("indikator sehat lolos", () => expect(alasanGugurTeknikal(indOk())).toBeNull());
test.each([
  [{ close: 970 }, "MA20"],
  [{ ma20_5hariLalu: 990 }, "MA20"],
  [{ perubahanHariIni: -1.5 }, "turun"],
  [{ perubahanHariIni: 7.5 }, "naik"],
  [{ perubahan3Hari: -6 }, "3 hari"],
  [{ posisiPenutupan: 0.5 }, "penutupan"],
  [{ rasioVolume: 0.9 }, "volume"],
  [{ rasioVolume: 0 }, "volume"],
  [{ nilaiTransaksiRata20: 10e9 }, "likuid"],
])("gugur: %o", (o, kata) => expect(alasanGugurTeknikal(indOk(o))).toMatch(new RegExp(kata, "i")));
test("skor teknikal 0..100 dan naik bila penutupan lebih kuat", () => {
  const a = skorTeknikal(indOk({ posisiPenutupan: 0.7 }));
  const b = skorTeknikal(indOk({ posisiPenutupan: 1 }));
  expect(b).toBeGreaterThan(a);
  expect(Number.isInteger(b) && b >= 0 && b <= 100).toBe(true);
});
test("saring: urut skor menurun, potong n, data pendek gugur", () => {
  // tiga DataSaham: dua sehat (buatBars tren naik, volume naik di hari terakhir), satu 10 bar
  // expect lolos.length <= n, lolos[0].skorTeknikal >= lolos[1].skorTeknikal,
  // gugur berisi { kode: <pendek>, alasan: "Data harga kurang" }
});
```

Isi test `saring` lengkap dengan fixture `buatBars` (Task 1). Pastikan rentang bar membuat posisiPenutupan ≥ 0.6 untuk saham sehat, mis. bar terakhir close = high.

`tests/trading.test.ts`:

```ts
test.each([[150, 1], [200, 2], [499, 2], [500, 5], [1995, 5], [2000, 10], [4990, 10], [5000, 25]])(
  "fraksi %d → %d", (h, f) => expect(fraksiHarga(h)).toBe(f));
test("bulatkan ke fraksi terdekat", () => {
  expect(bulatkanFraksi(1003)).toBe(1005);
  expect(bulatkanFraksi(6012)).toBe(6000);
});
test("level trading ±0.7 ATR dibulatkan", () => {
  expect(levelTrading(1000, 30)).toEqual({ entry: 1000, target: 1020, cutloss: 980 });
});
test("skor total 60/40", () => expect(skorTotal(80, 50)).toBe(68));
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run tests/screener.test.ts tests/trading.test.ts`
Expected: FAIL, modul tidak ditemukan.

- [ ] **Step 3: Implement `lib/screener.ts` dan `lib/trading.ts` sesuai Interfaces dan normalisasi di atas**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/screener.test.ts tests/trading.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/screener.ts lib/trading.ts tests/screener.test.ts tests/trading.test.ts
git commit -m "feat: saringan teknikal, skor, dan level trading berbasis ATR"
```

---

### Task 3: Data pasar Yahoo + universe

**Files:**
- Create: `lib/marketData.ts`, `lib/universe.ts`
- Modify: `lib/marketHours.ts` (tambah `tanggalWIB`, `menitWIB`)
- Test: `tests/marketData.test.ts`, `tests/fixtures/yahoo-bbca.json`, `tests/marketHours.test.ts` (tambah test)

**Interfaces:**
- Consumes: `Bar`, `DataSaham` (Task 1–2).
- Produces:
  - `tanggalWIB(d: Date): string` (YYYY-MM-DD) dan `menitWIB(d: Date): number` (menit sejak 00:00 WIB) di `lib/marketHours.ts`.
  - `UNIVERSE: readonly string[]`, `PERIODE_UNIVERSE: string` di `lib/universe.ts`.
  - `parseChartYahoo(json: unknown): { nama: string; bars: Bar[] }` — `nama` dari `meta.longName ?? meta.shortName ?? meta.symbol`. Bar dengan nilai OHLCV `null` dibuang. Lempar `Error` bila bentuk tidak sesuai.
  - `ambilHarian(kode: string, fetchFn?: typeof fetch): Promise<DataSaham>`
  - `ambilBanyak(kode: readonly string[], opsi?: { konkurensi?: number; fetchFn?: typeof fetch }): Promise<{ berhasil: DataSaham[]; gagal: string[] }>`

- [ ] **Step 1: Buat fixture.** Simpan respons nyata `curl -s -A "Mozilla/5.0" "https://query1.finance.yahoo.com/v8/finance/chart/BBCA.JK?range=1mo&interval=1d"` ke `tests/fixtures/yahoo-bbca.json`. Ubah satu nilai `close` di tengah menjadi `null` dan catat indeksnya.

- [ ] **Step 2: Write the failing tests**

```ts
test("parse fixture: nama, bar urut, bar null dibuang", () => {
  const { nama, bars } = parseChartYahoo(fixture);
  expect(nama).toMatch(/Bank Central Asia/);
  expect(bars.length).toBe(jumlahTimestamp - 1);
  expect(bars.every((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.tanggal))).toBe(true);
});
test("parse bentuk salah → throw", () => expect(() => parseChartYahoo({ chart: { result: null } })).toThrow());
test("ambilHarian memakai simbol .JK, ^JKSE apa adanya", async () => {
  const urls: string[] = [];
  const f = (async (u: string) => { urls.push(u); return new Response(JSON.stringify(fixture)); }) as typeof fetch;
  await ambilHarian("BBCA", f); await ambilHarian("^JKSE", f);
  expect(urls[0]).toContain("/BBCA.JK?"); expect(urls[1]).toContain("/%5EJKSE?");
});
test("ambilBanyak: 1 gagal (HTTP 429 dua kali) masuk daftar gagal", async () => {
  // fetchFn: kode "XXXX" selalu Response status 429, lainnya fixture
  // expect berhasil.map(d => d.kode) == ["BBCA","BBRI"], gagal == ["XXXX"]
});
```

Tambahkan ke `tests/marketHours.test.ts`:

```ts
test("tanggalWIB melewati tengah malam UTC", () =>
  expect(tanggalWIB(new Date("2026-07-20T18:00:00Z"))).toBe("2026-07-21"));
test("menitWIB", () => expect(menitWIB(new Date("2026-07-20T16:15:00+07:00"))).toBe(16 * 60 + 15));
```

- [ ] **Step 3: Run to verify fail**

Run: `npx vitest run tests/marketData.test.ts tests/marketHours.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement.** `ambilHarian`: `encodeURIComponent(simbol)` di path, `AbortSignal.timeout(10_000)`, satu retry bila HTTP non-2xx atau error jaringan. `ambilBanyak`: antrean dengan pekerja sebanyak `konkurensi` (default 8); urutan `berhasil` mengikuti urutan input. `lib/universe.ts`: isi konstituen LQ45 + IDX80 periode berjalan (cari daftar resmi IDX), tulis periodenya di `PERIODE_UNIVERSE` dan komentar pengingat rebalancing Februari/Agustus. Jalankan sekali skrip sementara (di scratchpad, tidak di-commit) yang memanggil `ambilBanyak(UNIVERSE)`, lalu hapus kode yang masuk `gagal` dari daftar.

- [ ] **Step 5: Run to verify pass**

Run: `npx vitest run tests/marketData.test.ts tests/marketHours.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/marketData.ts lib/universe.ts lib/marketHours.ts tests/marketData.test.ts tests/marketHours.test.ts tests/fixtures/yahoo-bbca.json
git commit -m "feat: klien data harian Yahoo Finance dan universe LQ45/IDX80"
```

---

### Task 4: Skema baru + Gemini memilih dari daftar

**Files:**
- Modify: `lib/schema.ts`, `lib/gemini.ts`
- Test: `tests/schema.test.ts`, `tests/gemini.test.ts` (tulis ulang)

**Interfaces:**
- Consumes: `Kandidat` (Task 2), `formatWIB`, `skenario` (marketHours).
- Produces (`lib/schema.ts`):
  - `KeputusanGeminiSchema` / `type KeputusanGemini`:
    `{ kondisiPasar: { arahIhsg; support; resistance; netAsing; sentimenGlobal } (string, min 1); pilihan: { kode: string; skorBerita: number 0..100; alasan: { poin; sumber; tanggal }[] 1..4; risiko: string[] min 1 }[] max 3; ditolak: { kode: string; alasan: string }[] default []; catatan?: string }`
  - `HasilAnalisisSchema` / `type HasilAnalisis`:
    `{ dibuatPada: string; skenario: "penutupan-hari-ini" | "pembukaan-besok"; masukRapor: boolean; kondisiPasar: KeputusanGemini["kondisiPasar"] & { ihsg: { close: number; perubahanHariIni: number } | null }; saham: SahamHasil[] max 3; kandidatGugur: { kode; alasanGugur }[] default []; catatan?: string }`
  - `SahamHasil = { kode; nama; hargaTerkini: number; waktuHarga: string; skor: { total; teknikal; berita }; teknikal: { perubahanHariIni; posisiPenutupan; rasioVolume; ma20 }; alasan: Alasan[]; trading: { entry; target; cutloss } (number); risiko: string[] }`
  - `ekstrakJson` tetap.
- Produces (`lib/gemini.ts`):
  - `buatPromptPengguna(now: Date, kandidat: Kandidat[]): string` — memuat waktu WIB, skenario, dan tabel kandidat (kode, nama, close, perubahan hari ini %, posisi penutupan, rasio volume, skor teknikal).
  - `saringPilihan(k: KeputusanGemini, kodeKandidat: string[]): KeputusanGemini` — normalisasi kode (`trim`, uppercase, buang sufiks `.JK`), buang yang tidak ada di `kodeKandidat`, buang duplikat, maksimal 3.
  - `mintaKeputusan(kandidat: Kandidat[], now: Date): Promise<KeputusanGemini>` — satu panggilan + satu retry hanya untuk JSON tidak valid (perilaku retry lama dipertahankan), lalu `saringPilihan`.

Prompt sistem baru (ganti `PROMPT_SISTEM`), isinya wajib:
- Peran: analis IDX yang konservatif. Kandidat sudah lolos saringan teknikal dari data bursa.
- Untuk tiap kandidat, cari berita ≤3 hari. Cari juga kondisi pasar (IHSG, net asing, sentimen global).
- Buang kandidat dengan berita negatif material (laporan rugi, suspensi, aksi korporasi yang menekan harga, masalah hukum) dan isi `ditolak`.
- Pilih maksimal 3 **hanya dari kode di tabel**. Boleh nol.
- `skorBerita` 0–100 per pilihan. Alasan wajib bersumber + tanggal.
- Daftar sumber boleh/dilarang disalin dari prompt lama.
- **Jangan** menulis harga, entry, target, atau cutloss.
- Akhiri dengan satu blok JSON persis berbentuk `KeputusanGemini`. Semua teks bahasa Indonesia.

- [ ] **Step 1: Write the failing tests**

`tests/schema.test.ts` (ganti test lama yang memakai bentuk lama):

```ts
test("KeputusanGemini valid diterima, ditolak default []", () => {
  const k = KeputusanGeminiSchema.parse(keputusanContoh); // tanpa field ditolak
  expect(k.ditolak).toEqual([]);
});
test("skorBerita di luar 0..100 ditolak", () =>
  expect(() => KeputusanGeminiSchema.parse(denganSkorBerita(120))).toThrow());
test("lebih dari 3 pilihan ditolak", () =>
  expect(() => KeputusanGeminiSchema.parse(denganNPilihan(4))).toThrow());
test("ekstrakJson dari blok ```json", () => { /* pertahankan test lama */ });
```

`tests/gemini.test.ts`:

```ts
test("prompt memuat skenario, WIB, dan setiap kode kandidat", () => {
  const p = buatPromptPengguna(new Date("2026-07-20T15:30:00+07:00"), [kand("BBCA"), kand("TLKM")]);
  expect(p).toContain("penutupan-hari-ini"); expect(p).toContain("WIB");
  expect(p).toContain("BBCA"); expect(p).toContain("TLKM");
});
test("saringPilihan: normalisasi, buang di luar daftar, buang duplikat", () => {
  const k = saringPilihan(denganKode(["bbca", "BBCA.JK", "GOTO", " tlkm "]), ["BBCA", "TLKM"]);
  expect(k.pilihan.map((p) => p.kode)).toEqual(["BBCA", "TLKM"]);
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run tests/schema.test.ts tests/gemini.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement perubahan skema dan `lib/gemini.ts`.** `analisisSaham` lama dihapus dari file ini (pindah ke Task 5).

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/schema.test.ts tests/gemini.test.ts`
Expected: PASS. (`npx tsc --noEmit` boleh masih gagal di `route.ts`, `page.tsx`, dan `StockCard.tsx` sampai Task 5 dan 7.)

- [ ] **Step 5: Commit**

```bash
git add lib/schema.ts lib/gemini.ts tests/schema.test.ts tests/gemini.test.ts
git commit -m "feat: Gemini hanya memeriksa berita dan memilih dari daftar kandidat"
```

---

### Task 5: Orkestrator analisis + route

**Files:**
- Create: `lib/analisis.ts`
- Modify: `app/api/analyze/route.ts`
- Test: `tests/analisis.test.ts`

**Interfaces:**
- Consumes: `ambilBanyak`, `ambilHarian`, `UNIVERSE` (Task 3); `saring`, `Kandidat` (Task 2); `hitungIndikator` (Task 1); `levelTrading`, `skorTotal` (Task 2); `mintaKeputusan` (Task 4); `skenario`, `formatWIB` (marketHours); `catatHasilKeRapor` (Task 6, disuntikkan, default no-op sampai Task 6).
- Produces:
  - `class GalatDataHarga extends Error`
  - `gabungkanHasil(a: { now: Date; kandidat: Kandidat[]; keputusan: KeputusanGemini; ihsg: Indikator | null }): HasilAnalisis` — murni.
    - `saham` hanya untuk kode di `keputusan.pilihan`, diurutkan `skor.total` menurun.
    - `hargaTerkini` = `indikator.close`; `waktuHarga` = `formatWIB(new Date(waktuBar * 1000))`.
    - `skor.teknikal` = `kandidat.skorTeknikal`, `skor.berita` = `skorBerita`, `skor.total` = `skorTotal(...)`.
    - `trading` = `levelTrading(close, atr14)`.
    - `kandidatGugur` = kandidat yang tidak dipilih. Alasan dari `keputusan.ditolak` bila ada, selain itu `"Tidak dipilih setelah pemeriksaan berita"`.
    - `masukRapor` = `skenario(now) === "penutupan-hari-ini"`.
  - `type DepsAnalisis = { ambil: typeof ambilBanyak; ambilIhsg: () => Promise<DataSaham | null>; putuskan: typeof mintaKeputusan; catatRapor: (h: HasilAnalisis, kandidat: Kandidat[], ihsg: DataSaham | null) => Promise<void>; now: () => Date }`
  - `analisisSaham(deps?: Partial<DepsAnalisis>): Promise<HasilAnalisis>`
    - < 50% universe berhasil → lempar `GalatDataHarga`.
    - `saring(...).lolos` kosong → kembalikan hasil `saham: []`, `catatan: "Tidak ada saham yang lolos saringan teknikal hari ini"`, kondisiPasar berisi `"-"` untuk field teks + `ihsg`. **Tanpa** memanggil `putuskan`.
    - `catatRapor` dipanggil hanya bila `masukRapor`.
    - IHSG gagal diambil → `ihsg: null`, analisis tetap jalan.

Route: ganti impor ke `@/lib/analisis`. Tambahkan cabang `e instanceof GalatDataHarga` → pesan `"Data harga dari Yahoo Finance tidak tersedia saat ini. Coba lagi beberapa menit lagi."`. Cabang 401/403/429/JSON tetap.

- [ ] **Step 1: Write the failing tests** (semua dependensi palsu; fixture `DataSaham` dari `buatBars`)

```ts
test("alur penuh: hanya kode pilihan Gemini, harga dan level dari kode", async () => {
  const h = await analisisSaham(depsPalsu({ pilih: ["AAAA"] }));
  expect(h.saham.map((s) => s.kode)).toEqual(["AAAA"]);
  expect(h.saham[0].hargaTerkini).toBe(closeTerakhirAAAA);
  expect(h.saham[0].trading.entry).toBe(closeTerakhirAAAA);
  expect(h.kandidatGugur.map((k) => k.kode)).toContain("BBBB");
});
test("tidak ada yang lolos saringan → Gemini tidak dipanggil", async () => {
  const putuskan = vi.fn();
  const h = await analisisSaham(depsPalsu({ semuaTurun: true, putuskan }));
  expect(putuskan).not.toHaveBeenCalled();
  expect(h.saham).toEqual([]);
});
test("< 50% data berhasil → GalatDataHarga", async () => {
  await expect(analisisSaham(depsPalsu({ persenGagal: 0.6 }))).rejects.toBeInstanceOf(GalatDataHarga);
});
test("run hari Sabtu → masukRapor false, catatRapor tidak dipanggil", async () => {
  const catatRapor = vi.fn();
  const h = await analisisSaham(depsPalsu({ now: new Date("2026-07-25T15:30:00+07:00"), catatRapor }));
  expect(h.masukRapor).toBe(false);
  expect(catatRapor).not.toHaveBeenCalled();
});
test("run Senin 15:30 → catatRapor dipanggil sekali", async () => { /* now 2026-07-20T15:30+07:00 */ });
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run tests/analisis.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `lib/analisis.ts` dan perbarui route**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/analisis.ts app/api/analyze/route.ts tests/analisis.test.ts
git commit -m "feat: alur analisis data-dulu (Yahoo → saringan → Gemini → gabung)"
```

---

### Task 6: Rapor akurasi

**Files:**
- Create: `lib/rapor.ts`, `lib/raporStore.ts`, `app/api/rapor/route.ts`
- Modify: `lib/analisis.ts` (default `catatRapor`), `.gitignore` (tambah `data/`)
- Test: `tests/rapor.test.ts`, `tests/raporStore.test.ts`

**Interfaces:**
- Consumes: `Bar`, `DataSaham`, `Kandidat`, `HasilAnalisis`, `levelTrading`, `tanggalWIB`, `menitWIB`, `ambilHarian`.
- Produces (`lib/rapor.ts`, semua murni kecuali `perbaruiPenilaian`):
  - `type EntriRapor = { tanggal: string; kode: string; jenis: "pick" | "kandidat" | "ihsg"; hargaBeli: number; target: number | null; skorTotal: number | null; skorTeknikal: number | null; dinilai: boolean; tanggalBesok?: string; closeBesok?: number; highBesok?: number; returnPersen?: number; naik?: boolean }`
  - `entriDariHasil(h: HasilAnalisis, kandidat: Kandidat[], ihsg: DataSaham | null): EntriRapor[]`
    - pick = `h.saham`, dengan target dari `trading.target`.
    - kandidat = sisa `kandidat` yang bukan pick, dengan target dari `levelTrading`.
    - ihsg = bar terakhir `^JKSE`, `target: null`.
    - tanggal = `tanggalBar` kandidat atau bar terakhir IHSG.
  - `catatRun(rapor: EntriRapor[], baru: EntriRapor[]): EntriRapor[]` — buang semua entri dengan `tanggal` yang sama dengan `baru[0].tanggal`, lalu tambahkan `baru`.
  - `nilaiEntri(e: EntriRapor, bars: Bar[], now: Date): EntriRapor` — bar pertama dengan `tanggal > e.tanggal`. Isi `returnPersen = (closeBesok / hargaBeli − 1) × 100` (persen) dan `naik = closeBesok > hargaBeli`. Final bila `tanggal < tanggalWIB(now)` atau (`=== tanggalWIB(now)` dan `menitWIB(now) >= 16*60+15`). Bila tidak final atau tidak ada bar → kembalikan `e` apa adanya.
  - `type RingkasanKelompok = { dinilai: number; persenNaik: number | null; rataReturn: number | null }`
  - `ringkasRapor(r: EntriRapor[]): { pick: RingkasanKelompok & { persenSentuhTarget: number | null }; kandidat: RingkasanKelompok; ihsg: RingkasanKelompok; terakhir: EntriRapor[] }` — `terakhir` = 20 entri `pick` terbaru (tanggal menurun), dinilai atau belum.
  - `perbaruiPenilaian(r: EntriRapor[], ambil: (kode: string) => Promise<DataSaham>, now: Date): Promise<{ rapor: EntriRapor[]; berubah: boolean }>` — satu `ambil` per kode unik dari entri `!dinilai && tanggal < tanggalWIB(now)`. Kode yang gagal diambil dilewati.
- Produces (`lib/raporStore.ts`):
  - `bacaRapor(path = defaultPath()): Promise<EntriRapor[]>` — file tidak ada → `[]`. JSON rusak / bukan array → rename ke `rapor.rusak-<Date.now()>.json` di folder yang sama, kembalikan `[]`.
  - `tulisRapor(r: EntriRapor[], path = defaultPath()): Promise<void>` — `mkdir` rekursif, tulis ke `<path>.tmp`, lalu `rename`.
  - `defaultPath()` = `path.join(process.cwd(), "data", "rapor.json")`.
  - `catatHasilKeRapor(h, kandidat, ihsg): Promise<void>` = baca → `catatRun(entriDariHasil(...))` → tulis. Dipakai sebagai default `catatRapor` di `lib/analisis.ts`. Error ditangkap dan di-log; analisis tetap berhasil.
- `app/api/rapor/route.ts`: `GET` → `bacaRapor` → `perbaruiPenilaian(r, ambilHarian, new Date())` → `tulisRapor` bila `berubah` → `NextResponse.json(ringkasRapor(r))`. Error → status 500 `{ pesan: "Rapor tidak dapat dimuat." }`.

- [ ] **Step 1: Write the failing tests**

`tests/rapor.test.ts`:

```ts
const beli = { tanggal: "2026-07-17", kode: "AAAA", jenis: "pick", hargaBeli: 1000, target: 1020,
  skorTotal: 70, skorTeknikal: 75, dinilai: false } as const; // Jumat

test("nilai: bar berikutnya Senin (melewati akhir pekan)", () => {
  const bars = [bar("2026-07-17", { close: 1000 }), bar("2026-07-20", { close: 1010, high: 1025 })];
  const e = nilaiEntri(beli, bars, new Date("2026-07-21T09:00:00+07:00"));
  expect(e).toMatchObject({ dinilai: true, tanggalBesok: "2026-07-20", closeBesok: 1010, naik: true });
  expect(e.returnPersen).toBeCloseTo(1);
});
test("bar besok = hari ini sebelum 16:15 → belum dinilai", () => {
  const bars = [bar("2026-07-17"), bar("2026-07-20", { close: 990 })];
  expect(nilaiEntri(beli, bars, new Date("2026-07-20T15:00:00+07:00")).dinilai).toBe(false);
});
test("bar besok = hari ini setelah 16:15 → dinilai, turun", () => {
  const e = nilaiEntri(beli, [bar("2026-07-17"), bar("2026-07-20", { close: 990 })],
    new Date("2026-07-20T16:20:00+07:00"));
  expect(e).toMatchObject({ dinilai: true, naik: false });
});
test("catatRun: run kedua di hari sama mengganti semua entri hari itu", () => {
  const r = catatRun(catatRun([], [beli]), [{ ...beli, kode: "BBBB" }]);
  expect(r.map((e) => e.kode)).toEqual(["BBBB"]);
});
test("ringkasRapor: persen naik, rata-rata return, sentuh target, kosong → null", () => {
  expect(ringkasRapor([]).pick.persenNaik).toBeNull();
  // dua pick dinilai: +1% (high 1025 ≥ target 1020) dan −1% → persenNaik 50, rataReturn 0, persenSentuhTarget 50
});
```

`tests/raporStore.test.ts` (folder sementara via `fs.mkdtemp(os.tmpdir())`):

```ts
test("file tidak ada → []", async () => expect(await bacaRapor(join(dir, "rapor.json"))).toEqual([]));
test("tulis lalu baca kembali sama", async () => { /* tulisRapor([beli], p); expect(await bacaRapor(p)).toEqual([beli]) */ });
test("file rusak → [] dan dicadangkan", async () => {
  await writeFile(p, "{rusak");
  expect(await bacaRapor(p)).toEqual([]);
  expect((await readdir(dir)).some((f) => f.startsWith("rapor.rusak-"))).toBe(true);
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run tests/rapor.test.ts tests/raporStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `lib/rapor.ts`, `lib/raporStore.ts`, route, default `catatRapor`, dan `.gitignore`**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run`
Expected: semua PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/rapor.ts lib/raporStore.ts lib/analisis.ts app/api/rapor/route.ts tests/rapor.test.ts tests/raporStore.test.ts .gitignore
git commit -m "feat: rapor akurasi beli-penutupan jual-besok"
```

---

### Task 7: UI, riwayat v2, teks

**Files:**
- Modify: `components/StockCard.tsx`, `app/page.tsx`, `lib/history.ts`, `README.md`
- Create: `components/RaporPanel.tsx`
- Test: `tests/history.test.ts` (perbarui kunci)

**Interfaces:**
- Consumes: `HasilAnalisis`, `SahamHasil` (Task 4); `GET /api/rapor` → `ReturnType<typeof ringkasRapor>` (Task 6).
- Produces: `RaporPanel({ muatUlang }: { muatUlang: number })` — fetch `/api/rapor` saat mount dan saat `muatUlang` berubah.

Perubahan:
- `lib/history.ts`: `KUNCI_RIWAYAT = "sahamcuan-riwayat-v2"`. Sesuaikan test.
- `StockCard`:
  - Harga: format `Rp 1.234` (`toLocaleString("id-ID")`) + `waktuHarga` kecil.
  - Skor total besar + dua bar: "Teknikal (60%)" dan "Berita (40%)".
  - Satu baris angka teknikal kecil: perubahan hari ini %, posisi penutupan %, rasio volume ×.
  - Entry/target/cutloss sebagai rupiah. Alasan dan risiko tetap.
- `page.tsx`:
  - `TAHAP_LOADING` menjadi: "Mengambil data harga ±80 saham…", "Menyaring tren & volume…", "Memeriksa berita kandidat…", "Menyusun pilihan akhir…".
  - Panel Kondisi Pasar menampilkan `ihsg.close` dan `ihsg.perubahanHariIni` bila ada.
  - Bila `!hasil.masukRapor`, tampilkan keterangan kecil "Tidak masuk rapor (bukan sesi beli di penutupan)".
  - `RaporPanel` di bawah hasil. `muatUlang` dinaikkan setelah analisis berhasil.
  - Footer: ganti kalimat "Level entry/target/cutloss berasal dari analis pihak ketiga." menjadi "Harga dari Yahoo Finance (tertunda ±10–15 menit). Level entry/target/cutloss dihitung otomatis dari volatilitas (ATR), bukan rekomendasi analis."
- `RaporPanel`: tata letak sesuai sketsa di spec §8 (tiga baris Pick AI / Saringan saja / IHSG + daftar 20 pick terakhir yang bisa dibuka-tutup). Belum ada data dinilai → "Rapor mulai terisi setelah hari bursa berikutnya." Error → teks kecil "Rapor tidak dapat dimuat."
- `README.md`: perbarui bagian "Cara kerja" (alur Yahoo → saringan → Gemini → rapor, lokasi `data/rapor.json`) dan sebut riwayat lama tidak terbawa.

- [ ] **Step 1: Perbarui `tests/history.test.ts` untuk kunci v2; jalankan, pastikan FAIL**

Run: `npx vitest run tests/history.test.ts`
Expected: FAIL (kunci masih lama).

- [ ] **Step 2: Implement semua perubahan di atas**

- [ ] **Step 3: Verifikasi tipe, lint, dan test**

Run: `npx tsc --noEmit && npm run lint && npx vitest run`
Expected: tanpa error tipe, tanpa error lint, semua test PASS.

- [ ] **Step 4: Commit**

```bash
git add components/StockCard.tsx components/RaporPanel.tsx app/page.tsx lib/history.ts tests/history.test.ts README.md
git commit -m "feat: kartu saham berbasis data bursa dan panel rapor"
```

---

### Task 8: Verifikasi nyata

- [ ] **Step 1:** Jalankan dev server (`npm.cmd run dev`, port 3001). Buka http://localhost:3001 dan klik "Cari Saham Terbaik".
- [ ] **Step 2:** Pastikan: tidak ada error di log server dan konsol browser; harga kartu sama dengan `regularMarketPrice` Yahoo untuk kode itu (cek satu dengan `curl`); entry/target/cutloss kelipatan fraksi; kode pick ada di daftar kandidat.
- [ ] **Step 3:** Bila run terjadi sebelum 15:50 di hari bursa: `data/rapor.json` ada dan berisi entri pick, kandidat, dan ihsg. Selain itu, pastikan file **tidak** dibuat/berubah dan keterangan "Tidak masuk rapor" tampil.
- [ ] **Step 4:** Ambil screenshot halaman sebagai bukti. Laporkan hasilnya, termasuk apa yang tidak bisa diverifikasi (mis. penilaian rapor baru bisa dicek setelah hari bursa berikutnya).
