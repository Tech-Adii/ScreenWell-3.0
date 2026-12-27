export const toneIds = [
  'soft',
  'wood',
  'clear',
  'meadow',
  'harp',
  'cloud',
  'pearl',
  'bamboo',
  'dusk',
  'morning',
] as const;
export type Tone = (typeof toneIds)[number];
export const toneNames: Record<Tone, string> = {
  soft: 'Soft water drop',
  wood: 'Wooden keys',
  clear: 'Clear bells',
  meadow: 'Meadow',
  harp: 'Little harp',
  cloud: 'Cloud',
  pearl: 'Pearl',
  bamboo: 'Bamboo',
  dusk: 'Dusk',
  morning: 'Morning light',
};
