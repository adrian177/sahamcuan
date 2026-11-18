# Stock Picker IDX

Aplikasi lokal yang merekomendasikan maksimal 3 saham IDX untuk dibeli,
berdasarkan analisis **real-time** memakai **Gemini API + grounding Google
Search** — bukan data statis. Bukan nasihat keuangan; keputusan akhir
sepenuhnya di tangan pengguna.

## Setup

1. `npm install`
2. Salin `.env.local.example` menjadi `.env.local`, isi `GEMINI_API_KEY`
   (buat di https://aistudio.google.com/apikey).
3. `npm run dev` lalu buka http://localhost:3001

> **Catatan tier:** grounding Google Search membutuhkan project Gemini yang
> billing-nya aktif (tier berbayar). Model biasa jalan di free tier, tapi
> pencarian web real-time tidak. Biaya grounding sangat kecil untuk pemakaian
> pribadi. Model default `gemini-flash-latest` (bisa diubah lewat
> `GEMINI_MODEL` di `.env.local`).

## Cara pakai

Jalankan pada **15:30–15:45 WIB** hari bursa (jendela ideal), klik
**Cari Saham Terbaik**, tunggu ±1–2 menit. Hanya run di jendela ini (sebelum 15:50) yang masuk rapor. Di luar jam itu aplikasi tetap
jalan dengan peringatan yang sesuai (mis. pasar tutup → analisis diarahkan
untuk pembukaan hari bursa berikutnya).

## Cara kerja

Alur "data dulu, AI belakangan":

1. **Data bursa.** `POST /api/analyze` mengambil data harian 6 bulan ±95 saham
   likuid (LQ45/IDX80, daftar di `lib/universe.ts`) dan IHSG dari Yahoo
   Finance (gratis, tertunda ±10–15 menit).
2. **Saringan teknikal** (`lib/screener.ts`). Saham hanya lolos bila harga di
   atas MA20 yang sedang naik, perubahan hari ini −1% s.d. +7%, tidak turun
   >5% dalam 3 hari, penutupan kuat, volume di atas rata-rata, dan nilai
   transaksi ≥ Rp 20 miliar/hari. 10 teratas lanjut ke langkah berikut. Bila
   tidak ada yang lolos, Gemini tidak dipanggil.
3. **Gemini + Google Search** memeriksa berita/katalis/risiko kandidat dan
   memilih maksimal 3 — hanya dari daftar kandidat.
4. **Angka dihitung kode**: harga dari bursa, skor total = 60% teknikal + 40%
   berita, target/cutloss = harga ± 0,7 × ATR14, dibulatkan ke fraksi IDX.
5. **Rapor akurasi**: run sebelum 15:50 WIB di hari bursa dicatat ke
   `data/rapor.json` (pick AI, kandidat lain, IHSG). Setelah hari bursa
   berikutnya tutup, `GET /api/rapor` menilai apakah harga naik dan
   menampilkan perbandingan Pick AI vs Saringan saja vs IHSG.

Riwayat 5 pencarian terakhir tersimpan di browser (kunci
`sahamcuan-riwayat-v2`; riwayat versi lama tidak terbawa).

## Perintah

- `npm run dev` — jalankan server lokal
- `npm test` — unit test (Vitest)
- `npx tsc --noEmit` — pemeriksaan tipe

Spec & rencana: `docs/superpowers/specs/`, `docs/superpowers/plans/`.

## Disclaimer

Aplikasi ini **bukan nasihat keuangan**. Data diambil dari sumber publik yang
bisa tertunda atau tidak akurat. Level entry/target/cutloss berasal dari analis
pihak ketiga. Segala keputusan beli/jual dan risikonya sepenuhnya menjadi
tanggung jawab pengguna.
