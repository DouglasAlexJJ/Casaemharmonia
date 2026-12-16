import type { HouseholdData, PrivateEntry, Profile, Transaction } from "./household.ts";
import { PROFILES, normalizeTransactionType, uniqueMonthlyDeposits } from "./household.ts";

export type PersonTotals = { income: number; expense: number; balance: number };
export type CategoryTotal = { category: string; income: number; expense: number; total: number };
export type RecentEntry = {
  id: string;
  kind: "transaction" | "deposit" | "billPayment" | "debtPayment" | "reserve";
  direction: "income" | "expense";
  amount: number;
  date: string;
  description: string;
  category: string;
  person: Profile | "Casa";
  origin: string;
  viaAi: boolean;
  deletableId?: string;
  ownerUid?: string;
};

export type MonthSummary = {
  month: string;
  income: number;
  expense: number;
  balance: number;
  deposits: number;
  otherIncome: number;
  manualExpense: number;
  billsPaid: number;
  debtsPaid: number;
  reserve: number;
  byCategory: CategoryTotal[];
  byPerson: Record<Profile | "Casa", PersonTotals>;
  recent: RecentEntry[];
};

const round2 = (v: number) => Math.round(v * 100) / 100;
const inMonth = (date: string | undefined, month: string) => !!date && date.slice(0, 7) === month;

function personOf(t: Transaction): Profile | "Casa" {
  return t.attributedTo ?? t.createdBy;
}

/**
 * Resumo visual do mês a partir dos dados compartilhados.
 * Entradas = depósitos/salários recebidos + transações de receita.
 * Saídas = transações de despesa + contas pagas + parcelas de dívida pagas.
 * Reserva é mostrada à parte (não é gasto, é dinheiro guardado).
 */
