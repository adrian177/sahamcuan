// Level trading dihitung dari volatilitas (ATR), dibulatkan ke fraksi harga IDX.

export const FAKTOR_ATR = 0.7;

export function fraksiHarga(harga: number): number {
  if (harga < 200) return 1;
  if (harga < 500) return 2;
  if (harga < 2000) return 5;
  if (harga < 5000) return 10;
  return 25;
}

export function bulatkanFraksi(harga: number): number {
  const f = fraksiHarga(harga);
  return Math.round(harga / f) * f;
}

export function levelTrading(close: number, atr14: number): { entry: number; target: number; cutloss: number } {
  return {
    entry: close,
    target: bulatkanFraksi(close + FAKTOR_ATR * atr14),
    cutloss: bulatkanFraksi(close - FAKTOR_ATR * atr14),
  };
}

export function skorTotal(teknikal: number, berita: number): number {
  return Math.round(0.6 * teknikal + 0.4 * berita);
}
