// Acesso das IAs (v2): lançamento direto, sem fila de aprovação.
// Cada dono gera um token próprio revogável; o servidor deriva dono/perfil do
// token (nunca do payload), grava com auditoria e idempotência, e o dono pode
// desfazer/apagar na tela. Privado continua isolado por dono.

export type AiScope = "write:shared" | "write:private" | "notes:shared" | "read:summary" | "tasks:read" | "tasks:write";
export const AI_SCOPES: AiScope[] = ["write:shared", "write:private", "notes:shared", "read:summary", "tasks:read", "tasks:write"];

// Escopos da v1 continuam valendo em tokens já gerados.
const LEGACY_SCOPE_MAP: Record<string, AiScope[]> = {
  "propose:shared": ["write:shared", "notes:shared", "tasks:read", "tasks:write"],
  "propose:private": ["write:private"],
  "read:status": ["read:summary", "tasks:read"],
};

export function expandScopes(scopes: unknown): AiScope[] {
  if (!Array.isArray(scopes)) return [];
  const out = new Set<AiScope>();
  for (const scope of scopes) {
    if (AI_SCOPES.includes(scope as AiScope)) out.add(scope as AiScope);
    for (const mapped of LEGACY_SCOPE_MAP[String(scope)] ?? []) out.add(mapped);
  }
  return [...out];
}

export function validateScopes(input: unknown): AiScope[] {
  const scopes = expandScopes(input);
  return scopes.length ? scopes : [...AI_SCOPES];
}

export type EntryKind = "sharedTransaction" | "privateEntry" | "deposit" | "billPayment";
export type EntryPayload = {
  kind: EntryKind;
  amount: number;
  date: string;
  description: string;
  category?: string;
  transactionType?: "income" | "expense";
  /** sharedTransaction: de quem é o lançamento no painel. Padrão: Casa. */
  attributedTo?: "casa" | "douglas" | "bruna";
  billId?: string;
  month?: string;
  note?: string;
};

export function scopeForKind(kind: EntryKind): AiScope {
  return kind === "privateEntry" ? "write:private" : "write:shared";
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

function str(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;
}

function validDate(date: string): boolean {
  if (!DATE.test(date)) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function validateEntry(input: unknown): { ok: true; value: EntryPayload } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "payload inválido" };
  const p = input as Record<string, unknown>;
  const kinds: EntryKind[] = ["sharedTransaction", "privateEntry", "deposit", "billPayment"];
  if (!kinds.includes(p.kind as EntryKind)) return { ok: false, error: "kind inválido" };
  const kind = p.kind as EntryKind;
  const amount = typeof p.amount === "number" ? p.amount : NaN;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    return { ok: false, error: "amount deve ser número entre 0 e 1000000" };
  }
  const date = str(p.date, 10);
  if (!date || !validDate(date)) return { ok: false, error: "date deve ser YYYY-MM-DD válida" };
  const description = str(p.description, 160);
  if (!description) return { ok: false, error: "description obrigatória (máx. 160)" };
  const value: EntryPayload = { kind, amount: Math.round(amount * 100) / 100, date, description };
  if (p.category !== undefined) {
    const c = str(p.category, 60);
    if (!c) return { ok: false, error: "category inválida" };
    value.category = c;
  }
  if (p.note !== undefined) {
    const n = str(p.note, 300);
    if (!n) return { ok: false, error: "note inválida" };
    value.note = n;
  }
  if (kind === "sharedTransaction" || kind === "privateEntry") {
    if (p.transactionType !== "income" && p.transactionType !== "expense") {
      return { ok: false, error: "transactionType income|expense" };
    }
    value.transactionType = p.transactionType;
    value.category = value.category ?? "Outros";
  }
  if (kind === "sharedTransaction" && p.attributedTo !== undefined) {
    if (p.attributedTo !== "casa" && p.attributedTo !== "douglas" && p.attributedTo !== "bruna") {
      return { ok: false, error: "attributedTo casa|douglas|bruna" };
    }
    value.attributedTo = p.attributedTo;
  }
  if (kind === "billPayment") {
    const billId = str(p.billId, 128);
    if (!billId) return { ok: false, error: "billId obrigatório" };
    value.billId = billId;
    value.month = typeof p.month === "string" && MONTH.test(p.month) ? p.month : date.slice(0, 7);
  }
  if (kind === "deposit") {
    value.month = typeof p.month === "string" && MONTH.test(p.month) ? p.month : date.slice(0, 7);
  }
  return { ok: true, value };
}

export type NotePayload = { text: string; kind: "note" | "reminder" };

export function validateNote(input: unknown): { ok: true; value: NotePayload } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "payload inválido" };
  const p = input as Record<string, unknown>;
  const text = str(p.text, 500);
  if (!text) return { ok: false, error: "text obrigatório (máx. 500)" };
  const kind = p.kind === "reminder" ? "reminder" : "note";
  return { ok: true, value: { text, kind } };
}

export function validateMonth(input: unknown, fallback: string): string {
  return typeof input === "string" && MONTH.test(input) ? input : fallback;
}

// Compatibilidade com a v1 (testes/imports antigos).
export type ProposalKind = EntryKind;
export type ProposalPayload = EntryPayload;
export const validateProposal = validateEntry;

export type TaskCompletionPayload = {
  taskId: string;
  date?: string;
  done: boolean;
  /** Quem fez; padrão é o dono do token. */
  doneBy?: "douglas" | "bruna";
};

export function validateTaskCompletion(
  input: unknown,
): { ok: true; value: TaskCompletionPayload } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "payload inválido" };
  const p = input as Record<string, unknown>;
  const taskId = str(p.taskId, 128);
  if (!taskId) return { ok: false, error: "taskId obrigatório" };
  const value: TaskCompletionPayload = { taskId, done: p.done !== false };
  if (p.date !== undefined) {
    const date = str(p.date, 10);
    if (!date || !validDate(date)) return { ok: false, error: "date deve ser YYYY-MM-DD válida" };
    value.date = date;
  }
  if (p.doneBy !== undefined) {
    if (p.doneBy !== "douglas" && p.doneBy !== "bruna") return { ok: false, error: "doneBy douglas|bruna" };
    value.doneBy = p.doneBy;
  }
  return { ok: true, value };
}
