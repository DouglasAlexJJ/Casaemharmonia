import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, householdRef } from "@/lib/server/firebase-admin";
import { expandScopes, type AiScope } from "@/lib/ai-access";

export type Member = { uid: string; profile: "Douglas Alexander" | "Bruna Toth" };
export type AiToken = Member & { tokenId: string; label: string; scopes: AiScope[] };

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export function newTokenSecret() { return randomBytes(32).toString("base64url"); }

export async function requireMember(req: Request): Promise<Member> {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) throw new HttpError(401, "login necessário");
  const decoded = await adminAuth().verifyIdToken(header.slice(7)).catch(() => { throw new HttpError(401, "sessão inválida"); });
  const snap = await householdRef().collection("members").doc(decoded.uid).get();
  const data = snap.data();
  if (!snap.exists || data?.active !== true || (data.profile !== "Douglas Alexander" && data.profile !== "Bruna Toth")) {
    throw new HttpError(403, "membro não autorizado");
  }
  return { uid: decoded.uid, profile: data.profile };
}

// Token da IA: cai_<tokenId>.<segredo>. No Firestore fica só o hash do segredo.
export async function requireAiToken(req: Request, scope: AiScope): Promise<AiToken> {
  const header = req.headers.get("authorization") ?? "";
  const raw = (header.startsWith("Bearer ") ? header.slice(7) : "").trim();
  const match = /^cai_([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{32,})$/.exec(raw);
  if (!match) throw new HttpError(401, "token inválido");
  const [, tokenId, secret] = match;
  const ref = householdRef().collection("aiTokens").doc(tokenId);
  const db = householdRef().firestore;
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data();
    if (!snap.exists || !data) throw new HttpError(401, "token inválido");
    const expected = Buffer.from(String(data.secretHash ?? ""), "hex");
    const actual = Buffer.from(sha256(secret), "hex");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new HttpError(401, "token inválido");
    if (data.revokedAt) throw new HttpError(401, "token revogado");
    if (data.expiresAt && new Date(data.expiresAt).getTime() < Date.now()) throw new HttpError(401, "token expirado");
    const scopes = expandScopes(data.scopes);
    if (!scopes.includes(scope)) throw new HttpError(403, `sem escopo ${scope}`);
    // Rate limit simples e atômico: 30/min e 300/dia por token.
    const now = Date.now();
    const minute = Math.floor(now / 60000), day = Math.floor(now / 86400000);
    const minuteCount = data.rateMinute === minute ? Number(data.rateMinuteCount ?? 0) + 1 : 1;
    const dayCount = data.rateDay === day ? Number(data.rateDayCount ?? 0) + 1 : 1;
    if (minuteCount > 30 || dayCount > 300) throw new HttpError(429, "rate limit do token");
    tx.update(ref, { rateMinute: minute, rateMinuteCount: minuteCount, rateDay: day, rateDayCount: dayCount, lastUsedAt: new Date(now).toISOString() });
    return { uid: String(data.ownerUid), profile: data.profile, tokenId, label: String(data.label ?? "IA"), scopes } as AiToken;
  });
  return result;
}

export async function audit(event: Record<string, unknown>) {
  await householdRef().collection("aiAudit").add({ ...event, at: FieldValue.serverTimestamp() });
}
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function errorResponse(error: unknown) {
  const status = error instanceof HttpError ? error.status : 500;
  const message = error instanceof HttpError ? error.message : "erro interno";
  if (status === 500) console.error(error);
  return Response.json({ error: message }, { status });
}

export async function readJsonBody(req: Request, maxBytes = 8192): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "payload grande demais");
  try {
    const body = JSON.parse(text || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad");
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "JSON inválido");
  }
}

export function requireIdempotencyKey(body: Record<string, unknown>): string {
  const key = body.idempotencyKey;
  if (typeof key !== "string" || key.trim().length === 0 || key.length > 128) {
    throw new HttpError(400, "idempotencyKey obrigatória (máx. 128)");
  }
  return key;
}

export const aiOriginLabel = (token: AiToken) =>
  token.label.toLowerCase().includes("Muse")
    ? `${token.label} · ${token.profile.split(" ")[0]}`
    : `IA de ${token.profile.split(" ")[0]} (${token.label})`;
