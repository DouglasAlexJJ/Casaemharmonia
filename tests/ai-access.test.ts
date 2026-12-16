import test from "node:test";
import assert from "node:assert/strict";
import {
  expandScopes,
  scopeForKind,
  validateEntry,
  validateNote,
  validateScopes,
  validateTaskCompletion,
} from "../src/lib/ai-access.ts";
import { createInitialData } from "../src/lib/household.ts";
import { summarizeMonth, summarizePrivate } from "../src/lib/summary.ts";
import { taskDaySummary, taskHistory } from "../src/lib/tasks-summary.ts";

test("aceita lançamento compartilhado e arredonda centavos", () => {
  const r = validateEntry({
    kind: "sharedTransaction", transactionType: "expense", amount: 30.005,
    date: "2026-12-15", description: "Mercado", attributedTo: "bruna",
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.amount, 30.01);
    assert.equal(r.value.attributedTo, "bruna");
    assert.equal(r.value.category, "Outros");
  }
});

test("rejeita valor negativo, data impossível e descrição vazia", () => {
  assert.equal(validateEntry({ kind: "privateEntry", transactionType: "expense", amount: -1, date: "2026-12-15", description: "x" }).ok, false);
  assert.equal(validateEntry({ kind: "privateEntry", transactionType: "expense", amount: 1, date: "2026-02-30", description: "x" }).ok, false);
  assert.equal(validateEntry({ kind: "privateEntry", transactionType: "expense", amount: 1, date: "2026-12-15", description: " " }).ok, false);
  assert.equal(validateEntry({ kind: "sharedTransaction", amount: 1, date: "2026-12-15", description: "x" }).ok, false);
});

test("escopo privado separado do compartilhado; legado da v1 expande", () => {
  assert.equal(scopeForKind("privateEntry"), "write:private");
  assert.equal(scopeForKind("deposit"), "write:shared");
  assert.deepEqual(
    expandScopes(["propose:shared", "read:status"]).sort(),
    ["notes:shared", "read:summary", "tasks:read", "tasks:write", "write:shared"],
  );
  assert.equal(validateScopes(undefined).includes("tasks:write"), true);
});

test("recado e conclusão de tarefa validados", () => {
  assert.equal(validateNote({ text: "Falta lançar o VR", kind: "reminder" }).ok, true);
  assert.equal(validateNote({ text: " " }).ok, false);
  const done = validateTaskCompletion({ taskId: "dishes-alternating" });
  assert.equal(done.ok, true);
  if (done.ok) assert.equal(done.value.done, true);
  assert.equal(validateTaskCompletion({ taskId: "x", doneBy: "vizinho" }).ok, false);
});

function sampleData() {
  const data = createInitialData();
  data.deposits = [
    { id: "d1", month: "2026-12", uid: "u1", profile: "Douglas Alexander", amount: 3000, receivedOn: "2026-12-05" },
    { id: "d2", month: "2026-12", uid: "u2", profile: "Bruna Toth", amount: 2000, receivedOn: "2026-12-05" },
  ];
  data.transactions = [
    {
      id: "t1", type: "expense", amount: 180, date: "2026-12-15", description: "Mercado",
      category: "Mercado", createdBy: "Bruna Toth", createdByUid: "u2",
      attributedTo: "Casa", origin: "Meu Muse · Bruna", viaAi: true,
    },
    {
      id: "t2", type: "income", amount: 150, date: "2026-12-14", description: "Freelance",
      category: "Outros", createdBy: "Douglas Alexander", createdByUid: "u1",
      attributedTo: "Douglas Alexander", origin: "Meu Muse · Douglas", viaAi: true,
    },
    {
      id: "t3", type: "expense", amount: 999, date: "2026-11-14", description: "Mês passado",
      category: "Outros", createdBy: "Douglas Alexander", createdByUid: "u1",
    },
  ];
  data.bills = [{ id: "b1", name: "Luz", category: "Contas", kind: "variable", plannedAmount: 284.15, dueDay: 15 }];
  data.billPayments = [{ id: "p1", billId: "b1", month: "2026-12", amount: 284.15, paidOn: "2026-12-15" }];
  return data;
}

test("resumo do mês: entradas, saídas, categoria, pessoa e origem", () => {
  const s = summarizeMonth(sampleData(), "2026-12");
  assert.equal(s.income, 5150);
  assert.equal(s.expense, 464.15);
  assert.equal(s.balance, 4685.85);
  assert.equal(s.byPerson["Douglas Alexander"].income, 3150);
  assert.equal(s.byPerson["Bruna Toth"].income, 2000);
  assert.equal(s.byPerson.Casa.expense, 464.15);
  assert.equal(s.byCategory.find((c) => c.category === "Mercado")?.expense, 180);
  assert.equal(s.recent[0].origin, "Meu Muse · Bruna");
  assert.equal(s.recent[0].viaAi, true);
});

test("resumo privado só do dono e separa dívida", () => {
  const s = summarizePrivate(
    [
      { id: "1", kind: "expense", title: "Marmita", amount: 30, date: "2026-12-15", category: "Restaurantes" },
      { id: "2", kind: "income", title: "Freela", amount: 50, date: "2026-12-15" },
      { id: "3", kind: "debt", title: "Cartão", balance: 500, monthlyPayment: 100 },
    ],
    "2026-12",
  );
  assert.equal(s.balance, 20);
  assert.equal(s.debts[0].balance, 500);
});

test("tarefas do dia: responsável, progresso e histórico", () => {
  const data = createInitialData();
  const wednesday = new Date(2026, 11, 16, 12); // 16/12/2026, quarta (limpeza)
  const day = taskDaySummary(data, wednesday);
  assert.ok(day.total > 5);
  assert.equal(day.done, 0);
  assert.ok(day.tasks.some((t) => t.title.startsWith("Limpeza")));
  const first = day.tasks[0];
  data.completions[`${first.id}:2026-12-16`] = {
    by: "Douglas Alexander", uid: "u1", completedAt: "2026-12-16T20:00:00.000Z",
    origin: "Meu Muse · Douglas", viaAi: true,
  };
  const after = taskDaySummary(data, wednesday);
  assert.equal(after.done, 1);
  assert.equal(taskHistory(data)[0].title, first.title);
  assert.equal(taskHistory(data)[0].doneBy, "Douglas Alexander");
});
