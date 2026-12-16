import { errorResponse, requireAiToken } from "@/lib/server/ai-auth";
import { loadHouseholdData, loadPrivateEntries } from "@/lib/server/ai-entries";
import { validateMonth } from "@/lib/ai-access";
import { summarizeMonth, summarizePrivate } from "@/lib/summary";
import { monthKey } from "@/lib/household";
import { taskDaySummary, taskHistory } from "@/lib/tasks-summary";

export const runtime = "nodejs";

// Resumo para a IA responder ao dono: compartilhado da casa + privado só dele.
export async function GET(req: Request) {
  try {
    const token = await requireAiToken(req, "read:summary");
    const url = new URL(req.url);
    const month = validateMonth(url.searchParams.get("month"), monthKey(new Date()));
    const [data, privateEntries] = await Promise.all([
      loadHouseholdData(),
      loadPrivateEntries(token.uid),
    ]);
    const tasksToday = taskDaySummary(data, new Date());
    const unpaidBills = data.bills
      .filter((bill) => !data.billPayments.some((p) => p.billId === bill.id && p.month === month))
      .map((bill) => ({ id: bill.id, name: bill.name, category: bill.category, plannedAmount: bill.plannedAmount, dueDay: bill.dueDay ?? null }));
    return Response.json({
      profile: token.profile,
      month,
      shared: summarizeMonth(data, month),
      notes: data.notes.slice(0, 20),
      tasksToday,
      taskHistory: taskHistory(data, 20),
      unpaidBills,
      categories: data.categories,
      bills: data.bills.map((b) => ({ id: b.id, name: b.name, category: b.category, plannedAmount: b.plannedAmount, dueDay: b.dueDay ?? null })),
      private: summarizePrivate(privateEntries, month),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
