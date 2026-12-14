// One set of defaults for the general, the controls and Reset.
export const defaults = {
  minIsolation: 24, // 35 alone, about 17 with one friend half an influence radius away
  minPressure: 7,   // enemy proximity plus surround
  maxMarch: 40,     // distances in native pixels
  spacing: 44,
  minGain: 6,
  minNet: 4,
  exposed: 45,
  margin: 10,
  reach: 90,
};
export type EnemyTuning = typeof defaults;
