export const ACCENT_THEMES = [
  { id: "royal-violet", name: "Clinical Violet", primary: "#6941C6", text: "#FFFFFF" },
  { id: "ocean-blue", name: "Ocean Blue", primary: "#2563EB", text: "#FFFFFF" },
  { id: "emerald-green", name: "Emerald Green", primary: "#047857", text: "#FFFFFF" },
  { id: "rose-pink", name: "Rose Pink", primary: "#D94F91", text: "#000000" },
  { id: "ruby-red", name: "Ruby Red", primary: "#D94343", text: "#000000" },
  { id: "sunset-orange", name: "Sunset Orange", primary: "#E77B32", text: "#000000" },
  { id: "golden-amber", name: "Golden Amber", primary: "#B98216", text: "#000000" },
  { id: "teal-fresh", name: "Teal Fresh", primary: "#159C9C", text: "#000000" },
  { id: "royal-indigo", name: "Royal Indigo", primary: "#4654B8", text: "#FFFFFF" },
  { id: "graphite-black", name: "Graphite Slate", primary: "#475569", text: "#FFFFFF" },
  { id: "sapphire-gold", name: "Sapphire Gold", primary: "#C5A46D", text: "#14243D" },
  { id: "teal-copper", name: "Teal Copper", primary: "#123B40", text: "#FFFFFF" },
  { id: "imperial-ruby", name: "Imperial Ruby", primary: "#8B304B", text: "#FFFFFF" },
] as const;

export type AccentThemeId = (typeof ACCENT_THEMES)[number]["id"];
export const DEFAULT_ACCENT_THEME: AccentThemeId = "royal-violet";
export const ACCENT_THEME_STORAGE_KEY = "gbk-healthcare:appearance:v1";

export function isAccentThemeId(value: unknown): value is AccentThemeId {
  return ACCENT_THEMES.some((theme) => theme.id === value);
}
