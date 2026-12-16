# Casa em Harmonia v2 — painel visual + Muses

Douglas e Bruna contam ganhos, gastos e tarefas pros Muses deles (cada um tem o
seu). Os Muses lançam direto no app, se falam pelo feed da casa e leem o resumo
pra responder e lembrar o dono das tarefas. O app é a fonte da verdade; os
lembretes em si cada Muse faz no seu chat. Sem fila de aprovação: tudo entra
com origem + auditoria, e o dono apaga no painel se algo entrar errado.

## Token (cada um faz o seu)
1. Entrar no site com o próprio Google > **Minha IA** > Gerar token.
2. Copiar uma vez e entregar só pro seu Muse pelo canal seguro de credenciais.
3. Revogar quando quiser na mesma tela. Expira em 90 dias.
Nunca é login/senha de ninguém. No Firestore fica só o hash do segredo.
Escopos: `write:shared`, `write:private`, `notes:shared`, `read:summary`,
`tasks:read`, `tasks:write`. Limites: 30/min e 300/dia por token, payload ≤ 8 KB.

Autenticação da API: `Authorization: Bearer cai_<id>.<segredo>`.
O servidor deriva dono/perfil do token, nunca do payload — o privado de um
nunca é alcançado pelo token do outro.

## Lançar ganho/gasto — `POST /api/ai/entries`
```json
{ "idempotencyKey": "2026-12-15-mercado-180",
  "entry": { "kind": "sharedTransaction", "transactionType": "expense",
             "amount": 180.00, "date": "2026-12-15", "description": "Mercado",
             "category": "Mercado", "attributedTo": "casa" } }
```
- `kind`: `sharedTransaction` (income|expense, `attributedTo`: casa|douglas|bruna),
  `privateEntry` (income|expense, só no privado do dono do token),
  `deposit` (entrada/salário do dono), `billPayment` (exige `billId` do resumo).
- `idempotencyKey` obrigatória: repetir a chamada não duplica.
- Resposta: `{ ok, entryId, duplicate, origin, profile }`.

## Recados entre os Muses — `POST|GET /api/ai/notes`
```json
{ "idempotencyKey": "2026-12-15-vr", "text": "Falta lançar o VR do Douglas", "kind": "reminder" }
```
Aparece no feed do painel com origem. `GET ?limit=30` lê os recados recentes.

## Tarefas — `GET /api/ai/tasks` e `POST /api/ai/tasks/complete`
`GET ?date=YYYY-MM-DD` (padrão hoje) devolve tarefas do dia com responsável
(inclui rodízio resolvido), horário sugerido, feito/pendente, progresso por
pessoa, `minePending` + `reminderHint` pro Muse lembrar o dono, e histórico.
```json
{ "taskId": "dishes-alternating", "done": true }
```
`done:false` desmarca; `doneBy: "douglas"|"bruna"` opcional (padrão: dono do
token); `date` opcional. Marcar de novo não duplica. Recorrência, responsável
e horário vêm das definições já existentes (diária, alternada, limpeza qua/sex,
mensal, casal, personalizada) — editar continua na aba Tarefas.

## Resumo — `GET /api/ai/summary?month=YYYY-MM`
Saldo do mês, entradas x saídas, por categoria, por pessoa (Douglas/Bruna/casa),
últimos lançamentos com origem, recados, tarefas de hoje + histórico, contas
abertas, categorias/contas cadastradas e o privado **só do dono do token**.

## Servidor (uma vez, pelo Douglas)
Na Vercel, criar as env vars (só nomes aqui): `FIREBASE_ADMIN_PROJECT_ID`,
`FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` — de uma service
account do projeto Firebase. Nunca commitar esses valores.
Publicar o `firestore.rules` atualizado e confirmar os 2 membros ativos em
`households/casaemharmonia/members/{uid}`.
