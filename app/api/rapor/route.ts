import { NextResponse } from "next/server";
import { ambilHarian } from "@/lib/marketData";
import { perbaruiPenilaian, ringkasRapor } from "@/lib/rapor";
import { bacaRapor, tulisRapor } from "@/lib/raporStore";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  try {
    const { rapor, berubah } = await perbaruiPenilaian(await bacaRapor(), (kode) => ambilHarian(kode), new Date());
    if (berubah) await tulisRapor(rapor);
    return NextResponse.json(ringkasRapor(rapor));
  } catch (e) {
    console.error("Rapor gagal dimuat:", e);
    return NextResponse.json({ pesan: "Rapor tidak dapat dimuat." }, { status: 500 });
  }
}
