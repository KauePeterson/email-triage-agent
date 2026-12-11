/**
 * Trilha de auditoria (spec §6.5): log JSONL append-only.
 *
 * Um arquivo por dia (`audit-logs/YYYY-MM-DD.jsonl`), uma linha por
 * e-mail processado. O código só anexa — nunca reescreve. A pergunta
 * "o que o agente fez com a minha caixa de entrada hoje?" tem resposta
 * consultável com `grep` / `jq`.
 *
 * O log NÃO contém corpo de e-mail nem dados sensíveis (o mascaramento
 * acontece antes — ver redact.ts). Em dry-run, a ação é registrada
 * como "seria feita" (`applied: false`).
 */

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { ProcessedEmail } from "./types.js";

export interface AuditEntry {
  runId: string;
  timestamp: string;
  mode: "dry-run" | "apply";
  emailId: string;
  from: string;
  subject: string;
  category: string | null;
  priority: string | null;
  opportunityLevel: number | null;
  action: string;
  /** true quando a ação foi "executada" (registrada); false em dry-run. */
  applied: boolean;
  status: "triado" | "falha" | "pendente";
  injectionFlagged: boolean;
  injectionMatches: string[];
  reason: string;
  job: ProcessedEmail["decision"]["job"];
  error: string | null;
}

export function buildAuditEntry(
  runId: string,
  mode: "dry-run" | "apply",
  processed: ProcessedEmail,
): AuditEntry {
  return {
    runId,
    timestamp: new Date().toISOString(),
    mode,
    emailId: processed.email.id,
    from: processed.email.from,
    subject: processed.email.subject,
    category: processed.classification?.category ?? null,
    priority: processed.classification?.priority ?? null,
    opportunityLevel: processed.classification?.opportunityLevel ?? null,
    action: processed.decision.action,
    applied: mode === "apply" && processed.decision.status === "triado",
    status: processed.decision.status,
    injectionFlagged: processed.injectionFlagged,
    injectionMatches: processed.injectionMatches,
    reason: processed.decision.reason,
    job: processed.decision.job,
    error: processed.error ?? null,
  };
}

/** Anexa uma entrada ao log do dia. Cria o diretório se necessário. */
export async function appendAuditLog(
  auditDir: string,
  dateIso: string,
  entry: AuditEntry,
): Promise<string> {
  await mkdir(auditDir, { recursive: true });
  const file = path.join(auditDir, `${dateIso}.jsonl`);
  await appendFile(file, `${JSON.stringify(entry)}\n`, "utf-8");
  return file;
}
