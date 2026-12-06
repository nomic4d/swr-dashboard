export const EVENT_COLOR_DEFAULT = "#002569";

export const EVENT_COLORS = [
  "#002569",
  "#007DB7",
  "#0189C6",
  "#13AFE1",
  "#008DC2",
  "#0099D7",
  "#00B7C9",
  "#8DC740",
  "#C8DB2C",
  "#F4E603",
  "#FDB515",
  "#F57F28",
  "#E85429",
];

export const readThemeColor = (event?: { description?: string | null } | null) => {
  const raw = typeof event?.description === "string" ? event.description : "";
  const match = raw.match(/Theme Color:\s*(#[0-9a-fA-F]{6})/i);
  return match?.[1] || "";
};

export const headerInk = (hex: string) => {
  const value = hex.replace("#", "");
  if (value.length !== 6) return "#ffffff";
  const n = Number.parseInt(value, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72 ? "#1a1a1a" : "#ffffff";
};
