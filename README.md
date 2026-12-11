# email-triage-agent

Um agente de triagem de e-mails: ele lê cada mensagem, classifica, decide o que fazer com ela e registra cada decisão, com travas de segurança que impedem apagar ou enviar algo sem revisão humana.

O classificador atual é por regras determinísticas: offline, previsível e testável. A interface de classificação é a mesma que um classificador com LLM usaria, então a troca é localizada. A arquitetura é de agente e está pronta para LLM.

> **Protótipo de portfólio.** Este projeto demonstra, com dados fictícios, o núcleo de um agente de triagem de e-mails: classificação, regras de negócio auditáveis e travas de segurança. Ele não se conecta a nenhuma caixa de e-mail real: não há Gmail API, OAuth, chamada a LLM nem envio de e-mail.

## Sem modelo de linguagem

O classificador é por regras. Ele não entende nuance como um modelo entenderia: é previsível e testável, mas limitado a padrões explícitos.

## Por que existe

Triar e-mail é um trabalho repetitivo e arriscado: um e-mail financeiro apagado por engano, um boleto perdido no meio de promoções, uma mensagem maliciosa que parece legítima. A lógica segue o fluxo que o autor usa para triar a própria caixa de e-mail. Todos os exemplos são fictícios: nenhum e-mail, nome ou valor real foi usado.

## O loop do agente

Cada e-mail passa pelo mesmo pipeline, sempre na mesma ordem:

1. **Percebe:** lê a mensagem de `fixtures/emails.json` (10 e-mails fictícios).
2. **Mascara:** dados sensíveis no corpo (cartão validado por Luhn, CPF/CNPJ, códigos de verificação). Só o corpo é mascarado; o assunto vai como está para a classificação e o log.
3. **Verifica:** triagem de prompt injection por padrões. Mensagem sinalizada continua classificada, mas nunca sofre ação automática.
4. **Aplica as regras de negócio:** lista de remetentes confiáveis, anexo de nota fiscal, promoção expirada, envio em massa (detectado, sem efeito na decisão neste protótipo).
5. **Classifica:** numa taxonomia fechada de 7 categorias, com prioridade e matriz de oportunidade 1–5 para promoções.
6. **Decide:** a ação com a função pura `decide()`. As regras vencem qualquer sugestão do classificador.
7. **Registra:** cada decisão no audit log local (JSONL, só adiciona registros).
8. **Relata:** imprime um relatório Markdown no terminal.

- **Simulação é o padrão:** sem `--apply`, só relata. Com `--apply`, a "execução" é apenas o registro das ações no audit log. Não existe caixa real neste protótipo, e isso está documentado no código.
- **Se algo dá errado, o e-mail nunca some em silêncio:** classificação inválida vira `falha` e erro temporário (como falta de quota) vira `pendente` (dá para simular com `--simulate-quota <id>`).

Os 10 e-mails fictícios exercitam as 7 categorias, além de um caso de prompt injection e um falso positivo documentado.

## Segurança como requisito

A segurança foi desenhada junto com o agente, não adicionada depois:

- **Determinístico e testável:** regras explícitas, sem comportamento oculto. O mesmo e-mail sempre produz a mesma decisão.
- **Mascaramento do corpo:** cartão (só se validado por Luhn, para não mascarar número de pedido por engano), CPF/CNPJ e códigos de verificação são mascarados no corpo antes do log. O assunto não é mascarado: ele vai como está para a classificação, o audit log e o relatório.
- **Triagem de prompt injection:** por padrões, antes de qualquer ação. Mensagem sinalizada é classificada, mas nunca gera rascunho nem sofre ação destrutiva. Falsos positivos documentados e testados: frases comuns que parecem comandos, mas não disparam o alarme, como "Operating system: macOS", "forward this email to the facilities team" e "You are now subscribed".
- **Lixeira reversível:** não existe exclusão permanente no código.
- **Aprovação humana:** nada é enviado; nenhuma resposta é gerada neste protótipo.
- **Nenhuma ação silenciosa:** toda decisão é registrada e relatada.
- **Sem segredos no repo:** nenhuma credencial, token, telefone real, remetente real ou dado de negócio. Todos os exemplos são fictícios (domínios `*-exemplo.com` e `*-exemplo.com.br`).
- **Sem métricas de acurácia publicadas:** este protótipo não mede acurácia contra um dataset rotulado. Os 10 fixtures demonstram o comportamento esperado, não provam desempenho em caixa real.

