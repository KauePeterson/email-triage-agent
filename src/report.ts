/**
 * Relatório Markdown da run (spec §2 passo 11).
 *
 * Impresso no stdout pela CLI. Mostra: quantas mensagens por categoria,
 * ações tomadas (ou que seriam tomadas, em dry-run), itens que precisam
 * de revisão humana, vagas extraídas e promoções que valem a pena.
 * Função pura — recebe os resultados e devolve o texto.
 */

import type { ProcessedEmail } from "./types.js";

export interface ReportMeta {
  runId: string;
  dateIso: string;
  mode: "dry-run" | "apply";
  total: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  financeiro: "Financeiro",
  operacional: "Operacional",
  carreira: "Carreira",
  newsletter: "Newsletter",
  promocional: "Promocional",
  suporte: "Suporte",
  ruido: "Ruído",
};

const ACTION_LABELS: Record<string, string> = {
  preserve: "preservar",
  label: "etiquetar",
  archive: "arquivar",
  trash: "lixeira",
  draft_reply: "rascunho",
  needs_human: "revisão humana",
};

export function buildReport(
  meta: ReportMeta,
  results: ProcessedEmail[],
  auditFile: string,
): string {
  const lines: string[] = [];
  const modeLabel =
    meta.mode === "dry-run"
      ? "dry-run (nada foi executado — só relata)"
      : "apply (ações registradas no audit log)";

  lines.push(`# Relatório de triagem — ${meta.dateIso}`);
  lines.push("");
  lines.push(`- Run: \`${meta.runId}\``);
  lines.push(`- Modo: **${modeLabel}**`);
  lines.push(`- E-mails processados: **${meta.total}**`);
  lines.push("");

  // Resumo por categoria
  const byCategory = new Map<string, number>();
  const byAction = new Map<string, number>();
  const byStatus = new Map<string, number>();
  for (const r of results) {
    const cat = r.classification?.category ?? "sem classificação";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + 1);
    byAction.set(r.decision.action, (byAction.get(r.decision.action) ?? 0) + 1);
    byStatus.set(r.decision.status, (byStatus.get(r.decision.status) ?? 0) + 1);
  }

  lines.push("## Por categoria");
  lines.push("");
  lines.push("| Categoria | Qtd |");
  lines.push("| --- | ---: |");
  for (const [cat, count] of [...byCategory.entries()].sort()) {
    lines.push(`| ${CATEGORY_LABELS[cat] ?? cat} | ${count} |`);
  }
  lines.push("");
  lines.push("## Por ação");
  lines.push("");
  lines.push("| Ação | Qtd |");
  lines.push("| --- | ---: |");
  for (const [action, count] of [...byAction.entries()].sort()) {
    lines.push(`| ${ACTION_LABELS[action] ?? action} | ${count} |`);
  }
  lines.push("");
  lines.push("## Por estado");
  lines.push("");
  for (const [status, count] of [...byStatus.entries()].sort()) {
    lines.push(`- \`${status}\`: ${count}`);
  }
  lines.push("");

  // Detalhe por e-mail
  lines.push("## E-mails");
  lines.push("");
  lines.push("| ID | Assunto | Categoria | Prioridade | Oportunidade | Ação | Estado |");
  lines.push("| --- | --- | --- | --- | ---: | --- | --- |");
  for (const r of results) {
    const c = r.classification;
    lines.push(
      `| ${r.email.id} | ${escapePipe(r.email.subject)} | ${c ? CATEGORY_LABELS[c.category] ?? c.category : "—"} | ${c?.priority ?? "—"} | ${c?.opportunityLevel ?? "—"} | ${ACTION_LABELS[r.decision.action] ?? r.decision.action} | ${r.decision.status} |`,
    );
  }
  lines.push("");

  // Destaques: promoções nível 4–5
  const highlights = results.filter(
    (r) =>
      r.classification?.category === "promocional" &&
      (r.classification.opportunityLevel ?? 0) >= 4,
  );
  if (highlights.length > 0) {
    lines.push("## Promoções que valem a pena");
    lines.push("");
    for (const r of highlights) {
      lines.push(
        `- **${escapePipe(r.email.subject)}** — nível ${r.classification?.opportunityLevel}/5 (${r.classification?.reason ?? ""})`,
      );
    }
    lines.push("");
  }

  // Vagas extraídas
  const jobs = results.filter((r) => r.decision.job !== null);
  if (jobs.length > 0) {
    lines.push("## Vagas extraídas");
    lines.push("");
    for (const r of jobs) {
      const j = r.decision.job as NonNullable<typeof r.decision.job>;
      lines.push(
        `- **${j.role ?? "cargo não identificado"}** — ${j.company ?? "empresa não identificada"}${j.workModel ? ` (${j.workModel})` : ""}${j.link ? ` — ${j.link}` : ""}`,
      );
    }
    lines.push("");
  }

  // Revisão humana
  const needsHuman = results.filter(
    (r) => r.decision.action === "needs_human" || r.decision.status !== "triado",
  );
  if (needsHuman.length > 0) {
    lines.push("## Precisam de revisão humana");
    lines.push("");
    for (const r of needsHuman) {
      lines.push(`- **${r.email.id}** (${escapePipe(r.email.subject)}): ${r.decision.reason}`);
    }
    lines.push("");
  }

  // Sinalizados por injection
  const flagged = results.filter((r) => r.injectionFlagged);
  if (flagged.length > 0) {
    lines.push("## Sinalizados por prompt injection");
    lines.push("");
    for (const r of flagged) {
      lines.push(
        `- **${r.email.id}**: padrões \`${r.injectionMatches.join(", ")}\` — classificado, sem ação automática.`,
      );
    }
    lines.push("");
  }

  lines.push("## Auditoria");
  lines.push("");
  lines.push(`Log da run (JSONL, append-only): \`${auditFile}\``);
  lines.push("");
  return lines.join("\n");
}

function escapePipe(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
