import type { Selectable } from "kysely";
import type { TaxInvoice } from "../../db-types.ts";
import { env } from "../../env.ts";

const safe = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const rupees = (paise: number) =>
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** In both languages at once, because an invoice goes to people who did not choose the language. */
export function invoiceDocument(items: Selectable<TaxInvoice>[]): string {
  const row = (name: string, value: string) => `<tr><th>${name}</th><td>${safe(value)}</td></tr>`;
  const parts = items.map((item) => {
    const percent = Number(item.taxPercent);
    const taxes = item.jointPaise
      ? [row(`IGST ${percent}%`, rupees(item.jointPaise))]
      : [row(`CGST ${percent / 2}%`, rupees(item.centralPaise)), row(`SGST ${percent / 2}%`, rupees(item.statePaise))];
    const title = item.kind === "invoice" ? "Tax invoice / कर बिल" : "Credit note / क्रेडिट नोट";
    return `<section><h1>${title}</h1><p><strong>${safe(env.SITE_NAME)}</strong><br>${safe(env.TAX_ADDRESS ?? "")}<br>GSTIN ${safe(env.TAX_NUMBER ?? "–")}</p><table>${[
      row("Number / संख्या", item.number),
      row("Date / तारीख", item.issuedAt.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })),
      row("To / किसके नाम", item.buyerName),
      ...(item.buyerTaxNumber ? [row("GSTIN", item.buyerTaxNumber)] : []),
      row("Place of supply / आपूर्ति का राज्य", item.placeOfSupply),
      row("Online service / ऑनलाइन सेवा", rupees(item.netPaise)),
      ...taxes,
      row("Total / कुल", rupees(item.totalPaise)),
    ].join("")}</table></section>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(items[0]!.number)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:32px auto;padding:0 16px}section{margin-bottom:48px;break-inside:avoid}h1{font-size:22px}table{width:100%;border-collapse:collapse}th,td{padding:8px 0;border-bottom:1px solid #ccc;text-align:left;font-weight:400}td{text-align:right}tr:last-child *{font-weight:700}</style>${parts.join("")}</html>`;
}
