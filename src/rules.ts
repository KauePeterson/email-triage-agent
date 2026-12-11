/**
 * Regras de negócio determinísticas — pré-filtro (spec §2 passo 4, §5).
 *
 * Rodam ANTES da classificação e têm precedência sobre qualquer
 * sugestão: regras não alucinam, não custam tokens e são testáveis.
 *
 * Regra 1 — Preservação financeira: remetente na whitelist financeira
 *           → categoria `financeiro`, não importa o resto.
 * Regra 2 — Nota fiscal: anexo NF-e/DANFE/nota-fiscal → preservar.
 *           Anexo de boleto/fatura → classifica como `financeiro`.
 * Regra 3 — Promoções expiradas: prazo vencido → lixeira direta,
 *           sem passar pela classificação.
 * Regra 4 — Amostragem antes de ação em massa: fora do escopo deste
 *           protótipo (não há caixa real nem ação em massa por remetente).
 * Regra 5 — Lixeira reversível: nunca há exclusão permanente no código.
 */

import type { Email, RuleResult } from "./types.js";

/** Domínios de remetentes financeiros (whitelist configurável). */
export const FINANCIAL_SENDERS: readonly string[] = [
  "banco-exemplo.com.br",
  "faturas@banco-exemplo.com.br",
  "cartoes@banco-exemplo.com.br",
  "cobranca@banco-exemplo.com.br",
];

const INVOICE_FILENAME_RE = /(nfe|nf-e|danfe|nota[-_ ]?fiscal)/i;
const BILLING_FILENAME_RE = /(boleto|fatura)/i;
const EXPIRY_RE =
  /(?:v[aá]lid[oa]s?|v[aá]lido|expira(?:m)?|at[eé])\s+(?:at[eé]\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i;
const EXPIRY_TODAY_RE = /v[aá]lid[oa]?\s+(?:somente\s+)?hoje/i;

/** Extrai uma data de expiração do corpo ("válido até 30/11", "expira em 04/12"). */
export function extractExpiryDate(
  body: string,
  referenceDate: Date,
): string | null {
  const todayMatch = EXPIRY_TODAY_RE.exec(body);
  if (todayMatch) {
    return referenceDate.toISOString().slice(0, 10);
  }
  const m = EXPIRY_RE.exec(body);
  if (!m) return null;
  const day = parseInt(m[1] as string, 10);
  const month = parseInt(m[2] as string, 10);
  let year = m[3] ? parseInt(m[3] as string, 10) : referenceDate.getUTCFullYear();
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return iso;
}

function isExpired(expiryIso: string | null, referenceDate: Date): boolean {
  if (!expiryIso) return false;
  const todayIso = referenceDate.toISOString().slice(0, 10);
  return expiryIso < (todayIso as string);
}

/** Aplica o pré-filtro de regras a um e-mail. Função pura. */
export function applyRules(email: Email, referenceDate: Date): RuleResult {
  const fromLower = email.from.toLowerCase();
  const financialWhitelist = FINANCIAL_SENDERS.some((sender) =>
    fromLower.includes(sender),
  );

  const attachments = email.attachments ?? [];
  const hasInvoiceAttachment = attachments.some((a) =>
    INVOICE_FILENAME_RE.test(a.filename),
  );
  const hasBillingAttachment = attachments.some((a) =>
    BILLING_FILENAME_RE.test(a.filename),
  );

  const expiryDate = extractExpiryDate(email.body, referenceDate);
  const expired = isExpired(expiryDate, referenceDate);

  const headers = email.headers ?? {};
  const bulkSender =
    (headers["Precedence"] ?? "").toLowerCase() === "bulk" ||
    (headers["Auto-Submitted"] ?? "").toLowerCase() === "auto-generated" ||
    "List-Unsubscribe" in headers;

  return {
    financialWhitelist,
    hasInvoiceAttachment,
    hasBillingAttachment,
    expired,
    expiryDate,
    bulkSender,
  };
}