export function summarizeMonth(data: HouseholdData, month: string, recentLimit = 15): MonthSummary {
  const deposits = uniqueMonthlyDeposits(data.deposits).filter((d) => d.month === month);
  const txs = data.transactions.filter((t) => inMonth(t.date, month));
  const incomeTxs = txs.filter((t) => normalizeTransactionType(t.type) === "income");
  const expenseTxs = txs.filter((t) => normalizeTransactionType(t.type) === "expense");
  const billPayments = data.billPayments.filter((p) => p.month === month);
  const debtPayments = data.debtPayments.filter((p) => p.month === month);
  const reserve = data.reserveContributions.filter((r) => r.month === month);

  const depositsTotal = deposits.reduce((s, d) => s + d.amount, 0);
  const otherIncome = incomeTxs.reduce((s, t) => s + t.amount, 0);
  const manualExpense = expenseTxs.reduce((s, t) => s + t.amount, 0);
  const billsPaid = billPayments.reduce((s, p) => s + p.amount, 0);
  const debtsPaid = debtPayments.reduce((s, p) => s + p.amount, 0);
  const income = depositsTotal + otherIncome;
  const expense = manualExpense + billsPaid + debtsPaid;

  const categories = new Map<string, CategoryTotal>();
  const addCategory = (category: string, direction: "income" | "expense", amount: number) => {
    const row = categories.get(category) ?? { category, income: 0, expense: 0, total: 0 };
    row[direction] += amount;
    row.total += amount;
    categories.set(category, row);
  };
  for (const t of txs) addCategory(t.category || "Outros", normalizeTransactionType(t.type), t.amount);
  for (const p of billPayments) {
    const bill = data.bills.find((b) => b.id === p.billId);
    addCategory(p.category || bill?.category || "Contas", "expense", p.amount);
  }
  if (debtsPaid > 0) addCategory("Dívidas", "expense", debtsPaid);
  if (depositsTotal > 0) addCategory("Salários e depósitos", "income", depositsTotal);

  const byPerson: MonthSummary["byPerson"] = {
    "Douglas Alexander": { income: 0, expense: 0, balance: 0 },
    "Bruna Toth": { income: 0, expense: 0, balance: 0 },
    Casa: { income: 0, expense: 0, balance: 0 },
  };
  for (const d of deposits) byPerson[d.profile].income += d.amount;
  for (const t of txs) byPerson[personOf(t)][normalizeTransactionType(t.type)] += t.amount;
  byPerson.Casa.expense += billsPaid + debtsPaid;
  for (const key of [...PROFILES, "Casa"] as const) {
    const row = byPerson[key];
    row.income = round2(row.income);
    row.expense = round2(row.expense);
    row.balance = round2(row.income - row.expense);
  }

  const recent: RecentEntry[] = [
    ...txs.map((t): RecentEntry => ({
      id: t.id,
      kind: "transaction",
      direction: normalizeTransactionType(t.type),
      amount: t.amount,
      date: t.date,
      description: t.description,
      category: t.category || "Outros",
      person: personOf(t),
      origin: t.origin ?? (t.viaAi ? `IA de ${t.createdBy.split(" ")[0]}` : `manual · ${t.createdBy.split(" ")[0]}`),
      viaAi: !!t.viaAi,
      deletableId: t.id,
      ownerUid: t.createdByUid,
    })),
    ...deposits.map((d): RecentEntry => ({
      id: d.id, kind: "deposit", direction: "income", amount: d.amount, date: d.receivedOn,
      description: "Pagamento recebido", category: "Salários e depósitos", person: d.profile,
      origin: `manual · ${d.profile.split(" ")[0]}`, viaAi: false, ownerUid: d.uid,
    })),
    ...billPayments.map((p): RecentEntry => {
      const bill = data.bills.find((b) => b.id === p.billId);
      return {
        id: p.id, kind: "billPayment", direction: "expense", amount: p.amount, date: p.paidOn,
        description: bill?.name ?? "Conta paga", category: p.category || bill?.category || "Contas",
        person: "Casa", origin: "conta da casa", viaAi: false,
      };
    }),
    ...debtPayments.map((p): RecentEntry => {
      const debt = data.sharedDebts.find((d) => d.id === p.debtId);
      return {
        id: p.id, kind: "debtPayment", direction: "expense", amount: p.amount, date: p.paidOn,
        description: debt?.name ?? "Parcela de dívida", category: "Dívidas",
        person: "Casa", origin: "dívida da casa", viaAi: false,
      };
    }),
    ...reserve.map((r): RecentEntry => ({
      id: r.id, kind: "reserve", direction: "expense", amount: r.amount, date: r.depositedOn,
      description: "Aporte na reserva", category: "Reserva", person: r.recordedBy,
      origin: `manual · ${r.recordedBy.split(" ")[0]}`, viaAi: false, ownerUid: r.recordedByUid,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, recentLimit);

  return {
    month,
    income: round2(income),
    expense: round2(expense),
    balance: round2(income - expense),
    deposits: round2(depositsTotal),
    otherIncome: round2(otherIncome),
    manualExpense: round2(manualExpense),
    billsPaid: round2(billsPaid),
    debtsPaid: round2(debtsPaid),
    reserve: round2(reserve.reduce((s, r) => s + r.amount, 0)),
    byCategory: [...categories.values()]
      .map((c) => ({ ...c, income: round2(c.income), expense: round2(c.expense), total: round2(c.total) }))
      .sort((a, b) => b.total - a.total),
    byPerson,
    recent,
  };
}

export function summarizePrivate(entries: PrivateEntry[], month: string) {
  const monthEntries = entries.filter((e) => inMonth(e.date, month) || e.month === month);
  const income = monthEntries.filter((e) => e.kind === "income").reduce((s, e) => s + (e.amount ?? 0), 0);
  const expense = monthEntries.filter((e) => e.kind === "expense").reduce((s, e) => s + (e.amount ?? 0), 0);
  const debts = entries.filter((e) => e.kind === "debt")
    .map((e) => ({ id: e.id, title: e.title, balance: e.balance ?? 0, monthlyPayment: e.monthlyPayment ?? 0, dueDate: e.dueDate ?? null }));
  return {
    month,
    income: round2(income),
    expense: round2(expense),
    balance: round2(income - expense),
    debts,
    recent: monthEntries
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
      .slice(0, 15)
      .map((e) => ({
        id: e.id, kind: e.kind, title: e.title, amount: e.amount ?? null,
        date: e.date ?? null, category: e.category ?? null, origin: e.origin ?? "manual", viaAi: !!e.viaAi,
      })),
  };
}
