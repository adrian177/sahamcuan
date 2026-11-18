# Akurasi: Data Dulu, AI Belakangan — Design Spec

Tanggal: 2026-11-18
Status: Draf, menunggu persetujuan pengguna
Menggantikan sebagian: `2026-07-20-stock-picker-idx-design.md` (bagian Logika
Analisis, Struktur JSON, dan "Harga real-time di luar scope")

## Intent & Alasan

Pengguna memakai Stock Picker untuk **beli di sesi penutupan (15:50–16:00 WIB)
lalu jual keesokan harinya**. Keluhan saat ini:

1. Harga yang tampil bukan harga terkini (diambil AI dari artikel berita).
2. Saham yang dipilih lebih sering anjlok daripada naik.

Definisi berhasil dari pengguna: **saham yang dipilih benar naik**. Patokan
ukur: harga penutupan hari bursa berikutnya lebih tinggi dari harga beli.

Akar masalah di kode sekarang (`lib/gemini.ts`): satu panggilan Gemini
memilih saham dari berita, mengisi sendiri skor dan harga. Tidak ada data
harga nyata, tidak ada saringan tren, dan tidak ada pencatatan apakah pick
benar naik. Akibatnya saham yang ramai diberitakan tapi harganya sedang turun
bisa lolos, dan tidak ada cara membuktikan perubahan apa pun membaik.

## Goals

- Harga, skor teknikal, entry/target/cutloss dihitung **kode dari data bursa**,
  bukan dikarang AI.
- Saham dengan tren turun **tidak pernah sampai ke AI**.
- AI (Gemini + Google Search) hanya bertugas memeriksa berita/katalis/risiko
  untuk kandidat yang sudah lolos saringan, dan **hanya boleh memilih dari
  daftar itu**.
- **Rapor otomatis**: setiap pick dicatat dan dinilai setelah hari bursa
  berikutnya selesai, sehingga akurasi bisa dilihat dalam angka.

## Non-goals

- Eksekusi order / auto-trading.
- Data net buy/sell asing per saham (tidak tersedia gratis; tetap dicari
  Gemini dari berita sebagai konteks pasar).
- Harga real-time detik-ke-detik (data Yahoo tertunda ±10–15 menit, cukup).
- Model machine learning / optimasi parameter otomatis.
- Kalender libur bursa (hari bursa berikutnya ditentukan dari data Yahoo).
- Deployment publik, login, database.

## Anti-goals (gagal walau "jalan")

- AI memilih saham di luar daftar kandidat, atau angka harga di kartu berasal
  dari AI.
- Rapor yang hanya menghitung pick yang untung (survivorship) atau menilai
  pick sebelum hari bursa berikutnya selesai.
- Aplikasi tampak lebih yakin dari datanya: disclaimer tetap permanen dan
  rapor menampilkan angka apa adanya, termasuk saat buruk.

## Approaches

| | Cara | Trade-off |
|---|---|---|
| **A (dipilih)** | Data dulu: kode ambil data ±80 saham likuid, hitung sinyal, saring, kirim 8–10 kandidat + angka ke Gemini; Gemini memilih dari daftar. Plus rapor. | Perubahan terbesar, tapi langsung menyerang akar masalah (saham turun tidak pernah sampai ke AI). |
| B | Tambal: Gemini tetap memilih dari berita, kode cek harga lalu buang pick yang turun. Plus rapor. | Cepat, tapi AI tetap memilih dari berita ramai; sering tersisa nol saham. |
| C | Tanpa AI: penyaring rumus saja. Plus rapor. | Murah dan deterministik, tapi buta berita (aksi korporasi, laporan buruk). |

Pengguna memilih **A** karena masalah utamanya pick yang anjlok.

## Keputusan yang sudah diambil pengguna

- Pendekatan A.
- Horizon: beli di penutupan, jual besok. Berhasil = close besok > harga beli.
- Rapor ikut dibangun.

## Desain

### Alur baru `POST /api/analyze`

