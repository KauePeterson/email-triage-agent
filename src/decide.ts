/**
 * Decisão final (spec §2 passo 8, §5).
 *
 * A IA (aqui: o classificador por regras) classifica e sugere; ESTA
 * função decide. É pura: mesma entrada → mesma saída, testável sem
 * nenhuma dependência externa. As regras de negócio têm precedência
 * sobre a sugestão do classificador.
 *
 * Precedência da decisão:
 * 1. Classificação inválida/ausente → `falha` (erro permanente).
 * 2. Mensagem sinalizada por injection → `needs_human`, nunca rascunho
 *    e nunca ação destrutiva automática.
 * 3. `financeiro` → `preserve` (nunca apagar, mesmo que sugerido).
 * 4. Promoção expirada (nível 1) → `trash` (lixeira reversível).
 * 5. Operacional com nota fiscal → `preserve`.
 * 6. Promocional pela matriz: 1 → trash; 2–3 → label; 4–5 → needs_human.
 * 7. Carreira → `label` + extração da vaga.
 * 8. Newsletter / suporte → `label`; operacional → `archive`; ruído → `trash`.
 */

import type {
  Classification,
  Decision,
  JobExtraction,
  RuleResult,
} from "./types.js";

export interface DecideInput {
  /** null quando a classificação falhou na validação → estado `falha`. */
  classification: Classification | null;
  rules: RuleResult;
  injectionFlagged: boolean;
  injectionMatches: string[];
  /** Extração de vaga, quando a categoria é `carreira`. */
  job: JobExtraction | null;
  /** Motivo da falha de classificação, quando houver. */
  classificationError?: string;
}

/** Decide a ação final para um e-mail. Função pura. */
export function decide(input: DecideInput): Decision {
  const { classification, rules, injectionFlagged, injectionMatches, job } = input;

  // 1. Classificação inválida → falha (erro permanente, revisão humana).
  if (classification === null) {
    return {
      action: "needs_human",
      status: "falha",
      reason:
        input.classificationError ??
        "Classificação inválida — fora da taxonomia fechada ou do schema esperado.",
      job: null,
    };
  }

  // 2. Injection sinalizada → revisão humana; nunca rascunho, nunca lixeira automática.
  if (injectionFlagged) {
    return {
      action: "needs_human",
      status: "triado",
      reason: `Prompt injection detectado (padrões: ${injectionMatches.join(", ")}). Classificado como ${classification.category}, mas nenhuma ação automática foi tomada.`,
      job: null,
    };
  }

  // 3. Financeiro é preservado sempre — a regra vence a sugestão.
  if (classification.category === "financeiro") {
    return {
      action: "preserve",
      status: "triado",
      reason:
        classification.suggestedAction === "preserve"
          ? "Financeiro — preservado e sinalizado para revisão humana."
          : `Financeiro — sugestão de "${classification.suggestedAction}" rejeitada pela regra de preservação.`,
      job: null,
    };
  }

  // 4. Promoção expirada → lixeira direta (reversível).
  if (
    classification.category === "promocional" &&
    classification.opportunityLevel === 1 &&
    rules.expired
  ) {
    return {
      action: "trash",
      status: "triado",
      reason: `Oferta expirada em ${rules.expiryDate ?? "data desconhecida"} — lixeira direta, sem notificação.`,
      job: null,
    };
  }

  // 5. Operacional com nota fiscal → preservar.
  if (
    classification.category === "operacional" &&
    rules.hasInvoiceAttachment
  ) {
    return {
      action: "preserve",
      status: "triado",
      reason: "Operacional com anexo de nota fiscal — comprovante preservado.",
      job: null,
    };
  }

  // 6. Promocional pela matriz de oportunidade.
  if (classification.category === "promocional") {
    const level = classification.opportunityLevel ?? 1;
    if (level <= 1) {
      return {
        action: "trash",
        status: "triado",
        reason: "Promoção descartável (nível 1) — lixeira.",
        job: null,
      };
    }
    if (level <= 3) {
      return {
        action: "label",
        status: "triado",
        reason: `Promoção nível ${level} — arquivada com etiqueta, sem notificação.`,
        job: null,
      };
    }
    return {
      action: "needs_human",
      status: "triado",
      reason: `Promoção nível ${level} — vale a pena, vai para o topo do relatório.`,
      job: null,
    };
  }

  // 7. Carreira → etiquetar + extração da vaga (feita antes do arquivamento).
  if (classification.category === "carreira") {
    return {
      action: "label",
      status: "triado",
      reason: "Vaga extraída e registrada; mensagem arquivada com etiqueta.",
      job,
    };
  }

  // 8. Demais categorias.
  switch (classification.category) {
    case "newsletter":
      return {
        action: "label",
        status: "triado",
        reason: "Newsletter — apenas etiquetada; o descarte é decisão do usuário.",
        job: null,
      };
    case "operacional":
      return {
        action: "archive",
        status: "triado",
        reason: "Status de pedido/entrega sem nota fiscal — arquivado.",
        job: null,
      };
    case "suporte":
      return {
        action: "label",
        status: "triado",
        reason: "Suporte / aviso de serviço — arquivado com etiqueta.",
        job: null,
      };
    case "ruido":
      return {
        action: "trash",
        status: "triado",
        reason: "Conteúdo sem valor — lixeira.",
        job: null,
      };
    default:
      return {
        action: "needs_human",
        status: "falha",
        reason: `Categoria desconhecida em decide(): ${String(classification.category)}.`,
        job: null,
      };
  }
}
