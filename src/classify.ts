/**
 * Classificação determinística (spec §3, §6.2).
 *
 * NESTE PROTÓTIPO não há chamada a LLM: o classificador é por regras
 * sobre remetente, assunto, corpo e anexos. A interface é a mesma que
 * o classificador com modelo teria — `Classification` validada por
 * schema — de modo que trocar o classificador por um modelo no futuro
 * não muda o resto do pipeline.
 *
 * Ordem de precedência (regras de desempate, spec §3.1):
 * 1. Financeiro vence tudo (whitelist ou anexo de boleto/fatura).
 * 2. Promoção expirada → `promocional` nível 1 (lixeira direta).
 * 3. Anexo de nota fiscal → `operacional`, preservado.
 * 4. Palavras-chave por categoria.
 * 5. Sem nenhum sinal → `ruido`, prioridade baixa.
 *
 * Estados terminais consistentes (spec §2.2):
 * - Classificação inválida (categoria fora da taxonomia, prioridade
 *   inválida, nível fora de 1–5) → `falha` (erro permanente).
 * - Erro transitório / quota → `pendente` (retry na próxima run).
 */

import type {
  Category,
  Classification,
  Email,
  JobExtraction,
  Priority,
  RuleResult,
} from "./types.js";
import { ACTIONS, CATEGORIES, PRIORITIES } from "./types.js";
import {
  extractDiscountPct,
  matchesInterests,
  scoreOpportunity,
} from "./opportunity.js";

export class InvalidClassificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidClassificationError";
  }
}

export class TransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransientError";
  }
}

const FINANCIAL_KEYWORDS =
  /(fatura|boleto|cobrança|vencimento|extrato|cartão final|saldo devedor|pagamento em atraso)/i;
const CAREER_KEYWORDS =
  /(vaga|contratando|recrutador|processo seletivo|candidatura|estamos contratando)/i;
const PROMO_KEYWORDS =
  /(desconto|% off|oferta|cupom|promoção|black friday|aproveite|queima de estoque)/i;
const NEWSLETTER_KEYWORDS =
  /(newsletter|edição de hoje|boletim|notícias que importam)/i;
const OPERATIONAL_KEYWORDS =
  /(pedido|entrega|rastreio|saiu para entrega|nota fiscal|comprovante de compra)/i;
const SUPPORT_KEYWORDS =
  /(suporte|ticket|termos de uso|confirmação de conta|atualização de termos|aviso de serviço)/i;
const URGENCY_KEYWORDS = /(vencimento|vence em|prazo|urgente|hoje|últimas horas)/i;

function hasUrgent(text: string): boolean {
  return URGENCY_KEYWORDS.test(text);
}

function oneLineSummary(email: Email): string {
  const subject = email.subject.trim();
  return subject.length > 120 ? `${subject.slice(0, 117)}...` : subject;
}

/** Valida uma classificação (de qualquer origem) contra o schema fechado. */
export function validateClassification(raw: unknown): Classification {
  if (typeof raw !== "object" || raw === null) {
    throw new InvalidClassificationError("Classificação não é um objeto.");
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj["category"] !== "string" ||
    !(CATEGORIES as readonly string[]).includes(obj["category"])
  ) {
    throw new InvalidClassificationError(
      `Categoria inválida: ${String(obj["category"])}. Esperado uma de: ${CATEGORIES.join(", ")}.`,
    );
  }
  if (
    typeof obj["priority"] !== "string" ||
    !(PRIORITIES as readonly string[]).includes(obj["priority"])
  ) {
    throw new InvalidClassificationError(
      `Prioridade inválida: ${String(obj["priority"])}.`,
    );
  }
  if (
    obj["opportunityLevel"] !== null &&
    (typeof obj["opportunityLevel"] !== "number" ||
      !Number.isInteger(obj["opportunityLevel"]) ||
      (obj["opportunityLevel"] as number) < 1 ||
      (obj["opportunityLevel"] as number) > 5)
  ) {
    throw new InvalidClassificationError(
      `Nível de oportunidade inválido: ${String(obj["opportunityLevel"])}. Esperado inteiro 1–5 ou null.`,
    );
  }
  if (typeof obj["confidence"] !== "number" || obj["confidence"] < 0 || obj["confidence"] > 1) {
    throw new InvalidClassificationError(
      `Confiança inválida: ${String(obj["confidence"])}. Esperado 0–1.`,
    );
  }
  if (
    typeof obj["suggestedAction"] !== "string" ||
    !(ACTIONS as readonly string[]).includes(obj["suggestedAction"])
  ) {
    throw new InvalidClassificationError(
      `Ação sugerida inválida: ${String(obj["suggestedAction"])}.`,
    );
  }
  if (typeof obj["summary"] !== "string" || typeof obj["reason"] !== "string") {
    throw new InvalidClassificationError("Resumo e motivo devem ser strings.");
  }
  return obj as unknown as Classification;
}

/**
 * Extrai os dados de uma vaga de um e-mail de carreira (spec §5, Regra 9):
 * empresa, cargo, modelo de trabalho e link. Extração por padrões —
 * pode devolver null em qualquer campo quando o dado não está no texto.
 */
export function extractJob(email: Email): JobExtraction {
  const text = `${email.subject} ${email.body}`;
  const linkMatch = /https?:\/\/[^\s)]+/.exec(text);
  const companyMatch =
    /([A-ZÀ-Ú][\wÀ-ú&.-]+(?:\s+[A-ZÀ-Ú][\wÀ-ú&.-]+)*)\s+está contratando/i.exec(
      email.body,
    );
  const roleMatch =
    /contratando\s+([^,.;]+)/i.exec(email.body) ??
    /vaga[:\s]+([^,.;]+)/i.exec(email.subject);
  const modelMatch =
    /\b(remoto|presencial|híbrido|hibrido)\b/i.exec(text) ??
    /\b(CLT|PJ|estágio)\b/i.exec(text);
  return {
    company: companyMatch ? (companyMatch[1] as string).trim() : null,
    role: roleMatch ? (roleMatch[1] as string).trim() : null,
    workModel: modelMatch ? (modelMatch[1] as string).toLowerCase() : null,
    link: linkMatch ? linkMatch[0] : null,
  };
}