```
1. universe (±80 kode LQ45/IDX80)  ──►  lib/marketData.ts  (Yahoo, paralel)
2. data harian 6 bulan per kode     ──►  lib/indicators.ts (MA, ATR, dst.)
3. saringan + skor teknikal         ──►  lib/screener.ts   → top 10 kandidat
4. kandidat + angka                 ──►  lib/gemini.ts     → pilih ≤3 dari daftar
5. gabungkan: angka dari kode, narasi dari AI ──► simpan ke rapor ──► respons
```

### 1. Universe — `lib/universe.ts`

Daftar statis kode saham konstituen LQ45 + IDX80 periode berjalan (tanpa
sufiks `.JK`; sufiks ditambah di klien data). LQ45/IDX80 direbalancing tiap
Februari dan Agustus; komentar di file menyebut periode daftar dan pengingat
untuk memperbaruinya. Kode yang gagal diambil datanya cukup dilewati.

### 2. Data pasar — `lib/marketData.ts`

- Endpoint: `https://query1.finance.yahoo.com/v8/finance/chart/{KODE}.JK?range=6mo&interval=1d`
  dengan header `User-Agent` peramban umum. Sudah dicek: mengembalikan OHLCV
  harian IDX, mata uang IDR, zona WIB.
- Ambil `timestamp[]` dan `indicators.quote[0].{open,high,low,close,volume}`;
  buang bar yang nilainya `null`.
- Saat dijalankan di jam bursa, bar terakhir adalah hari ini (parsial). Pada
  15:30 bar ini sudah mendekati final dan dipakai apa adanya.
- Paralel dengan batas konkurensi (mis. 8 sekaligus), timeout per permintaan
  10 detik, satu retry. Bila kurang dari 50% kode berhasil → gagal dengan
  pesan Indonesia ("Data harga dari Yahoo Finance tidak tersedia…").
- Juga ambil `^JKSE` (IHSG) untuk konteks pasar dan pembanding rapor.

### 3. Indikator & saringan — `lib/indicators.ts`, `lib/screener.ts`

Semua fungsi murni (masukan array bar), mudah dites.

Indikator per saham (bar terakhir = hari ini):

- `close`, `perubahanHariIni` (%) vs close kemarin.
- `ma20`, `ma20_5hariLalu` (kemiringan MA20).
- `posisiPenutupan` = (close − low) / (high − low); 0.5 bila high = low.
- `rasioVolume` = volume hari ini / rata-rata volume 20 hari sebelumnya.
- `nilaiTransaksiRata20` = rata-rata (close × volume) 20 hari.
- `atr14` (Average True Range 14 hari).
- `perubahan3Hari` (%).

Saringan wajib (gugur bila salah satu gagal):

| Aturan | Nilai awal | Alasan |
|---|---|---|
| close > ma20 | — | tren jangka pendek naik |
| ma20 > ma20_5hariLalu | — | MA20 tidak sedang turun |
| perubahanHariIni | −1% s.d. +7% | tidak sedang jatuh, tidak mengejar saham dekat ARA |
| perubahan3Hari | > −5% | bukan baru anjlok |
| posisiPenutupan | ≥ 0.6 | penutupan kuat (pembeli dominan di akhir hari) |
| rasioVolume | ≥ 1.0 | ada minat beli |
| nilaiTransaksiRata20 | ≥ Rp 20 miliar | likuid, mudah dijual besok |

Nilai ambang disimpan sebagai konstanta bernama di satu tempat agar mudah
disetel ulang setelah rapor terkumpul.

Skor teknikal 0–100 untuk yang lolos: rata-rata berbobot dari komponen yang
dinormalisasi — posisiPenutupan 35%, rasioVolume 25% (dibatasi di 3×),
jarak close di atas ma20 25% (ideal 0–5%, makin jauh dari MA makin turun
karena rawan koreksi), kemiringan ma20 15%. Ambil **10 teratas**. Bila
tidak ada yang lolos → hasil nol saham dengan catatan "Tidak ada saham yang
lolos saringan teknikal hari ini" (tanpa memanggil Gemini, hemat biaya).

