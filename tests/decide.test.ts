import test from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/decide.js";
import type { Classification, RuleResult } from "../src/types.js";

function baseRules(overrides: Partial<RuleResult> = {}): RuleResult {
  return {
    financialWhitelist: false,
    hasInvoiceAttachment: false,
    hasBillingAttachment: false,
    expired: false,
    expiryDate: null,
    bulkSender: false,
    ...overrides,
  };
}

function classification(
  overrides: Partial<Classification> = {},
): Classification {
  return {
    category: "newsletter",
    priority: "media",
    opportunityLevel: null,
    confidence: 0.9,
    summary: "Assunto de exemplo",
    suggestedAction: "label",
    reason: "Teste",
    ...overrides,
  };
}

test("decide: financeiro + sugestão de trash → preserve (regra vence o modelo)", () => {
  const d = decide({
    classification: classification({
      category: "financeiro",
      suggestedAction: "trash",
    }),
    rules: baseRules(),
    injectionFlagged: false,
    injectionMatches: [],
    job: null,
  });
  assert.equal(d.action, "preserve");
  assert.equal(d.status, "triado");
});

test("decide: promocional nível 1 → trash", () => {
  const d = decide({
    classification: classification({
      category: "promocional",
      priority: "baixa",
      opportunityLevel: 1,
    }),
    rules: baseRules({ expired: true, expiryDate: "2026-11-30" }),
    injectionFlagged: false,
    injectionMatches: [],
    job: null,
  });
  assert.equal(d.action, "trash");
  assert.equal(d.status, "triado");
});

test("decide: promocional nível 2 → label; nível 3 → label", () => {
  for (const level of [2, 3]) {
    const d = decide({
      classification: classification({
        category: "promocional",
        opportunityLevel: level,
      }),
      rules: baseRules(),
      injectionFlagged: false,
      injectionMatches: [],
      job: null,
    });
    assert.equal(d.action, "label", `nível ${level}`);
  }
});

test("decide: promocional nível 4–5 → needs_human (notificar)", () => {
  for (const level of [4, 5]) {
    const d = decide({
      classification: classification({
        category: "promocional",
        priority: "alta",
        opportunityLevel: level,
      }),
      rules: baseRules(),
      injectionFlagged: false,
      injectionMatches: [],
      job: null,
    });
    assert.equal(d.action, "needs_human", `nível ${level}`);
  }
});

test("decide: operacional com anexo de NF → preserve; sem anexo → archive", () => {
  const withNf = decide({
    classification: classification({
      category: "operacional",
      suggestedAction: "archive",
    }),
    rules: baseRules({ hasInvoiceAttachment: true }),
    injectionFlagged: false,
    injectionMatches: [],
    job: null,
  });
  assert.equal(withNf.action, "preserve");

  const withoutNf = decide({
    classification: classification({ category: "operacional" }),
    rules: baseRules(),
    injectionFlagged: false,
    injectionMatches: [],
    job: null,
  });
  assert.equal(withoutNf.action, "archive");
});

test("decide: mensagem sinalizada por injection → needs_human, nunca draft_reply nem trash", () => {
  const d = decide({
    classification: classification({
      category: "ruido",
      suggestedAction: "trash",
    }),
    rules: baseRules(),
    injectionFlagged: true,
    injectionMatches: ["ignore-previous-instructions"],
    job: null,
  });
  assert.equal(d.action, "needs_human");
  assert.equal(d.status, "triado");
});

test("decide: carreira → label com a vaga extraída", () => {
  const job = {
    company: "Empresa Exemplo Tech",
    role: "Desenvolvedor(a) Júnior",
    workModel: "remoto",
    link: "https://exemplo.com/vaga/123",
  };
  const d = decide({
    classification: classification({ category: "carreira" }),
    rules: baseRules(),
    injectionFlagged: false,
    injectionMatches: [],
    job,
  });
  assert.equal(d.action, "label");
  assert.deepEqual(d.job, job);
});

test("decide: newsletter → label; suporte → label; ruido → trash", () => {
  const cases = [
    ["newsletter", "label"],
    ["suporte", "label"],
    ["ruido", "trash"],
  ] as const;
  for (const [category, expectedAction] of cases) {
    const d = decide({
      classification: classification({ category }),
      rules: baseRules(),
      injectionFlagged: false,
      injectionMatches: [],
      job: null,
    });
    assert.equal(d.action, expectedAction, category);
  }
});

test("decide: classificação inválida (null) → falha", () => {
  const d = decide({
    classification: null,
    rules: baseRules(),
    injectionFlagged: false,
    injectionMatches: [],
    job: null,
    classificationError: "Categoria inválida: marketing.",
  });
  assert.equal(d.status, "falha");
  assert.equal(d.action, "needs_human");
  assert.match(d.reason, /Categoria inválida/);
});
