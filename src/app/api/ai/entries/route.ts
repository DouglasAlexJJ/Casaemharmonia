import { errorResponse, HttpError, readJsonBody, requireAiToken, requireIdempotencyKey } from "@/lib/server/ai-auth";
import { applyAiEntry } from "@/lib/server/ai-entries";
import { scopeForKind, validateEntry } from "@/lib/ai-access";

export const runtime = "nodejs";

// A IA lança direto (sem aprovação), com auditoria e idempotência.
// O dono desfaz/apaga na tela do painel quando quiser.
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    const validated = validateEntry(body.entry ?? body.payload ?? body);
    if (!validated.ok) throw new HttpError(400, validated.error);
    const token = await requireAiToken(req, scopeForKind(validated.value.kind));
    const idempotencyKey = requireIdempotencyKey(body);
    const source = typeof body.source === "string" ? body.source.slice(0, 120) : undefined;
    const result = await applyAiEntry(token, validated.value, idempotencyKey, source);
    return Response.json(
      { ok: true, ...result, kind: validated.value.kind, profile: token.profile },
      { status: result.duplicate ? 200 : 201 },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
