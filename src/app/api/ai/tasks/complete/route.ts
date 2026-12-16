import { householdRef } from "@/lib/server/firebase-admin";
import {
  aiOriginLabel,
  errorResponse,
  HttpError,
  readJsonBody,
  requireAiToken,
} from "@/lib/server/ai-auth";
import { validateTaskCompletion } from "@/lib/ai-access";
import { localDateKey, taskCompletionKey, type Profile } from "@/lib/household";
import { loadHouseholdData } from "@/lib/server/ai-entries";
import { taskDaySummary } from "@/lib/tasks-summary";

export const runtime = "nodejs";

const PROFILE_OF: Record<string, Profile> = {
  douglas: "Douglas Alexander",
  bruna: "Bruna Toth",
};

// "Lavei a louça" -> o Muse marca aqui. Idempotente: marcar de novo não duplica,
// done:false desmarca. Auditoria na mesma transação.
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    const validated = validateTaskCompletion(body.task ?? body);
    if (!validated.ok) throw new HttpError(400, validated.error);
    const token = await requireAiToken(req, "tasks:write");
    const { taskId, done } = validated.value;
    const dateKey = validated.value.date ?? localDateKey(new Date());
    const date = new Date(`${dateKey}T12:00:00`);
    const doneBy: Profile = validated.value.doneBy ? PROFILE_OF[validated.value.doneBy] : token.profile;
    const month = dateKey.slice(0, 7);
    const db = householdRef().firestore;
    const ref = householdRef().collection("shared").doc(`task_${month}`);
    const now = new Date().toISOString();

    const before = await loadHouseholdData();
    const definition = before.taskDefinitions.find((t) => t.id === taskId);
    if (!definition) throw new HttpError(404, `tarefa ${taskId} não encontrada`);
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const items =
        snap.exists && snap.data()?.items && typeof snap.data()?.items === "object"
          ? { ...(snap.data()!.items as Record<string, unknown>) }
          : {};
      const key = taskCompletionKey(definition, date);
      const already = !!items[key];
      if (done && already) return { key, title: definition.title, duplicate: true };
      if (!done && !already) return { key, title: definition.title, duplicate: true };
      if (done) {
        items[key] = {
          by: doneBy,
          uid: token.uid,
          completedAt: now,
          origin: aiOriginLabel(token),
          viaAi: true,
        };
      } else {
        delete items[key];
      }
      tx.set(ref, { type: "taskCompletions", month, items });
      tx.set(householdRef().collection("aiAudit").doc(), {
        action: done ? "task.completed" : "task.uncompleted",
        entryId: taskId,
        description: definition.title,
        date: dateKey,
        doneBy,
        ownerUid: token.uid,
        profile: token.profile,
        tokenId: token.tokenId,
        tokenLabel: token.label,
        at: now,
      });
      return { key, title: definition.title, duplicate: false };
    });

    const data = await loadHouseholdData();
    const day = taskDaySummary(data, date);
    return Response.json({
      ok: true,
      taskId,
      title: result.title,
      date: dateKey,
      done,
      doneBy,
      duplicate: result.duplicate,
      progress: { done: day.done, total: day.total, pending: day.pending },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
