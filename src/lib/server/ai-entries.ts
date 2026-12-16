import { householdRef } from "@/lib/server/firebase-admin";
import { aiOriginLabel, sha256, type AiToken } from "@/lib/server/ai-auth";
import type { EntryPayload } from "@/lib/ai-access";
import {
  HouseholdData,
  PrivateEntry,
  Profile,
  createInitialData,
  normalizeFinancialSettings,
  uniqueMonthlyDeposits,
} from "@/lib/household";

const ATTRIBUTION: Record<string, Profile | "Casa"> = {
  casa: "Casa",
  douglas: "Douglas Alexander",
  bruna: "Bruna Toth",
};

/**
 * Aplica o lançamento direto (sem aprovação), de forma atômica e idempotente:
 * o ID deriva de token + idempotencyKey, então repetir a chamada não duplica.
 * Auditoria gravada na mesma transação.
 */
export async function applyAiEntry(token: AiToken, payload: EntryPayload, idempotencyKey: string, source?: string) {
  const db = householdRef().firestore;
  const entryId = `ai_${sha256(`${token.tokenId}:${idempotencyKey}`).slice(0, 32)}`;
  const shared = householdRef().collection("shared");
  const origin = aiOriginLabel(token);
  const now = new Date().toISOString();
  const meta = { origin, viaAi: true, aiTokenId: token.tokenId, recordedAt: now };

  const targetRef =
    payload.kind === "privateEntry"
      ? db.collection("users").doc(token.uid).collection("private").doc(entryId)
      : shared.doc(
          payload.kind === "sharedTransaction"
            ? `transaction_${entryId}`
            : payload.kind === "deposit"
              ? `deposit_${entryId}`
              : `billPayment_${entryId}`,
        );
  const auditRef = householdRef().collection("aiAudit").doc(`entry_${entryId}`);

  const result = await db.runTransaction(async (tx) => {
    const existing = await tx.get(targetRef);
    if (existing.exists) return { entryId, duplicate: true };

    if (payload.kind === "sharedTransaction") {
      tx.set(targetRef, {
        id: entryId,
        type: "transaction",
        transactionType: payload.transactionType,
        amount: payload.amount,
        date: payload.date,
        description: payload.description,
        category: payload.category ?? "Outros",
        createdBy: token.profile,
        createdByUid: token.uid,
        attributedTo: ATTRIBUTION[payload.attributedTo ?? "casa"],
        ...(payload.note ? { note: payload.note } : {}),
        ...meta,
      });
    } else if (payload.kind === "deposit") {
      tx.set(targetRef, {
        id: entryId,
        type: "deposit",
        month: payload.month ?? payload.date.slice(0, 7),
        uid: token.uid,
        profile: token.profile,
        amount: payload.amount,
        receivedOn: payload.date,
        description: payload.description,
        ...meta,
      });
    } else if (payload.kind === "billPayment") {
      tx.set(targetRef, {
        id: entryId,
        type: "billPayment",
        billId: payload.billId,
        month: payload.month ?? payload.date.slice(0, 7),
        amount: payload.amount,
        paidOn: payload.date,
        ...(payload.category ? { category: payload.category } : {}),
        description: payload.description,
        ...meta,
      });
    } else {
      tx.set(targetRef, {
        id: entryId,
        kind: payload.transactionType ?? "expense",
        title: payload.description,
        amount: payload.amount,
        date: payload.date,
        month: payload.date.slice(0, 7),
        category: payload.category ?? "Outros",
        ...(payload.note ? { note: payload.note } : {}),
        ...meta,
      });
    }

    tx.set(auditRef, {
      action: "entry.created",
      entryId,
      kind: payload.kind,
      amount: payload.amount,
      date: payload.date,
      description: payload.description,
      category: payload.category ?? null,
      ownerUid: token.uid,
      profile: token.profile,
      tokenId: token.tokenId,
      tokenLabel: token.label,
      source: source ?? null,
      at: now,
    });
    return { entryId, duplicate: false };
  });

  return { ...result, origin };
}

/** Carrega os dados compartilhados no mesmo formato do cliente (para o resumo). */
export async function loadHouseholdData(): Promise<HouseholdData> {
  const snap = await householdRef().collection("shared").get();
  const docs = snap.docs.map((d) => ({ ...d.data(), docId: d.id }) as Record<string, unknown> & { docId: string });
  const byType = (type: string) =>
    docs.filter((d) => d.type === type).map(({ docId: _docId, ...rest }) => rest);
  const config = docs.find((d) => d.docId === "settings");
  const defaults = createInitialData();
  const completions: HouseholdData["completions"] = {};
  for (const item of docs.filter((d) => d.type === "taskCompletions")) {
    if (item.items && typeof item.items === "object") Object.assign(completions, item.items);
  }
  return {
    ...defaults,
    transactions: (byType("transaction") as Array<Record<string, unknown>>).map((t) => ({
      ...t,
      type: t.transactionType === "income" ? "income" : "expense",
    })) as HouseholdData["transactions"],
    bills: byType("bill") as HouseholdData["bills"],
    billPayments: byType("billPayment") as HouseholdData["billPayments"],
    sharedDebts: byType("sharedDebt") as HouseholdData["sharedDebts"],
    debtPayments: byType("debtPayment") as HouseholdData["debtPayments"],
    deposits: uniqueMonthlyDeposits(
      docs.filter((d) => d.type === "deposit").map(({ docId, ...rest }) => ({ ...rest, id: docId })) as HouseholdData["deposits"],
    ),
    reserveContributions: byType("reserveContribution") as HouseholdData["reserveContributions"],
    notes: (byType("houseNote") as HouseholdData["notes"]).sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)),
    ),
    completions,
    taskDefinitions: Array.isArray(config?.taskDefinitions)
      ? (config.taskDefinitions as HouseholdData["taskDefinitions"])
      : defaults.taskDefinitions,
    categories: Array.isArray(config?.categories) ? (config.categories as string[]) : defaults.categories,
    budgets: config?.budgets && typeof config.budgets === "object" ? (config.budgets as Record<string, number>) : {},
    financialSettings: normalizeFinancialSettings(config?.financialSettings),
  };
}

export async function loadPrivateEntries(uid: string): Promise<PrivateEntry[]> {
  const snap = await householdRef().firestore.collection("users").doc(uid).collection("private").get();
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as PrivateEntry);
}