### 4. Gemini — `lib/gemini.ts` (prompt baru)

- Masukan: tabel kandidat (kode, close, perubahan hari ini, posisi
  penutupan, rasio volume, skor teknikal) + waktu WIB + skenario.
- Tugas: gunakan Google Search untuk berita ≤3 hari per kandidat dan kondisi
  pasar (IHSG, asing, global). Beri `skorBerita` 0–100 per kandidat yang
  dipilih, alasan bersumber (sumber + tanggal), dan risiko. Buang kandidat
  dengan berita negatif material (laporan rugi, suspensi, aksi korporasi
  yang menekan harga, pemberitaan hukum).
- **Hanya boleh memilih kode dari tabel**, maksimal 3, boleh nol.
- Daftar sumber yang boleh/tidak boleh dikutip tetap seperti spec lama.
- Gemini **tidak** mengisi harga, entry, target, atau cutloss.
- Validasi: kode di luar daftar kandidat dibuang oleh kode (bukan hanya
  dilarang di prompt). Retry JSON tetap satu kali.

### 5. Penggabungan & level trading

- `skor.total` = 60% skor teknikal + 40% skorBerita, dihitung kode.
- `hargaTerkini` = close dari Yahoo, ditampilkan beserta jam bar terakhir.
- Level trading (dihitung kode, dibulatkan ke fraksi harga IDX):
  - entry = close
  - target = close + 0.7 × ATR14
  - cutloss = close − 0.7 × ATR14
  - Fraksi harga: < 200 → 1; 200–<500 → 2; 500–<2.000 → 5;
    2.000–<5.000 → 10; ≥ 5.000 → 25.
- Urutan kartu: skor total menurun.

### 6. Skema hasil — `lib/schema.ts`

Perubahan utama dari skema lama:

- `hargaTerkini`: number (rupiah), plus `waktuHarga` (string WIB).
- `skor`: `{ total, teknikal, berita }`.
- `teknikal`: `{ perubahanHariIni, posisiPenutupan, rasioVolume, ma20 }`
  untuk ditampilkan di kartu.
- `trading.entry/target/cutloss`: number.
- `kandidatGugur`: kandidat top-10 yang tidak dipilih Gemini, dengan alasan.
- Skema dipisah: `KeputusanGeminiSchema` (yang dikembalikan Gemini) dan
  `HasilAnalisisSchema` (yang dikirim ke frontend setelah digabung).

Riwayat localStorage memakai kunci baru `sahamcuan-riwayat-v2`; riwayat lama
diabaikan (bentuknya tidak cocok lagi).

### 7. Rapor — `lib/rapor.ts`, `app/api/rapor/route.ts`

Penyimpanan: file JSON lokal `data/rapor.json` di server (ditambahkan ke
`.gitignore`). Server lokal satu pengguna, jadi file cukup; tulis atomik
(tulis file sementara lalu rename).

Isi per entri:

```
{ tanggal: "YYYY-MM-DD", kode, jenis: "pick" | "kandidat",
  hargaBeli, skorTotal | null, skorTeknikal,
  dinilai: false, closeBesok?, highBesok?, tanggalBesok?,
  returnPersen?, naik? }
```

- Setiap analisis mencatat **pick** (≤3) dan **kandidat** top-10 lainnya.
  Ini memungkinkan perbandingan: apakah pilihan AI lebih baik dari saringan
  teknikal saja?
- Hanya run dengan skenario `penutupan-hari-ini` (hari bursa, sebelum
  15:50 WIB) yang dicatat — itu satu-satunya run yang cocok dengan strategi
  "beli di penutupan". Run di luar itu tetap ditampilkan, dengan keterangan
  kecil "tidak masuk rapor".
- Analisis berulang di hari yang sama menimpa entri hari itu (kunci:
  tanggal + kode + jenis) — hanya run terakhir yang dihitung.
