import { campaignImageSrc } from "@/lib/campaignEmail";

const TW: Record<string, string> = {
  "orange-400": "#fb923c",
  "orange-500": "#f97316",
  "orange-600": "#ea580c",
  "emerald-400": "#34d399",
  "emerald-600": "#059669",
  "sky-400": "#38bdf8",
  "sky-600": "#0284c7",
  "sky-800": "#075985",
  "cyan-400": "#22d3ee",
  "cyan-600": "#0891b2",
  "indigo-400": "#818cf8",
  "indigo-600": "#4f46e5",
  "yellow-300": "#fde047",
  "yellow-500": "#eab308",
  "amber-400": "#fbbf24",
  "rose-400": "#fb7185",
  "rose-600": "#e11d48",
  "violet-400": "#a78bfa",
  "violet-600": "#7c3aed",
  "teal-400": "#2dd4bf",
  "teal-600": "#0d9488",
  "blue-400": "#60a5fa",
  "blue-600": "#2563eb",
  "gray-400": "#9ca3af",
  "gray-600": "#4b5563",
};

const themeStops = (gradient?: string) => {
  const from = gradient?.match(/from-([a-z]+-\d+)/)?.[1] || "";
  const to = gradient?.match(/to-([a-z]+-\d+)/)?.[1] || "";
  const start = TW[from] || "#1d4ed8";
  const end = TW[to] || start;
  return { start, end };
};

const headerInk = (hex: string) => {
  const value = hex.replace("#", "");
  if (value.length !== 6) return "#ffffff";
  const n = Number.parseInt(value, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72 ? "#1a1a1a" : "#ffffff";
};

const themeHeader = (label: string, gradient?: string, headerColor?: string) => {
  const picked = /^#[0-9a-fA-F]{6}$/.test(headerColor || "") ? String(headerColor) : "";
  const { start, end } = picked ? { start: picked, end: picked } : themeStops(gradient);
  const ink = headerInk(start);
  const mute = ink === "#ffffff" ? "#dbeafe" : "#3f3f46";
  return `<tr>
  <td bgcolor="${start}" style="background-color:${start};background-image:linear-gradient(90deg,${start},${end});padding:22px 28px;font-family:Arial,Helvetica,sans-serif;">
    <p style="margin:0;font-size:12px;letter-spacing:1.6px;text-transform:uppercase;color:${mute};">SWR PRM</p>
    <p style="margin:6px 0 0;font-size:20px;line-height:26px;font-weight:700;color:${ink};">${label}</p>
  </td>
</tr>`;
};

const esc = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const fact = (label: string, value: string) =>
  value
    ? `<tr>
        <td style="padding:12px 16px;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:1px;text-transform:uppercase;font-weight:700;color:#3b82f6;width:130px;vertical-align:middle;background:#eff6ff;border-bottom:1px solid #dbeafe;">${esc(label)}</td>
        <td style="padding:12px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1e3a8a;background:#f8fbff;border-bottom:1px solid #dbeafe;">${value}</td>
      </tr>`
    : "";

export function calendarNewsletter(input: {
  title: string;
  category?: string;
  date?: string;
  timings?: string;
  location?: string;
  mapLink?: string;
  departure?: string;
  arrival?: string;
  description?: string;
  organizer?: string;
  phone?: string;
  nightStay?: boolean;
  imageUrl?: string | null;
  themeGradient?: string;
  headerColor?: string;
}) {
  const title = input.title.trim() || "SWR event";
  const description = (input.description || "").trim();
  const image = campaignImageSrc(input.imageUrl);
  const when = (input.date || "").trim();
  const map = (input.mapLink || "").trim();
  const mapHref = map ? (/^https?:\/\//i.test(map) ? map : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(map)}`) : "";
  const location = (input.location || "").trim();
  const locationHtml = location
    ? `${esc(location)}${mapHref ? `<br /><a href="${esc(mapHref)}" style="color:#2563eb;text-decoration:none;font-weight:700;">Open map</a>` : ""}`
    : mapHref
      ? `<a href="${esc(mapHref)}" style="color:#2563eb;text-decoration:none;font-weight:700;">Open map</a>`
      : "";
  const paragraphs = description
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:26px;color:#3f3f46;">${esc(line)}</p>`)
    .join("");
  const accent = /^#[0-9a-fA-F]{6}$/.test(input.headerColor || "") ? String(input.headerColor) : themeStops(input.themeGradient).start;
  const imageRow = image
    ? `<tr><td style="padding:0;line-height:0;font-size:0;height:240px;overflow:hidden;"><img src="${esc(image)}" alt="${esc(title)}" width="600" height="240" style="display:block;width:100%;max-width:600px;height:240px;object-fit:cover;object-position:center;border:0;" /></td></tr>`
    : "";
  const text = [
    title,
    input.category ? `Category: ${input.category}` : "",
    when ? `Date: ${when}` : "",
    input.timings ? `Timings: ${input.timings}` : "",
    location ? `Location: ${location}` : "",
    input.departure ? `Departure: ${input.departure}` : "",
    input.arrival ? `Arrival: ${input.arrival}` : "",
    input.organizer ? `Organizer: ${input.organizer}` : "",
    input.phone ? `Phone: ${input.phone}` : "",
    `Night stay: ${input.nightStay ? "Yes" : "No"}`,
    description,
    "Confirm your participation: https://www.swr-prm.app",
  ].filter(Boolean).join("\n\n");

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f4f5" style="background:#f4f4f5;">
  <tr>
    <td align="center" style="padding:28px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;">
        ${themeHeader("Calendar", input.themeGradient, input.headerColor)}
        ${imageRow}
        <tr>
          <td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;">
            ${input.category ? `<p style="margin:0 0 16px;"><span style="display:inline-block;background:#fff7ed;color:#c2410c;padding:6px 12px;font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">${esc(input.category)}</span></p>` : ""}
            <h1 style="margin:0 0 16px;font-size:28px;line-height:34px;font-weight:700;color:#18181b;">${esc(title)}</h1>
            ${paragraphs}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #bfdbfe;">
              ${fact("Date", esc(when))}
              ${fact("Timings", esc(input.timings || ""))}
              ${fact("Location", locationHtml)}
              ${fact("Departure", esc(input.departure || ""))}
              ${fact("Arrival", esc(input.arrival || ""))}
              ${fact("Organizer", esc(input.organizer || ""))}
              ${fact("Phone", esc(input.phone || ""))}
              ${fact("Night stay", input.nightStay ? "Yes" : "No")}
            </table>
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:8px 28px 28px;font-family:Arial,Helvetica,sans-serif;">
            <a href="https://www.swr-prm.app" style="display:inline-block;background:${accent};color:${headerInk(accent)};text-decoration:none;font-size:14px;font-weight:700;letter-spacing:0.6px;line-height:20px;padding:14px 22px;">CONFIRM YOUR PARTICIPATION</a>
          </td>
        </tr>
        <tr>
          <td bgcolor="#fafafa" style="padding:16px 28px 20px;background:#fafafa;border-top:1px solid #e4e4e7;font-family:Arial,Helvetica,sans-serif;">
            <p style="margin:0;font-size:12px;line-height:18px;color:#71717a;">SWR PRM · Sent by Asif · asif@adb.org</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  return { text, html };
}
