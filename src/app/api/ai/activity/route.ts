import { householdRef } from "@/lib/server/firebase-admin";
import { errorResponse, requireMember } from "@/lib/server/ai-auth";

export const runtime = "nodejs";

// Dono logado vê o que a própria IA fez (auditoria), sem dados do outro perfil.
export async function GET(req: Request) {
  try {
    const member = await requireMember(req);
    const snap = await householdRef().collection("aiAudit").where("ownerUid", "==", member.uid).limit(200).get();
    const activity = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
        String(b.at ?? "").localeCompare(String(a.at ?? "")),
      )
      .slice(0, 50);
    return Response.json({ activity });
  } catch (e) {
    return errorResponse(e);
  }
}