- `hargaBeli` = close bar hari ini saat run (±harga beli di pre-closing).
- Penilaian: `GET /api/rapor` mencari entri `dinilai: false` yang tanggalnya
  sudah lewat, mengambil data Yahoo kode itu, mencari **bar pertama setelah
  tanggal beli** (otomatis melewati libur), dan bar itu harus sudah final
  (tanggalnya < hari ini WIB, atau hari ini setelah 16:15). Isi
  `closeBesok`, `highBesok`, `returnPersen = (closeBesok − hargaBeli) /
  hargaBeli`, `naik = closeBesok > hargaBeli`.
- Ringkasan yang dikembalikan:
  - Pick AI: jumlah dinilai, % naik, rata-rata return, % yang sempat
    menyentuh target (highBesok ≥ target).
  - Kandidat saringan (bukan pick): % naik, rata-rata return.
  - IHSG pada hari-hari yang sama: % naik, rata-rata return (pembanding).
  - 20 pick terakhir (tanggal, kode, harga beli, close besok, return).

### 8. UI

- Kartu saham: harga dari bursa + jam data, skor total besar, dua bar
  (Teknikal 60%, Berita 40%), baris angka teknikal kecil, alasan bersumber,
  entry/target/cutloss angka rupiah, risiko.
- Panel **Rapor** di bawah hasil (dimuat saat halaman dibuka):

```
Rapor (beli penutupan → jual besok)
Pick AI       12 dinilai   58% naik   rata-rata +0.4%
Saringan saja 40 dinilai   52% naik   rata-rata +0.1%
IHSG          12 hari      50% naik   rata-rata +0.0%
[▸ 20 pick terakhir]
```

  Bila belum ada data: "Rapor mulai terisi setelah hari bursa berikutnya."
- Teks bobot lama (Katalis 30% dst.) dihapus.

### Error handling

- Yahoo gagal total / <50% → pesan Indonesia, tanpa memanggil Gemini.
- Gemini gagal → tetap kembalikan error seperti sekarang (pesan 401/403/429
  dipertahankan). Rapor tidak ditulis untuk run yang gagal.
- `data/rapor.json` rusak → dicadangkan ke `rapor.rusak-<waktu>.json`, mulai
  baru, aplikasi tetap jalan.

### Testing

- Unit test (Vitest) dengan data bar buatan:
  indikator (MA, ATR, posisi penutupan, rasio volume), setiap aturan saringan,
  skor teknikal, pembulatan fraksi harga, penggabungan skor, pembuangan kode
  di luar daftar, penilaian rapor (lewat libur, bar belum final, timpa run
  hari yang sama), ringkasan rapor.
- Parser respons Yahoo dites dengan fixture JSON (termasuk nilai `null`).
- Panggilan Yahoo dan Gemini sungguhan tidak dites otomatis; verifikasi manual
  satu run nyata di akhir.

## Keputusan desainer (bukan dari pengguna — boleh dikoreksi)

- Ambang saringan, bobot skor teknikal, dan campuran 60% teknikal / 40% berita.
- Target/cutloss ±0.7 × ATR14.
- Rapor hanya mencatat run `penutupan-hari-ini`.
- Rapor juga mencatat kandidat yang tidak dipilih, sebagai pembanding.
- Penyimpanan rapor di file lokal `data/rapor.json`.

## Diserahkan ke builder

- Daftar kode LQ45 + IDX80 periode berjalan (verifikasi tiap kode ada di
  Yahoo).
- Detail normalisasi komponen skor teknikal selama mengikuti bobot di atas.
- Tata letak detail panel rapor dan kartu, mengikuti gaya dark mode yang ada.

## Catatan kejujuran

Perubahan ini membuat pilihan lebih disiplin dan terukur, bukan menjamin
untung. Ambang saringan adalah titik awal yang masuk akal, bukan hasil uji
historis. Rapor adalah alat untuk menilai dan menyetel ulang ambang itu
berdasarkan hasil nyata.
