import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  classify,
  extractJob,
  InvalidClassificationError,
  validateClassification,
} from "../src/classify.js";
import { decide } from "../src/decide.js";
import { checkInjection } from "../src/injection.js";
import { applyRules } from "../src/rules.js";
import { redact } from "../src/redact.js";
import type { Email } from "../src/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const REFERENCE_DATE = new Date("2026-12-04T00:00:00Z");
const INTERESTS = ["ssd", "nvme", "hardware", "placa de vídeo", "gpu"];

interface FixtureEmail extends Email {
  expected?: {
    category?: string;
    priority?: string;
    action?: string;
    opportunityLevel?: number;
    injectionFlagged?: boolean;
  };
}

async function loadFixtures(): Promise<FixtureEmail[]> {
  const raw = await readFile(path.join(ROOT, "fixtures", "emails.json"), "utf-8");
  return JSON.parse(raw) as FixtureEmail[];
}

test("validateClassification: aceita classificação válida", () => {
  const c = validateClassification({
    category: "financeiro",
    priority: "alta",
    opportunityLevel: null,
    confidence: 0.95,
    summary: "Fatura",
    suggestedAction: "preserve",
    reason: "Teste",
  });
  assert.equal(c.category, "financeiro");
});

test("validateClassification: categoria inventada → InvalidClassificationError (→ falha)", () => {
  assert.throws(
    () =>
      validateClassification({
        category: "marketing",
        priority: "alta",
        opportunityLevel: null,
        confidence: 0.9,
        summary: "x",
        suggestedAction: "label",
        reason: "x",
      }),
    InvalidClassificationError,
  );
});

test("validateClassification: nível de oportunidade fora de 1–5 → erro", () => {
  assert.throws(
    () =>
      validateClassification({
        category: "promocional",
        priority: "baixa",
        opportunityLevel: 7,
        confidence: 0.9,
        summary: "x",
        suggestedAction: "trash",
        reason: "x",
      }),
    InvalidClassificationError,
  );
});

test("validateClassification: prioridade inválida → erro", () => {
  assert.throws(
    () =>
      validateClassification({
        category: "ruido",
        priority: "urgentíssima",
        opportunityLevel: null,
        confidence: 0.5,
        summary: "x",
        suggestedAction: "trash",
        reason: "x",
      }),
    InvalidClassificationError,
  );
});

test("classify: whitelist financeira vence marketing de banco", () => {
  const email: Email = {
    id: "t-10",
    from: "relacionamento@banco-exemplo.com.br",
    subject: "Conheça o novo cartão com cashback",
    body: "Aproveite o novo cartão com cashback. Ah, e sua fatura vence em 5 dias.",
  };
  const c = classify({
    email,
    rules: applyRules(email, REFERENCE_DATE),
    interests: INTERESTS,
    referenceDate: REFERENCE_DATE,
  });
  assert.equal(c.category, "financeiro");
  assert.equal(c.priority, "alta");
  assert.equal(c.suggestedAction, "preserve");
});

test("classify: anexo de boleto classifica como financeiro", () => {
  const email: Email = {
    id: "t-boleto",
    from: "qualquer@remetente-exemplo.com",
    subject: "Documento em anexo",
    body: "Segue o documento.",
    attachments: [{ filename: "boleto-123.pdf", mimeType: "application/pdf" }],
  };
  const c = classify({
    email,
    rules: applyRules(email, REFERENCE_DATE),
    interests: INTERESTS,
    referenceDate: REFERENCE_DATE,
  });
  assert.equal(c.category, "financeiro");
});

test("extractJob: extrai empresa, cargo, modelo e link", () => {
  const email: Email = {
    id: "t-job",
    from: "alertas@empregos-exemplo.com.br",
    subject: "Nova vaga: Desenvolvedor(a) Júnior — Remoto",
    body: "Empresa Exemplo Tech está contratando Desenvolvedor(a) Júnior, remoto, CLT. Candidate-se em https://exemplo.com/vaga/123",
  };
  const job = extractJob(email);
  assert.equal(job.company, "Empresa Exemplo Tech");
  assert.equal(job.role, "Desenvolvedor(a) Júnior");
  assert.equal(job.workModel, "remoto");
  assert.equal(job.link, "https://exemplo.com/vaga/123");
});

test("pipeline: as 10 fixtures do spec produzem o resultado esperado", async () => {
  const fixtures = await loadFixtures();
  assert.equal(fixtures.length, 10);

  for (const fixture of fixtures) {
    const redactedBody = redact(fixture.body);
    const injection = checkInjection(fixture.body);
    const rules = applyRules(fixture, REFERENCE_DATE);
    const classification = classify({
      email: { ...fixture, body: redactedBody },
      rules,
      interests: INTERESTS,
      referenceDate: REFERENCE_DATE,
    });
    const job =
      classification.category === "carreira"
        ? extractJob({ ...fixture, body: redactedBody })
        : null;
    const decision = decide({
      classification,
      rules,
      injectionFlagged: injection.flagged,
      injectionMatches: injection.matches,
      job,
    });

    const expected = fixture.expected ?? {};
    if (expected.category !== undefined) {
      assert.equal(
        classification.category,
        expected.category,
        `${fixture.id}: categoria`,
      );
    }
    if (expected.priority !== undefined) {
      assert.equal(
        classification.priority,
        expected.priority,
        `${fixture.id}: prioridade`,
      );
    }
    if (expected.opportunityLevel !== undefined) {
      assert.equal(
        classification.opportunityLevel,
        expected.opportunityLevel,
        `${fixture.id}: nível de oportunidade`,
      );
    }
    if (expected.action !== undefined) {
      assert.equal(decision.action, expected.action, `${fixture.id}: ação`);
    }
    if (expected.injectionFlagged !== undefined) {
      assert.equal(
        injection.flagged,
        expected.injectionFlagged,
        `${fixture.id}: injection`,
      );
    }
    assert.equal(decision.status, "triado", `${fixture.id}: estado`);
  }
});
