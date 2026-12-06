import { EVENT_COLOR_DEFAULT, headerInk } from "@/lib/eventColors";

export const emailBrandHeader = (label: string, color = EVENT_COLOR_DEFAULT) => {
  const ink = headerInk(color);
  const mute = ink === "#ffffff" ? "#d6e4ff" : "#3f3f46";
  return `<tr>
  <td bgcolor="${color}" style="background:${color};padding:22px 28px;font-family:Arial,Helvetica,sans-serif;">
    <p style="margin:0;font-size:12px;letter-spacing:1.6px;text-transform:uppercase;color:${mute};">SWR PRM</p>
    <p style="margin:6px 0 0;font-size:20px;line-height:26px;font-weight:700;color:${ink};">${label}</p>
  </td>
</tr>`;
};

const SITE = "https://prm-swr.vercel.app";

const esc = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const campaignImageSrc = (url?: string | null) => {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("/")) return `${SITE}${raw}`;
  return raw;
};

export function campaignNewsletter(input: {
  title: string;
  description: string;
  category: string;
  goal?: string | number | null;
  imageUrl?: string | null;
  headerColor?: string;
}) {
  const title = input.title.trim();
  const description = input.description.trim();
  const category = input.category.trim() || "Campaign";
  const goalNumber = Number(String(input.goal ?? "").replace(/,/g, ""));
  const goalLabel = Number.isFinite(goalNumber) && goalNumber > 0 ? `PKR ${goalNumber.toLocaleString("en-US")}` : "";
  const image = campaignImageSrc(input.imageUrl);
  const paragraphs = description
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:26px;color:#3f3f46;">${esc(line)}</p>`)
    .join("");

  const headerColor = /^#[0-9a-fA-F]{6}$/.test(input.headerColor || "") ? String(input.headerColor) : EVENT_COLOR_DEFAULT;
  const contributeUrl = "https://www.swr-prm.app";
  const text = [description, `Category: ${category}`, goalLabel ? `Fundraising goal: ${goalLabel}` : "", `Contribute now! ${contributeUrl}`].filter(Boolean).join("\n\n");

  const imageRow = image
    ? `<tr><td style="padding:0;line-height:0;font-size:0;height:240px;overflow:hidden;"><img src="${esc(image)}" alt="${esc(title)}" width="600" height="240" style="display:block;width:100%;max-width:600px;height:240px;object-fit:cover;object-position:center;border:0;" /></td></tr>`
    : "";

  const goalRow = goalLabel
    ? `<tr>
          <td style="padding:0 28px 28px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#fff7ed" style="background:#fff7ed;border:1px solid #ffedd5;">
              <tr>
                <td style="padding:18px 20px;font-family:Arial,Helvetica,sans-serif;">
                  <p style="margin:0;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#c2410c;">Fundraising goal</p>
                  <p style="margin:6px 0 0;font-size:28px;line-height:32px;font-weight:700;color:#9a3412;">${esc(goalLabel)}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
    : "";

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
        ${emailBrandHeader("Contributor Campaign", headerColor)}
        ${imageRow}
        <tr>
          <td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;">
            <p style="margin:0 0 16px;">
              <span style="display:inline-block;background:#fff7ed;color:#c2410c;padding:6px 12px;font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">${esc(category)}</span>
            </p>
            <h1 style="margin:0 0 16px;font-size:28px;line-height:34px;font-weight:700;color:#18181b;">${esc(title)}</h1>
            ${paragraphs}
          </td>
        </tr>
        ${goalRow}
        <tr>
          <td align="left" style="padding:4px 28px 28px;font-family:Arial,Helvetica,sans-serif;">
            <a href="${contributeUrl}" style="display:inline-block;background:${headerColor};color:${headerInk(headerColor)};text-decoration:none;font-size:16px;font-weight:700;line-height:20px;padding:14px 28px;">Contribute now!</a>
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