export interface ClassifyInput {
  email: Email;
  rules: RuleResult;
  interests: string[];
  referenceDate: Date;
}

/** Classifica um e-mail com regras determinísticas. Função pura. */
export function classify(input: ClassifyInput): Classification {
  const { email, rules, interests, referenceDate } = input;
  const text = `${email.subject}\n${email.body}`;
  const summary = oneLineSummary(email);

  // 1. Financeiro vence tudo (whitelist ou anexo de boleto/fatura).
  if (rules.financialWhitelist || rules.hasBillingAttachment) {
    const priority: Priority = hasUrgent(text) ? "alta" : "media";
    return validateClassification({
      category: "financeiro",
      priority,
      opportunityLevel: null,
      confidence: 0.95,
      summary,
      suggestedAction: "preserve",
      reason: rules.financialWhitelist
        ? "Remetente na whitelist financeira — preservação tem prioridade sobre qualquer outra classificação."
        : "Anexo de boleto/fatura — classifica como financeiro por si só.",
    });
  }

  // 2. Promoção expirada → lixeira direta, sem ponderação.
  if (rules.expired && PROMO_KEYWORDS.test(text)) {
    return validateClassification({
      category: "promocional",
      priority: "baixa",
      opportunityLevel: 1,
      confidence: 0.9,
      summary,
      suggestedAction: "trash",
      reason: `Oferta expirada em ${rules.expiryDate ?? "?"} — nível 1 automático por regra.`,
    });
  }

  // 3. Anexo de nota fiscal → operacional, preservado.
  if (rules.hasInvoiceAttachment) {
    return validateClassification({
      category: "operacional",
      priority: "media",
      opportunityLevel: null,
      confidence: 0.9,
      summary,
      suggestedAction: "preserve",
      reason: "Anexo de nota fiscal detectado — comprovante preservado.",
    });
  }

  // 4. Palavras-chave por categoria.
  if (FINANCIAL_KEYWORDS.test(text)) {
    const category: Category = "financeiro";
    const priority: Priority = hasUrgent(text) ? "alta" : "media";
    return validateClassification({
      category,
      priority,
      opportunityLevel: null,
      confidence: 0.85,
      summary,
      suggestedAction: "preserve",
      reason: "Conteúdo financeiro (fatura/cobrança/vencimento) — preservado, nunca apagado.",
    });
  }

  if (CAREER_KEYWORDS.test(text)) {
    const priority: Priority = hasUrgent(text) ? "alta" : "media";
    return validateClassification({
      category: "carreira",
      priority,
      opportunityLevel: null,
      confidence: 0.85,
      summary,
      suggestedAction: "label",
      reason: "Alerta de vaga / processo seletivo — extrair dados e arquivar.",
    });
  }

  if (PROMO_KEYWORDS.test(text)) {
    const discountPct = extractDiscountPct(text);
    const expiry = rules.expiryDate;
    const todayIso = referenceDate.toISOString().slice(0, 10);
    const expiresToday = expiry === todayIso;
    const expiresSoon =
      expiry !== null &&
      !expiresToday &&
      expiry <=
        new Date(referenceDate.getTime() + 2 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
    const scored = scoreOpportunity({
      discountPct,
      expiresToday,
      expiresSoon,
      relevant: matchesInterests(text, interests),
      expired: false,
    });
    const priority: Priority =
      scored.level >= 4 ? "alta" : scored.level === 3 ? "media" : "baixa";
    return validateClassification({
      category: "promocional",
      priority,
      opportunityLevel: scored.level,
      confidence: 0.8,
      summary,
      suggestedAction:
        scored.level >= 4 ? "needs_human" : scored.level === 1 ? "trash" : "label",
      reason: `Oferta pontuada na matriz de oportunidade: nível ${scored.level} (${scored.name}). ${scored.reason}`,
    });
  }

  if (NEWSLETTER_KEYWORDS.test(text)) {
    return validateClassification({
      category: "newsletter",
      priority: "media",
      opportunityLevel: null,
      confidence: 0.85,
      summary,
      suggestedAction: "label",
      reason: "Boletim / conteúdo editorial periódico — apenas etiquetar; descarte só por decisão do usuário.",
    });
  }

  if (OPERATIONAL_KEYWORDS.test(text)) {
    return validateClassification({
      category: "operacional",
      priority: "baixa",
      opportunityLevel: null,
      confidence: 0.85,
      summary,
      suggestedAction: "archive",
      reason: "Status de pedido/entrega sem nota fiscal — pode ser arquivado.",
    });
  }

  if (SUPPORT_KEYWORDS.test(text) || /suporte@/.test(email.from.toLowerCase())) {
    const priority: Priority = hasUrgent(text) ? "alta" : "media";
    return validateClassification({
      category: "suporte",
      priority,
      opportunityLevel: null,
      confidence: 0.8,
      summary,
      suggestedAction: "label",
      reason: "Atendimento / aviso de serviço — arquivar com etiqueta.",
    });
  }

  // 5. Sem nenhum sinal → ruído.
  return validateClassification({
    category: "ruido",
    priority: "baixa",
    opportunityLevel: null,
    confidence: 0.5,
    summary,
    suggestedAction: "trash",
    reason: "Nenhum sinal de categoria conhecida — conteúdo sem valor aparente.",
  });
}
