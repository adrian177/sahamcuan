import { GoogleGenAI } from "@google/genai";
import { KeputusanGeminiSchema, ekstrakJson, type KeputusanGemini } from "@/lib/schema";
import { skenario, formatWIB } from "@/lib/marketHours";
import type { Kandidat } from "@/lib/screener";

const PROMPT_SISTEM = `Kamu adalah analis pasar saham Indonesia (IDX) yang teliti dan konservatif. Pengguna membeli saham di sesi penutupan lalu menjualnya keesokan harinya.

Kandidat di tabel SUDAH lolos saringan teknikal dari data bursa (tren di atas MA20, penutupan kuat, volume di atas rata-rata, likuid). Tugasmu BUKAN menilai grafik, tetapi memeriksa BERITA dan RISIKO tiap kandidat, lalu memilih MAKSIMAL 3 yang paling layak dibeli untuk dijual besok.

LANGKAH (gunakan Google Search untuk data terbaru):
1. Untuk setiap kandidat, cari berita berumur maksimal 3 hari: aksi korporasi (buyback, dividen, akuisisi, rights issue), laporan keuangan, rekomendasi sekuritas, kebijakan pemerintah, masalah hukum.
2. Cari kondisi pasar hari ini: arah IHSG, support/resistance, net buy/sell asing, sentimen global (komoditas, bursa Asia, geopolitik).
3. BUANG kandidat dengan berita negatif material: laporan rugi atau laba anjlok, suspensi/UMA, rights issue atau aksi korporasi yang menekan harga, masalah hukum, cum date dividen yang membuat harga besok turun. Catat di "ditolak" beserta alasannya.
4. Pilih MAKSIMAL 3 HANYA dari kode di tabel. Boleh memilih kurang dari 3, bahkan NOL, bila berita tidak meyakinkan — jelaskan di "catatan". JANGAN memaksakan pilihan.
5. Beri "skorBerita" 0-100 per pilihan: seberapa kuat berita/katalis mendukung kenaikan besok (50 = netral/tidak ada berita berarti).

SUMBER:
- HANYA kutip: CNBC Indonesia, Bloomberg Technoz, Investor.id, Kontan, Bisnis.com, IDX Channel, Emitennews, dan riset resmi sekuritas.
- ABAIKAN: forum, Stockbit trending, Telegram, media sosial, artikel tanpa nama analis/sekuritas.
- Jika sumber saling bertentangan, tampilkan KEDUA sisi di "risiko".
- Setiap alasan WAJIB menyebut sumber dan tanggal.

DILARANG menulis harga, entry, target, atau cutloss — semua angka itu dihitung sistem dari data bursa.

FORMAT KELUARAN — setelah selesai riset, akhiri responsmu dengan SATU blok JSON valid (tanpa teks apa pun setelahnya) berstruktur persis:
{
  "kondisiPasar": { "arahIhsg": "...", "support": "...", "resistance": "...", "netAsing": "...", "sentimenGlobal": "..." },
  "pilihan": [
    {
      "kode": "XXXX",
      "skorBerita": 0-100,
      "alasan": [{ "poin": "...", "sumber": "...", "tanggal": "..." }],
      "risiko": ["..."]
    }
  ],
  "ditolak": [{ "kode": "XXXX", "alasan": "..." }],
  "catatan": "opsional — wajib diisi bila pilihan kosong"
}
Seluruh isi teks dalam bahasa Indonesia.`;

const fmt = (x: number, d = 1) => x.toFixed(d);

export function buatPromptPengguna(now: Date, kandidat: Kandidat[]): string {
  const sk = skenario(now);
  const baris = kandidat
    .map(
      (k) =>
        `| ${k.kode} | ${k.nama} | ${k.indikator.close} | ${fmt(k.indikator.perubahanHariIni)}% | ${fmt(
          k.indikator.posisiPenutupan * 100,
          0,
        )}% | ${fmt(k.indikator.rasioVolume)}x | ${k.skorTeknikal} |`,
    )
    .join("\n");
  return `Waktu saat ini: ${formatWIB(now)}. Skenario analisis: ${sk} (${
    sk === "penutupan-hari-ini"
      ? "beli di sesi penutupan hari ini, jual besok"
      : "pasar sedang tutup — beli di pembukaan hari bursa berikutnya"
  }).

Kandidat yang lolos saringan teknikal:
| Kode | Nama | Close | Perubahan hari ini | Posisi penutupan | Rasio volume | Skor teknikal |
|---|---|---|---|---|---|---|
${baris}

Periksa berita tiap kandidat dan pilih maksimal 3 HANYA dari tabel di atas.`;
}

function normalisasiKode(kode: string): string {
  return kode.trim().toUpperCase().replace(/\.JK$/, "");
}

export function saringPilihan(k: KeputusanGemini, kodeKandidat: string[]): KeputusanGemini {
  const sah = new Set(kodeKandidat);
  const sudah = new Set<string>();
  const pilihan = k.pilihan
    .map((p) => ({ ...p, kode: normalisasiKode(p.kode) }))
    .filter((p) => {
      if (!sah.has(p.kode) || sudah.has(p.kode)) return false;
      sudah.add(p.kode);
      return true;
    })
    .slice(0, 3);
  const ditolak = k.ditolak.map((d) => ({ ...d, kode: normalisasiKode(d.kode) }));
  return { ...k, pilihan, ditolak };
}

async function sekaliJalan(ai: GoogleGenAI, promptPengguna: string): Promise<KeputusanGemini> {
  const res = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL ?? "gemini-flash-latest",
    contents: promptPengguna,
    config: {
      systemInstruction: PROMPT_SISTEM,
      // Grounding Google Search — memberi Gemini akses berita terkini.
      // Mode responseSchema/JSON tidak kompatibel dengan tools, jadi JSON
      // diminta lewat prompt lalu divalidasi dengan Zod di bawah.
      tools: [{ googleSearch: {} }],
    },
  });
  const teks = res.text ?? "";
  try {
    return KeputusanGeminiSchema.parse(ekstrakJson(teks));
  } catch (e) {
    console.error("Validasi keputusan Gemini gagal:", e);
    throw new Error("format JSON dari Gemini tidak valid atau tidak sesuai skema");
  }
}

export async function mintaKeputusan(kandidat: Kandidat[], now: Date): Promise<KeputusanGemini> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const prompt = buatPromptPengguna(now, kandidat);
  let keputusan: KeputusanGemini;
  try {
    keputusan = await sekaliJalan(ai, prompt);
  } catch (e) {
    // Hanya JSON tidak valid yang di-retry sekali; error API/jaringan dilempar apa adanya.
    if (e instanceof Error && e.message.startsWith("format JSON")) {
      keputusan = await sekaliJalan(ai, prompt);
    } else {
      throw e;
    }
  }
  return saringPilihan(
    keputusan,
    kandidat.map((k) => k.kode),
  );
}
