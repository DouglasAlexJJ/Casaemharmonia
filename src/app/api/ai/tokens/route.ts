import { randomUUID } from "node:crypto";
import { householdRef } from "@/lib/server/firebase-admin";
import { audit, errorResponse, newTokenSecret, requireMember, sha256 } from "@/lib/server/ai-auth";
import { validateScopes } from "@/lib/ai-access";
export const runtime = "nodejs";

// Dono logado (ID token Google) gera token para a SUA IA. Segredo aparece uma vez.
export async function POST(req: Request) {
  try {
    const member = await requireMember(req);
    const body = await req.json().catch(() => ({}));
    const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "Muse";
    const days = Math.min(180, Math.max(1, Number(body.expiresInDays) || 90));
    const tokenId = randomUUID().replace(/-/g, "").slice(0, 24);
    const secret = newTokenSecret();
    const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
    await householdRef().collection("aiTokens").doc(tokenId).set({
      ownerUid: member.uid, profile: member.profile, label,
      scopes: validateScopes(body.scopes), secretHash: sha256(secret),
      createdAt: new Date().toISOString(), expiresAt, revokedAt: null, lastUsedAt: null,
    });
    await audit({ action: "token.created", ownerUid: member.uid, profile: member.profile, tokenId, label });
    return Response.json({ token: `cai_${tokenId}.${secret}`, tokenId, label, expiresAt, warning: "Guarde agora: o segredo não será mostrado de novo. Entregue só para a sua IA, nunca no chat público." }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const snap = await householdRef().collection("aiTokens").where("ownerUid", "==", member.uid).get();
    return Response.json({ tokens: snap.docs.map((d) => { const { secretHash: _s, ...rest } = d.data(); return { tokenId: d.id, ...rest }; }) });
  } catch (e) { return errorResponse(e); }
}
export async function DELETE(req: Request) {
  try {
    const member = await requireMember(req);
    const { tokenId } = await req.json().catch(() => ({}));
    const ref = householdRef().collection("aiTokens").doc(String(tokenId ?? ""));
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.ownerUid !== member.uid) return Response.json({ error: "token não encontrado" }, { status: 404 });
    await ref.update({ revokedAt: new Date().toISOString() });
    await audit({ action: "token.revoked", ownerUid: member.uid, profile: member.profile, tokenId });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
