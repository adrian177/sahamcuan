import { describe, expect, test } from "vitest";
import { bulatkanFraksi, fraksiHarga, levelTrading, skorTotal } from "@/lib/trading";

describe("fraksi harga IDX", () => {
  test.each([
    [150, 1],
    [200, 2],
    [499, 2],
    [500, 5],
    [1995, 5],
    [2000, 10],
    [4990, 10],
    [5000, 25],
  ])("fraksi %d → %d", (h, f) => expect(fraksiHarga(h)).toBe(f));

  test("bulatkan ke fraksi terdekat", () => {
    expect(bulatkanFraksi(1003)).toBe(1005);
    expect(bulatkanFraksi(6012)).toBe(6000);
  });
});

describe("level trading", () => {
  test("±0.7 ATR dibulatkan ke fraksi", () => {
    expect(levelTrading(1000, 30)).toEqual({ entry: 1000, target: 1020, cutloss: 980 });
  });
});

describe("skor total", () => {
  test("60% teknikal + 40% berita", () => expect(skorTotal(80, 50)).toBe(68));
});
