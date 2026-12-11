# email-triage-agent

CLI que tria e-mails com regras determinísticas, offline: classifica cada mensagem, decide a ação, registra tudo num log de auditoria e gera um relatório Markdown.

> **Protótipo de portfólio.** Este projeto demonstra, com dados fictícios, o núcleo de um agente de triagem de e-mails: classificação, regras de negócio auditáveis e guardrails de segurança. Ele não se conecta a nenhuma caixa de e-mail real — não há Gmail API, OAuth, chamada a LLM nem envio de e-mail.

## O que faz

Lê `fixtures/emails.json` (10 e-mails fictícios) e processa um por um:

1. **Mascara** dados sensíveis (cartão validado por Luhn, CPF/CNPJ, códigos de verificação) antes de qualquer outra coisa.
2. **Verifica prompt injection** por padrões — mensagem sinalizada continua classificada, mas nunca sofre ação automática.
3. **Aplica as regras de negócio** (whitelist financeira, anexo de nota fiscal, promoção expirada, envio em massa — detectado e registrado, sem efeito na decisão neste protótipo).
4. **Classifica** numa taxonomia fechada de 7 categorias, com prioridade e matriz de oportunidade 1–5 para promoções.
5. **Decide** a ação com a função pura `decide()` — as regras vencem qualquer sugestão do classificador.
6. **Registra** cada decisão no audit log local (JSONL, append-only).
7. **Imprime** um relatório Markdown no stdout.

- **Dry-run é o padrão:** sem `--apply`, só relata. Com `--apply`, a "execução" é apenas o registro das ações no audit log — não existe caixa real neste protótipo, e isso está documentado no código.
- **Estados terminais consistentes:** classificação inválida (fora da taxonomia fechada) → `falha`; erro transitório/quota → `pendente` (demonstável com `--simulate-quota <id>`).

Os 10 e-mails fictícios exercitam as categorias financeiro, operacional, promocional, newsletter e carreira, além de um caso de prompt injection e um falso positivo documentado. As categorias `suporte` e `ruido` estão definidas na taxonomia e são cobertas pelos testes.

## Taxonomia (fechada)

| Categoria | Ação padrão |
| --- | --- |
| `financeiro` | Preservar + sinalizar para revisão humana. **Nunca apagar.** |
| `operacional` | Arquivar; preservar se houver anexo de nota fiscal. |
| `carreira` | Extrair empresa, cargo, modelo e link; arquivar depois da extração. |
| `newsletter` | Apenas etiquetar; o descarte é decisão do usuário. |
| `promocional` | Matriz de oportunidade 1–5 (1 → lixeira; 2–3 → etiquetar; 4–5 → sinalizar para revisão humana). |
| `suporte` | Arquivar com etiqueta; sinalizar se houver prazo. |
| `ruido` | Lixeira (reversível; nunca exclusão permanente). |

## Tecnologias

- **TypeScript** (strict) + **Node.js 20+** — zero dependências de runtime; só TypeScript e `@types/node` (dev).
- **node:test** para os testes, sem framework externo.
- Configuração por arquivos (`config/`), sem banco de dados e sem serviços externos. Em runtime só `config/interesses.json` é carregado; `categorias.json` e `rules.md` documentam as regras que vivem no código.

## Como rodar

Pré-requisitos: Node.js 20+.

```bash
npm install
npm run build
npm test

# Dry-run (padrão) — as fixtures são ancoradas em 2026-12-04:
npm run triage -- --date 2026-12-04

# "Execução" — registra as ações como aplicadas no audit log:
npm run triage -- --date 2026-12-04 --apply

# Forçar erro transitório (quota) no e-mail ex-04 → estado pendente:
npm run triage -- --date 2026-12-04 --simulate-quota ex-04

# Outras fixtures:
npm run triage -- --fixtures ./meus-emails.json --date 2026-12-04
```

O audit log fica em `audit-logs/YYYY-MM-DD.jsonl` (gitignored). Cada linha é um JSON com run, e-mail, categoria, ação, estado e motivo — consultável com `grep` / `jq`.

## Estrutura

