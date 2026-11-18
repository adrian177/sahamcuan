import { NextResponse } from "next/server";
import { ambilHarian } from "@/lib/marketData";
import { perbaruiPenilaian, ringkasRapor } from "@/lib/rapor";
import { perbaruiRapor } from "@/lib/raporStore";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  try {
    const rapor = await perbaruiRapor(async (lama) => {
      const { rapor, berubah } = await perbaruiPenilaian(lama, (kode) => ambilHarian(kode), new Date());
      return berubah ? rapor : null;
    });
    return NextResponse.json(ringkasRapor(rapor));
  } catch (e) {
    console.error("Rapor gagal dimuat:", e);
    return NextResponse.json({ pesan: "Rapor tidak dapat dimuat." }, { status: 500 });
  }
}
