"use client";

import { useEffect, useState } from "react";
import type { RingkasanKelompok, RingkasanRapor } from "@/lib/rapor";

const angka = (x: number | null, d = 0) => (x == null ? "–" : x.toLocaleString("id-ID", { maximumFractionDigits: d }));
const persenReturn = (x: number | null) => (x == null ? "–" : `${x > 0 ? "+" : ""}${angka(x, 2)}%`);

function Baris({ label, k, satuan }: { label: string; k: RingkasanKelompok; satuan: string }) {
  return (
    <tr className="border-t border-zinc-800">
      <td className="py-1.5 text-zinc-300">{label}</td>
      <td className="py-1.5 text-right tabular-nums text-zinc-400">
        {k.dinilai} {satuan}
      </td>
      <td className="py-1.5 text-right tabular-nums">{k.persenNaik == null ? "–" : `${angka(k.persenNaik)}% naik`}</td>
      <td
        className={`py-1.5 text-right tabular-nums ${
          (k.rataReturn ?? 0) > 0 ? "text-emerald-400" : (k.rataReturn ?? 0) < 0 ? "text-rose-400" : "text-zinc-300"
        }`}
      >
        {persenReturn(k.rataReturn)}
      </td>
    </tr>
  );
}

export default function RaporPanel({ muatUlang }: { muatUlang: number }) {
  const [rapor, setRapor] = useState<RingkasanRapor | null>(null);
  const [galat, setGalat] = useState(false);
  const [buka, setBuka] = useState(false);

  useEffect(() => {
    let batal = false;
    fetch("/api/rapor")
      .then(async (res) => {
        if (!res.ok) throw new Error();
        return (await res.json()) as RingkasanRapor;
      })
      .then((r) => {
        if (!batal) {
          setRapor(r);
          setGalat(false);
        }
      })
      .catch(() => !batal && setGalat(true));
    return () => {
      batal = true;
    };
  }, [muatUlang]);

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 text-sm">
      <h2 className="mb-2 font-semibold text-[#06b6d4]">Rapor (beli penutupan → jual besok)</h2>
      {galat ? (
        <p className="text-xs text-zinc-500">Rapor tidak dapat dimuat.</p>
      ) : !rapor ? (
        <p className="text-xs text-zinc-500">Memuat rapor…</p>
      ) : rapor.pick.dinilai === 0 && rapor.kandidat.dinilai === 0 ? (
        <p className="text-xs text-zinc-400">
          Rapor mulai terisi setelah hari bursa berikutnya.
          {rapor.terakhir.length > 0 && ` (${rapor.terakhir.length} pick menunggu dinilai)`}
        </p>
      ) : (
        <>
          <table className="w-full">
            <tbody>
              <Baris label="Pick AI" k={rapor.pick} satuan="dinilai" />
              <Baris label="Saringan saja" k={rapor.kandidat} satuan="dinilai" />
              <Baris label="IHSG (hari sama)" k={rapor.ihsg} satuan="hari" />
            </tbody>
          </table>
          {rapor.pick.tidakTernilai > 0 && (
            <p className="mt-2 text-xs text-amber-400">
              {rapor.pick.tidakTernilai} pick tidak ternilai (tidak diperdagangkan di hari bursa berikutnya,
              mis. suspensi) — tidak masuk persentase.
            </p>
          )}
          {rapor.pick.persenSentuhTarget != null && (
            <p className="mt-2 text-xs text-zinc-500">
              {angka(rapor.pick.persenSentuhTarget)}% pick sempat menyentuh target keesokan harinya.
            </p>
          )}
          <button onClick={() => setBuka((x) => !x)} className="mt-3 text-xs font-semibold text-zinc-400">
            {buka ? "▾" : "▸"} {rapor.terakhir.length} pick terakhir
          </button>
          {buka && (
            <ul className="mt-2 space-y-1 text-xs text-zinc-400">
              {rapor.terakhir.map((e) => (
                <li key={`${e.tanggal}-${e.kode}`} className="flex justify-between gap-2 tabular-nums">
                  <span>
                    {e.tanggal} <span className="font-semibold text-zinc-300">{e.kode}</span> beli{" "}
                    {e.hargaBeli.toLocaleString("id-ID")}
                  </span>
                  <span
                    className={
                      e.tidakTernilai ? "text-amber-400" : e.dinilai ? (e.naik ? "text-emerald-400" : "text-rose-400") : "text-zinc-500"
                    }
                  >
                    {e.tidakTernilai
                      ? "tidak ternilai"
                      : e.dinilai
                      ? `besok ${e.closeBesok?.toLocaleString("id-ID")} (${persenReturn(e.returnPersen ?? null)})`
                      : "menunggu"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