**Limites da triagem por padrões:** não cobre todos os idiomas, ataques sem as frases conhecidas, letras parecidas de outros alfabetos (homoglyphs) nem conteúdo em imagens/anexos. A última linha de defesa é sempre uma pessoa: nada é enviado e nada é apagado permanentemente sem revisão humana.

## Taxonomia (fechada)

| Categoria | Ação padrão |
| --- | --- |
| `financeiro` | Preservar + sinalizar para revisão humana. **Nunca apagar.** |
| `operacional` | Arquivar; preservar se houver anexo de nota fiscal. |
| `carreira` | Extrair empresa, cargo, modelo de trabalho e link da vaga; arquivar depois da extração. |
| `newsletter` | Apenas etiquetar; o descarte é decisão do usuário. |
| `promocional` | Matriz de oportunidade 1–5 (1 → lixeira; 2–3 → etiquetar; 4–5 → sinalizar para revisão humana). |
| `suporte` | Arquivar com etiqueta; prioridade alta se houver prazo. |
| `ruido` | Lixeira (reversível; nunca exclusão permanente). |

Uma promoção expirada cai direto no nível 1 da matriz e vai para a lixeira, sem notificação.

## Tecnologias

- **TypeScript** (strict) + **Node.js 20+**: zero dependências de runtime; só TypeScript e `@types/node` (dev).
- **node:test** para os testes, sem framework externo.
- Configuração por arquivos (`config/`), sem banco de dados e sem serviços externos. Em runtime só `config/interesses.json` é carregado. Os outros dois arquivos (`categorias.json` e `rules.md`) existem para documentar as regras para quem lê o código.

## Como rodar

Pré-requisitos: Node.js 20+.

```bash
npm install
npm run build
npm test

# Simulação (padrão). As fixtures usam 2026-12-04 como data de referência:
npm run triage -- --date 2026-12-04

# "Execução": registra as ações como aplicadas no audit log:
npm run triage -- --date 2026-12-04 --apply

# Forçar erro transitório (quota) no e-mail ex-04, que vira pendente:
npm run triage -- --date 2026-12-04 --simulate-quota ex-04

# Outras fixtures:
npm run triage -- --fixtures ./meus-emails.json --date 2026-12-04
```

O audit log fica em `audit-logs/YYYY-MM-DD.jsonl` (não é enviado ao repositório). Cada linha é um JSON com run, e-mail, categoria, ação, estado e motivo. Dá para consultar com `grep` ou `jq`.

## Estrutura

```
email-triage-agent/
├── README.md
├── .gitignore
├── LICENSE                     # MIT
├── package.json                # só TypeScript + @types/node (dev)
├── tsconfig.json               # strict
├── config/
│   ├── categorias.json         # catálogo fechado de categorias
│   ├── interesses.json         # interesses p/ matriz de oportunidade
│   └── rules.md                # regras de negócio em linguagem humana
├── fixtures/
│   └── emails.json             # 10 e-mails fictícios
├── src/
│   ├── index.ts                # CLI
│   ├── types.ts                # tipos: taxonomia, ações, estados
│   ├── classify.ts             # classificador determinístico + validação de schema
│   ├── rules.ts                # pré-filtro: whitelist, NF, expiração
│   ├── decide.ts               # função pura: classificação → ação final
│   ├── redact.ts               # mascaramento (Luhn, CPF/CNPJ)
│   ├── injection.ts            # triagem de prompt injection
│   ├── opportunity.ts          # matriz de oportunidade 1–5
│   ├── audit.ts                # log JSONL (só adiciona registros)
│   └── report.ts               # relatório Markdown
├── tests/                      # node:test (decide, redact, injection, classify, opportunity)
└── audit-logs/                 # gerado em runtime (não vai para o repo)
```

## O que isso demonstra

- **Arquitetura de agente:** pipeline em estágios, decisão separada da classificação, cada decisão registrada.
- **Decisões reversíveis e auditadas:** simulação por padrão, ações reversíveis, regras com precedência explícita, nada silencioso.
- **Segurança aplicada:** mascaramento, triagem de injection, falsos positivos documentados e testados.
- **46 testes automatizados** (`node:test`, sem framework): `decide` (9), `redact` (11), `injection` (11), `classify` (8), `opportunity` (7).
- **TypeScript strict e Node.js 20+.**

## Próximos passos

- Gmail API + OAuth (leitura, etiquetas, lixeira e rascunhos, sem envio)
- Classificação com LLM de saída estruturada validada por schema
- Dataset de avaliação rotulado + relatório de métricas
- Dashboard de revisão humana

## Licença

MIT. Veja [LICENSE](LICENSE).
