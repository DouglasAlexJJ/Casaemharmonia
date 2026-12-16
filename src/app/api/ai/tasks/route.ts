import { errorResponse, HttpError, requireAiToken } from "@/lib/server/ai-auth";
import { loadHouseholdData } from "@/lib/server/ai-entries";
import { taskDaySummary, taskHistory } from "@/lib/tasks-summary";

export const runtime = "nodejs";

// Tarefas do dia para a IA lembrar o dono: responsável, horário sugerido,
// o que falta, progresso por pessoa e histórico de quem fez.
// ?date=YYYY-MM-DD (padrão hoje). Os lembretes em si cada Muse faz no seu chat.
export async function GET(req: Request) {
  try {
    const token = await requireAiToken(req, "tasks:read");
    const param = new URL(req.url).searchParams.get("date");
    let date = new Date();
    if (param) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(param)) throw new HttpError(400, "date deve ser YYYY-MM-DD");
      date = new Date(`${param}T12:00:00`);
      if (Number.isNaN(date.getTime())) throw new HttpError(400, "date inválida");
    }
    const data = await loadHouseholdData();
    const day = taskDaySummary(data, date);
    const first = token.profile.split(" ")[0];
    return Response.json({
      profile: token.profile,
      ...day,
      minePending: day.tasks.filter(
        (t) => !t.done && (t.assignee === token.profile || t.assignee === "Ambos"),
      ),
      reminderHint: `Pendentes de ${first} hoje: ${
        day.tasks
          .filter((t) => !t.done && (t.assignee === token.profile || t.assignee === "Ambos"))
          .map((t) => t.title)
          .join(", ") || "nenhuma"
      }`,
      history: taskHistory(data, 20),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
