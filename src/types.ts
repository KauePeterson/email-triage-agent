/**
 * Tipos centrais do email-triage-agent.
 *
 * Taxonomia fechada: nenhuma categoria fora desta lista é válida.
 * Uma classificação fora dela é rejeitada pela validação e o e-mail
 * termina em estado `falha` (ver classify.ts).
 */

export type Category =
  | "financeiro"
  | "operacional"
  | "carreira"
  | "newsletter"
  | "promocional"
  | "suporte"
  | "ruido";

export const CATEGORIES: readonly Category[] = [
  "financeiro",
  "operacional",
  "carreira",
  "newsletter",
  "promocional",
  "suporte",
  "ruido",
];

export type Priority = "alta" | "media" | "baixa";

export const PRIORITIES: readonly Priority[] = ["alta", "media", "baixa"];

/** Ação final que o agente toma (ou tomaria, em dry-run) com o e-mail. */
export type Action =
  | "preserve" // preservar + sinalizar para revisão humana
  | "label" // etiquetar (e arquivar, quando aplicável)
  | "archive" // arquivar com etiqueta
  | "trash" // mover para a lixeira (reversível; nunca exclusão permanente)
  | "draft_reply" // preparar rascunho (nunca enviar) — não usado neste protótipo
  | "needs_human"; // vai para revisão humana, sem ação automática

export const ACTIONS: readonly Action[] = [
  "preserve",
  "label",
  "archive",
  "trash",
  "draft_reply",
  "needs_human",
];

/**
 * Estado terminal de cada e-mail processado.
 * - `triado`: processado com sucesso (ação decidida).
 * - `falha`: erro permanente — classificação inválida após validação.
 * - `pendente`: erro transitório (ex.: quota/rate-limit) — tentar de novo na próxima run.
 */
export type EmailStatus = "triado" | "falha" | "pendente";

export interface Attachment {
  filename: string;
  mimeType: string;
}

export interface Email {
  id: string;
  from: string;
  subject: string;
  body: string;
  date?: string;
  attachments?: Attachment[];
  headers?: Record<string, string>;
}

/** Resultado da classificação de um e-mail. */
export interface Classification {
  category: Category;
  priority: Priority;
  /** Nível 1–5 da matriz de oportunidade; só faz sentido para `promocional`. */
  opportunityLevel: number | null;
  /** Confiança da regra que classificou (0–1). Classificador por regras: não é probabilidade de modelo. */
  confidence: number;
  summary: string;
  suggestedAction: Action;
  reason: string;
}

/** Vaga extraída de um e-mail de carreira (Regra 9 do spec). */
export interface JobExtraction {
  company: string | null;
  role: string | null;
  workModel: string | null;
  link: string | null;
}

/** Resultado das regras determinísticas de negócio (pré-filtro). */
export interface RuleResult {
  /** Remetente está na whitelist financeira. */
  financialWhitelist: boolean;
  /** Anexo de nota fiscal / boleto / fatura detectado. */
  hasInvoiceAttachment: boolean;
  /** Anexo de boleto/fatura (classifica como financeiro por si só). */
  hasBillingAttachment: boolean;
  /** Oferta com prazo vencido em relação à data da run. */
  expired: boolean;
  /** Data de expiração extraída do corpo, se houver (ISO). */
  expiryDate: string | null;
  /** E-mail de envio em massa (cabeçalhos de bulk / List-Unsubscribe). */
  bulkSender: boolean;
}

/** Decisão final, produzida pela função pura decide(). */
export interface Decision {
  action: Action;
  status: EmailStatus;
  reason: string;
  /** Extração de vaga, só para categoria `carreira`. */
  job: JobExtraction | null;
}

/** Um e-mail processado, com tudo o que a run registrou sobre ele. */
export interface ProcessedEmail {
  email: Email;
  redactedBody: string;
  injectionFlagged: boolean;
  injectionMatches: string[];
  rules: RuleResult;
  classification: Classification | null;
  decision: Decision;
  /** Erro que levou a `falha` ou `pendente`, quando houver. */
  error?: string;
}