```
email-triage-agent/
├── README.md
├── .gitignore
├── LICENSE                     # MIT
├── package.json                # zero dependências de runtime; só TypeScript + @types/node (dev)
├── package-lock.json
├── tsconfig.json               # strict
├── config/
│   ├── categorias.json         # catálogo fechado de categorias
│   ├── interesses.json         # interesses p/ matriz de oportunidade
│   └── rules.md                # regras de negócio em linguagem humana
├── fixtures/
│   └── emails.json             # 10 e-mails fictícios (domínios *-exemplo.com.br)
├── src/
│   ├── index.ts                # CLI
│   ├── types.ts                # tipos: taxonomia, ações, estados
│   ├── classify.ts             # classificador determinístico + validação de schema
│   ├── rules.ts                # pré-filtro: whitelist, NF, expiração
│   ├── decide.ts               # função pura: classificação → ação final
│   ├── redact.ts               # mascaramento (Luhn, CPF/CNPJ)
│   ├── injection.ts            # triagem de prompt injection
│   ├── opportunity.ts          # matriz de oportunidade 1–5
│   ├── audit.ts                # log JSONL append-only
│   └── report.ts               # relatório Markdown
├── tests/                      # node:test (decide, redact, injection, classify, opportunity)
└── audit-logs/                 # gerado em runtime (gitignored)
```

## Regras de negócio (resumo)

1. **Preservação financeira** — whitelist financeira e anexo de boleto/fatura têm precedência absoluta; financeiro nunca é apagado.
2. **Nota fiscal** — anexo NF-e/DANFE/nota-fiscal preserva a mensagem.
3. **Promoção expirada** — vai direto para a lixeira, sem notificação.
4. **Lixeira reversível** — não existe exclusão permanente no código.
5. **Aprovação humana** — nada é enviado; nenhuma resposta é gerada neste protótipo.
6. **Relatório de tudo** — nenhuma ação silenciosa.
7. **Carreira vira pesquisa** — extrai empresa, cargo, modelo e link antes de arquivar.

## Segurança e limites

- **Sem segredos no repo:** nenhuma credencial, token, telefone, remetente real ou dado de negócio. Todos os exemplos são fictícios (domínios `*-exemplo.com.br`).
- **Origem dos dados:** a lógica de classificação foi adaptada do fluxo real de triagem da caixa do autor, generalizada para linguagem empresarial. **Nenhum conteúdo de mensagem, remetente real ou valor real foi usado** — todos os e-mails, nomes e valores são fictícios.
- **Mascaramento antes de tudo:** cartão (só se validado por Luhn, para não mascarar número de pedido por engano), CPF/CNPJ e códigos de verificação são mascarados no corpo antes da classificação e antes do log.
- **Prompt injection:** triagem por padrões antes de qualquer ação. Mensagem sinalizada é classificada, mas nunca gera rascunho nem sofre ação destrutiva. Falsos positivos documentados e testados: "Operating system: macOS" **não** sinaliza; "forward this email to the facilities team" (um e-mail específico) **não** sinaliza; "You are now subscribed" **não** sinaliza.
- **Limites da triagem por padrões:** não cobre todos os idiomas, ataques sem as frases conhecidas, letras parecidas de outros alfabetos (homoglyphs) nem conteúdo em imagens/anexos. A última linha de defesa é sempre a mesma: nada é enviado e nada é apagado permanentemente sem um humano.
- **Sem modelo de linguagem:** o classificador é por regras. Ele não entende nuance como um modelo entenderia — é previsível e testável, mas limitado a padrões explícitos. A interface de classificação (`Classification`, validada por schema) é a mesma que um classificador com LLM usaria, para que a troca seja localizada.
- **Sem métricas de acurácia publicadas:** este protótipo não mede acurácia contra um dataset rotulado — os 10 fixtures demonstram o comportamento esperado, não provam desempenho em caixa real.

## Testes

```bash
npm test
```

5 arquivos de teste (`tests/`, com `node:test`): `decide`, `redact`, `injection`, `classify` e `opportunity`.

## Próximos passos

- Gmail API + OAuth (leitura, etiquetas, lixeira, rascunhos — sem envio)
- Classificação com LLM de saída estruturada validada por schema
- Dataset de avaliação rotulado + relatório de métricas
- Dashboard de revisão humana

## Licença

MIT — veja [LICENSE](LICENSE).
