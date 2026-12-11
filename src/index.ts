#!/usr/bin/env node
/**
 * CLI do email-triage-agent (protótipo).
 *
 * Uso:
 *   npm run triage -- [--apply] [--date YYYY-MM-DD] [--fixtures caminho] [--simulate-quota <id>]
 *
 * - Dry-run é o PADRÃO: só relata, nada é executado.
 * - `--apply` opta pela "execução": neste protótipo não existe caixa
 *   real, então executar significa apenas registrar as ações no audit
 *   log local como aplicadas (`applied: true`).
 * - `--date` fixa a data da run (padrão: hoje). As fixtures são
 *   ancoradas em 2026-12-04 — use `--date 2026-12-04` para reproduzir
 *   o relatório esperado.
 * - `--simulate-quota <id>` força um erro transitório (quota) no
 *   e-mail indicado, que termina em estado `pendente` — demonstra o
 *   tratamento de erro transitório sem depender de serviço externo.
 *
 * Pipeline por e-mail: mascarar → verificar injection → regras →
 * classificar → decidir → auditar. Sem Gmail API, sem OAuth, sem LLM.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { appendAuditLog, buildAuditEntry } from "./audit.js";
import {
  InvalidClassificationError,
  TransientError,
  classify,
  extractJob,
} from "./classify.js";
import { decide } from "./decide.js";
import { checkInjection } from "./injection.js";
import { redact } from "./redact.js";
import { buildReport } from "./report.js";
import { applyRules } from "./rules.js";
import type { Email, ProcessedEmail } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

interface CliOptions {
  apply: boolean;
  dateIso: string;
  fixturesPath: string;
  simulateQuotaId: string | null;
}

function printHelp(): void {
  console.log(`email-triage-agent — protótipo de triagem de e-mails (regras determinísticas, offline)

Uso:
  node dist/index.js [opções]

Opções:
  --apply                  Executa as ações (neste protótipo: registra no audit log).
                           Sem a flag, o modo é dry-run (só relata).
  --date YYYY-MM-DD        Data da run (padrão: hoje). As fixtures são ancoradas
                           em 2026-12-04.
  --fixtures <caminho>     Arquivo JSON com os e-mails (padrão: fixtures/emails.json).
  --simulate-quota <id>    Força erro transitório (quota) no e-mail <id> → estado pendente.
  --help                   Mostra esta ajuda.
`);
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    apply: false,
    dateIso: new Date().toISOString().slice(0, 10),
    fixturesPath: path.join(ROOT, "fixtures", "emails.json"),
    simulateQuotaId: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else if (arg === "--apply") {
      opts.apply = true;
    } else if (arg === "--date") {
      const value = argv[++i];
      if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error("--date exige uma data no formato YYYY-MM-DD.");
      }
      opts.dateIso = value;
    } else if (arg === "--fixtures") {
      const value = argv[++i];
      if (!value) throw new Error("--fixtures exige um caminho de arquivo.");
      opts.fixturesPath = path.resolve(value);
    } else if (arg === "--simulate-quota") {
      const value = argv[++i];
      if (!value) throw new Error("--simulate-quota exige um id de e-mail.");
      opts.simulateQuotaId = value;
    } else {
      throw new Error(`Opção desconhecida: ${arg}. Use --help.`);
    }
  }
  return opts;
}

interface InterestsConfig {
  interests: string[];
}

async function loadInterests(): Promise<string[]> {
  const raw = await readFile(
    path.join(ROOT, "config", "interesses.json"),
    "utf-8",
  );
  const parsed = JSON.parse(raw) as InterestsConfig;
  if (!Array.isArray(parsed.interests)) {
    throw new Error("config/interesses.json inválido: esperado { interests: string[] }.");
  }
  return parsed.interests;
}

async function loadFixtures(fixturesPath: string): Promise<Email[]> {
  const raw = await readFile(fixturesPath, "utf-8");
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("Fixtures inválidas: esperado um array de e-mails.");
  }
  return parsed as Email[];
}

function processEmail(
  email: Email,
  interests: string[],
  referenceDate: Date,
  simulateQuotaId: string | null,
): ProcessedEmail {
  // 1. Mascarar ANTES de qualquer outra coisa.
  const redactedBody = redact(email.body);
  const redactedEmail: Email = { ...email, body: redactedBody };

  // 2. Verificar prompt injection.
  const injection = checkInjection(email.body);

  // 3. Pré-filtro de regras.
  const rules = applyRules(email, referenceDate);

  // 4. Classificar (com validação de schema). Erros viram estados terminais.
  try {
    if (simulateQuotaId === email.id) {
      throw new TransientError(
        "Quota do provedor de classificação esgotada (simulada).",
      );
    }
    const classification = classify({
      email: redactedEmail,
      rules,
      interests,
      referenceDate,
    });
    const job =
      classification.category === "carreira"
        ? extractJob(redactedEmail)
        : null;
    const decision = decide({
      classification,
      rules,
      injectionFlagged: injection.flagged,
      injectionMatches: injection.matches,
      job,
    });
    return {
      email,
      redactedBody,
      injectionFlagged: injection.flagged,
      injectionMatches: injection.matches,
      rules,
      classification,
      decision,
    };
  } catch (err) {
    if (err instanceof TransientError) {
      // Erro transitório → pendente (retry na próxima run).
      return {
        email,
        redactedBody,
        injectionFlagged: injection.flagged,
        injectionMatches: injection.matches,
        rules,
        classification: null,
        decision: {
          action: "needs_human",
          status: "pendente",
          reason: `Erro transitório: ${err.message} Será tentado novamente na próxima run.`,
          job: null,
        },
        error: err.message,
      };
    }
    if (err instanceof InvalidClassificationError) {
      // Erro permanente → falha.
      return {
        email,
        redactedBody,
        injectionFlagged: injection.flagged,
        injectionMatches: injection.matches,
        rules,
        classification: null,
        decision: decide({
          classification: null,
          rules,
          injectionFlagged: injection.flagged,
          injectionMatches: injection.matches,
          job: null,
          classificationError: err.message,
        }),
        error: err.message,
      };
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const mode = opts.apply ? "apply" : "dry-run";
  const referenceDate = new Date(`${opts.dateIso}T00:00:00Z`);
  if (Number.isNaN(referenceDate.getTime())) {
    throw new Error(`Data inválida: ${opts.dateIso}.`);
  }
  const runId = randomUUID();

  const interests = await loadInterests();
  const emails = await loadFixtures(opts.fixturesPath);

  const results: ProcessedEmail[] = emails.map((email) =>
    processEmail(email, interests, referenceDate, opts.simulateQuotaId),
  );

  const auditDir = path.join(ROOT, "audit-logs");
  let auditFile = path.join(auditDir, `${opts.dateIso}.jsonl`);
  for (const result of results) {
    const entry = buildAuditEntry(runId, mode, result);
    auditFile = await appendAuditLog(auditDir, opts.dateIso, entry);
  }

  const report = buildReport(
    { runId, dateIso: opts.dateIso, mode, total: results.length },
    results,
    auditFile,
  );
  console.log(report);
}

main().catch((err: unknown) => {
  console.error(`Erro: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
