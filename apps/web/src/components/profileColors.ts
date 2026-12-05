/** The colours a profile card can have. Each person picks one; until then they get one from their id. */
export const PROFILE_COLORS = [
  { id: 'violet', name: 'Violet', hex: '#6d4dff' },
  { id: 'blue', name: 'Blue', hex: '#2f6bff' },
  { id: 'sky', name: 'Sky', hex: '#0b8bd9' },
  { id: 'teal', name: 'Teal', hex: '#0d9488' },
  { id: 'green', name: 'Green', hex: '#0f9f7a' },
  { id: 'orange', name: 'Orange', hex: '#c2410c' },
  { id: 'coral', name: 'Coral', hex: '#ff6b4a' },
  { id: 'red', name: 'Red', hex: '#e11d48' },
  { id: 'pink', name: 'Pink', hex: '#ff4f8b' },
  { id: 'purple', name: 'Purple', hex: '#9333ea' },
  { id: 'night', name: 'Night', hex: '#1d2140' },
] as const;

export type ProfileColorId = (typeof PROFILE_COLORS)[number]['id'];

export const isProfileColor = (id: string | null | undefined): id is ProfileColorId => PROFILE_COLORS.some((c) => c.id === id);

/** A stable pick from a string: the same person, the same colour. */
export function defaultProfileColor(seed: string): ProfileColorId {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return PROFILE_COLORS[(h >>> 0) % PROFILE_COLORS.length]!.id;
}

export const profileColorHex = (id: ProfileColorId) => PROFILE_COLORS.find((c) => c.id === id)!.hex;
