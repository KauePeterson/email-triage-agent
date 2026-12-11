/**
 * Matriz de oportunidade (spec §4) — promoções, nível 1–5.
 *
 * Critérios objetivos, sem "achismo":
 * 1. Relevância — a oferta é de algo na lista de interesses do usuário?
 * 2. Magnitude — o desconto é significativo (percentual ou valor)?
 * 3. Urgência — há prazo? Quanto tempo falta?
 * 4. Validade — expirada → nível 1 automático por REGRA (sem ponderação).
 *
 * A lista de interesses vive em config/interesses.json e pode ser
 * alterada sem tocar no código. Função pura.
 */

export interface OpportunityInput {
  /** Desconto em % extraído do corpo/assunto, se houver. */
  discountPct: number | null;
  /** A oferta expira hoje (data da run)? */
  expiresToday: boolean;
  /** A oferta expira em poucos dias (1–2 dias)? */
  expiresSoon: boolean;
  /** A oferta menciona um item da lista de interesses? */
  relevant: boolean;
  /** A oferta já expirou? */
  expired: boolean;
}

export interface OpportunityResult {
  level: number; // 1–5
  name: string;
  reason: string;
}

const NAMES: Record<number, string> = {
  1: "Descartável",
  2: "Fraca",
  3: "Vale olhar",
  4: "Muito boa",
  5: "Imperdível",
};

/** Pontua uma oferta e devolve o nível 1–5. Função pura. */
export function scoreOpportunity(input: OpportunityInput): OpportunityResult {
  // Validade: expirada é nível 1 por regra, sem ponderação.
  if (input.expired) {
    return {
      level: 1,
      name: NAMES[1] as string,
      reason: "Oferta expirada — nível 1 automático por regra.",
    };
  }

  let score = 0;
  const factors: string[] = [];

  // Relevância (0–2)
  if (input.relevant) {
    score += 2;
    factors.push("relevante para os interesses do usuário (+2)");
  }

  // Magnitude (0–2)
  if (input.discountPct !== null) {
    if (input.discountPct >= 40) {
      score += 2;
      factors.push(`desconto alto (${input.discountPct}%) (+2)`);
    } else if (input.discountPct >= 20) {
      score += 1;
      factors.push(`desconto moderado (${input.discountPct}%) (+1)`);
    }
  }

  // Urgência (0–1)
  if (input.expiresToday) {
    score += 1;
    factors.push("expira hoje (+1)");
  } else if (input.expiresSoon) {
    score += 1;
    factors.push("expira em 1–2 dias (+1)");
  }

  // Mapeamento score → nível: 0→1, 1→2, 2→3, 3→4, 4–5→5.
  const level = Math.min(5, Math.max(1, score + 1));
  const reason =
    factors.length > 0
      ? `Pontuação ${score}/5: ${factors.join("; ")}.`
      : "Sem sinais de relevância, magnitude ou urgência.";
  return { level, name: NAMES[level] as string, reason };
}

/** Extrai o maior desconto percentual mencionado no texto ("40%", "40% OFF"). */
export function extractDiscountPct(text: string): number | null {
  const matches = [...text.matchAll(/(\d{1,3})\s*%/g)];
  if (matches.length === 0) return null;
  const values = matches
    .map((m) => parseInt(m[1] as string, 10))
    .filter((v) => v > 0 && v <= 100);
  return values.length > 0 ? Math.max(...values) : null;
}

/** Verifica se o texto menciona algum item da lista de interesses. */
export function matchesInterests(text: string, interests: string[]): boolean {
  const lower = text.toLowerCase();
  return interests.some((interest) => lower.includes(interest.toLowerCase()));
}
