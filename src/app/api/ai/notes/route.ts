import { householdRef } from "@/lib/server/firebase-admin";
import {
  aiOriginLabel,
  errorResponse,
  HttpError,
  readJsonBody,
  requireAiToken,
  requireIdempotencyKey,
  sha256,
} from "@/lib/server/ai-auth";
import { validateNote } from "@/lib/ai-access";

export const runtime = "nodejs";

// Recados entre os Muses (e para o casal): feed compartilhado da casa.
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    const validated = validateNote(body.note ?? body);
    if (!validated.ok) throw new HttpError(400, validated.error);
    const token = await requireAiToken(req, "notes:shared");
    const idempotencyKey = requireIdempotencyKey(body);
    const noteId = `ai_${sha256(`${token.tokenId}:note:${idempotencyKey}`).slice(0, 32)}`;
    const db = householdRef().firestore;
    const ref = householdRef().collection("shared").doc(`houseNote_${noteId}`);
    const now = new Date().toISOString();
    const duplicate = await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists) return true;
      tx.set(ref, {
        id: noteId,
        type: "houseNote",
        text: validated.value.text,
        kind: validated.value.kind,
        createdBy: token.profile,
        createdByUid: token.uid,
        origin: aiOriginLabel(token),
        viaAi: true,
        aiTokenId: token.tokenId,
        createdAt: now,
      });
      tx.set(householdRef().collection("aiAudit").doc(`note_${noteId}`), {
        action: "note.created",
        entryId: noteId,
        text: validated.value.text,
        ownerUid: token.uid,
        profile: token.profile,
        tokenId: token.tokenId,
        tokenLabel: token.label,
        at: now,
      });
      return false;
    });
    return Response.json({ ok: true, noteId, duplicate }, { status: duplicate ? 200 : 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function GET(req: Request) {
  try {
    await requireAiToken(req, "read:summary");
    const limitParam = Number(new URL(req.url).searchParams.get("limit") ?? 30);
    const limit = Math.min(100, Math.max(1, Number.isFinite(limitParam) ? limitParam : 30));
    const snap = await householdRef().collection("shared").where("type", "==", "houseNote").get();
    const notes = snap.docs
      .map((d) => {
        const { type: _type, ...rest } = d.data();
        return rest;
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, limit);
    return Response.json({ notes });
  } catch (e) {
    return errorResponse(e);
  }
}
