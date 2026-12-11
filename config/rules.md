# Regras de negócio (versão legível por humanos)

Tradução, em linguagem empresarial, das regras reais de triagem que
originaram o projeto. Elas são determinísticas e versionadas aqui — não
estão escondidas dentro de nenhum prompt. Qualquer pessoa pode lê-las,
auditá-las e alterá-las sem tocar no código.

## Regra 1 — Preservação financeira
Qualquer mensagem classificada como `financeiro` é preservada e sinalizada
para revisão humana. **Nenhuma automação pode apagá-la.** A whitelist de
remetentes financeiros (ver `src/rules.ts`) tem precedência sobre qualquer
classificação: se o remetente está na whitelist, a categoria é `financeiro`
mesmo que o resto do conteúdo pareça marketing.

## Regra 2 — Nota fiscal
Mensagens de status de pedido podem ser descartadas — **exceto as que
contêm nota fiscal em anexo**, que são preservadas e etiquetadas como
comprovante. A detecção é por anexo: nome de arquivo com padrão de
NF-e/DANFE (`.pdf` com "nfe", "danfe" ou "nota-fiscal" no nome) ou de
boleto/fatura (nome contendo "boleto" ou "fatura"). Um anexo de
boleto/fatura também classifica a mensagem como `financeiro`.

## Regra 3 — Promoções expiradas
Ofertas com prazo vencido são descartadas diretamente, sem notificação.
A data de expiração é extraída do corpo por padrão (ex.: "válido até
DD/MM", "expira em DD/MM") e comparada com a data da run.

## Regra 4 — Amostragem antes de ação em massa
Antes de aplicar uma ação a **todas** as mensagens de um mesmo remetente,
o agente avalia uma amostra (5–10 mensagens). Se houver **um único item
útil** na amostra, nenhuma mensagem daquele remetente é descartada em
massa. Fora do escopo deste protótipo (não há caixa real nem ação em
massa por remetente).

## Regra 5 — Lixeira reversível
Nenhuma exclusão é permanente. Tudo vai para a lixeira (recuperável).
O agente **não possui** nenhuma chamada de exclusão permanente no código.

## Regra 6 — Aprovação humana
Nenhuma mensagem é enviada. Rascunhos de resposta são salvos para
revisão. O envio automático está fora de escopo por princípio.

## Regra 7 — Relatório de tudo
Toda ação é registrada no log de auditoria e comunicada no relatório da
run. Não existe ação silenciosa.

## Regra 8 — Marcar como lido não é triagem
O agente não marca mensagens como lidas como parte da triagem.

## Regra 9 — E-mails de carreira viram pesquisa
Mensagens da categoria `carreira` não são apenas arquivadas: o agente
extrai empresa, cargo, modelo de trabalho e link da vaga. A mensagem
original é arquivada **depois** da extração — nunca antes.
