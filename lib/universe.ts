// Universe saham yang dipindai: konstituen LQ45 + IDX80 dan saham likuid
// sejenis, tanpa sufiks .JK. Setiap kode sudah dicek tersedia di Yahoo Finance.
//
// PENGINGAT: BEI mengevaluasi ulang LQ45/IDX80 secara berkala (mayor tiap
// Februari & Agustus, minor tiap Mei & November). Perbarui daftar ini setelah
// pengumuman rebalancing. Saham yang tidak likuid tetap tersaring otomatis oleh
// aturan nilai transaksi minimum di lib/screener.ts.
export const PERIODE_UNIVERSE = "November 2026 – Januari 2027 (disusun 18 Nov 2026)";

export const UNIVERSE: readonly string[] = [
  "AADI", "AALI", "ACES", "ADMR", "ADRO", "AKRA", "AMMN", "AMRT", "ANTM", "ARCI",
  "ARTO", "ASII", "AUTO", "AVIA", "BBCA", "BBNI", "BBRI", "BBTN", "BDMN", "BFIN",
  "BMRI", "BNGA", "BRIS", "BRMS", "BRPT", "BREN", "BSDE", "BTPS", "BUKA", "CMRY",
  "CPIN", "CTRA", "CUAN", "DEWA", "DOID", "DSSA", "ELSA", "EMTK", "ENRG", "ERAA",
  "ESSA", "EXCL", "GGRM", "GOTO", "HEAL", "HMSP", "HRUM", "ICBP", "INCO", "INDF",
  "INDY", "INKP", "INTP", "ISAT", "ITMG", "JPFA", "JSMR", "KLBF", "LSIP", "MAPA",
  "MAPI", "MBMA", "MDKA", "MEDC", "MIDI", "MIKA", "MPMX", "MTEL", "MYOR", "NCKL",
  "NISP", "PANI", "PGAS", "PGEO", "PNLF", "PSAB", "PTBA", "PTPP", "PWON", "RAJA",
  "SCMA", "SIDO", "SILO", "SMGR", "SMRA", "SMSM", "SRTG", "TAPG", "TINS", "TKIM",
  "TLKM", "TOWR", "TPIA", "UNTR", "UNVR",
];
