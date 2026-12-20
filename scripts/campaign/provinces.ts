// The 48 provinces in RP.EXE's order, and what their people are born to (DS:1F64-202B): swordsmanship, generalship, honour, land.
import type { ProvinceValues } from "./rules.ts";

export const provinces = {
  Satsuma: [24, 104, 72, 56], Hizen: [72, 24, 56, 104], Higo: [88, 72, 56, 40], Hyuga: [72, 72, 40, 72],
  Chikuzen: [40, 56, 88, 72], Bungo: [72, 88, 72, 24], Iyo: [104, 40, 56, 56], Tosa: [56, 72, 88, 40],
  Sanuki: [56, 56, 56, 88], Nagato: [104, 24, 56, 72], Suwo: [24, 24, 104, 104], Iwami: [40, 72, 72, 72],
  Aki: [88, 104, 40, 24], Izumo: [88, 24, 72, 72], Bingo: [56, 88, 40, 72], Hoki: [56, 40, 72, 88],
  Bitchu: [72, 72, 72, 40], Mimasaka: [24, 72, 88, 72], Bizen: [88, 88, 40, 40], Inaba: [72, 24, 72, 88],
  Harima: [40, 56, 104, 56], Tango: [104, 40, 24, 88], Tamba: [40, 56, 56, 104], Settsu: [72, 104, 24, 56],
  Izumi: [104, 24, 72, 56], Kii: [72, 40, 72, 72], Yamato: [88, 72, 24, 72], Omi: [72, 88, 40, 56],
  Ise: [72, 40, 56, 88], Echizen: [40, 88, 88, 40], Mino: [88, 104, 40, 40], Mikawa: [24, 104, 104, 24],
  Kaga: [88, 40, 72, 56], Hida: [24, 72, 72, 88], Etchu: [72, 72, 40, 72], Shinano: [104, 56, 40, 56],
  Totomi: [40, 40, 120, 56], Suruga: [40, 24, 104, 88], Izu: [120, 72, 24, 40], Kai: [24, 120, 72, 40],
  Sagami: [88, 104, 24, 56], Echigo: [24, 104, 88, 40], Kozuke: [40, 72, 88, 56], Musashi: [88, 40, 40, 88],
  Shimosa: [88, 72, 72, 24], Hitachi: [56, 40, 56, 104], Mutsu: [40, 56, 40, 120], Dewa: [72, 56, 72, 56],
} as const satisfies Record<string, ProvinceValues>;
export type Province = keyof typeof provinces;
