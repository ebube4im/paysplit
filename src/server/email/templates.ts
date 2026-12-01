/**
 * Transactional email templates: small, dependency-free HTML with an escaped text body.
 * Never put full BVN/NIN/account numbers in an email (PLAN.md §7).
 */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface LayoutInput {
  subject: string;
  heading: string;
  paragraphs: string[]; // plain text, escaped here
  cta?: { label: string; url: string };
  footnote?: string;
}

export function renderEmail({
  subject,
  heading,
  paragraphs,
  cta,
  footnote,
}: LayoutInput): RenderedEmail {
  const p = paragraphs
    .map((t) => `<p style="margin:0 0 16px;line-height:1.5;color:#323232">${escapeHtml(t)}</p>`)
    .join("");
  const button = cta
    ? `<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="background:#1f6493;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">${escapeHtml(cta.label)}</a></p>`
    : "";
  const foot = footnote
    ? `<p style="margin:24px 0 0;font-size:12px;color:#5f5f5f">${escapeHtml(footnote)}</p>`
    : "";
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f7f7f7;font-family:Inter,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td>
<p style="margin:0 0 24px;font-weight:700;font-size:18px;color:#0f324a">PaySplit</p>
<h1 style="margin:0 0 16px;font-size:20px;color:#000000">${escapeHtml(heading)}</h1>
${p}${button}${foot}
</td></tr></table>
<p style="font-size:12px;color:#5f5f5f;margin-top:16px">You are receiving this because you have a PaySplit account.</p>
</td></tr></table></body></html>`;
  const text = [
    heading,
    "",
    ...paragraphs,
    ...(cta ? ["", `${cta.label}: ${cta.url}`] : []),
    ...(footnote ? ["", footnote] : []),
  ].join("\n");
  return { subject, html, text };
}
