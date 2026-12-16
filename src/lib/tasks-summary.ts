import type { HouseholdData, Profile } from "./household.ts";
import {
  getTaskAssignee,
  getTasksForDate,
  localDateKey,
  taskCompletionKey,
  taskScheduleLabel,
} from "./household.ts";

export type TaskOfDay = {
  id: string;
  title: string;
  detail: string | null;
  frequency: string;
  owner: string;
  assignee: Profile | "Ambos";
  schedule: string | null;
  done: boolean;
  doneBy: Profile | null;
  doneAt: string | null;
};

export function tasksForDate(data: HouseholdData, date: Date): TaskOfDay[] {
  return getTasksForDate(date, data.taskDefinitions).map((task) => {
    const completion = data.completions[taskCompletionKey(task, date)];
    return {
      id: task.id,
      title: task.title,
      detail: task.detail ?? null,
      frequency: task.frequency,
      owner: task.owner,
      assignee: getTaskAssignee(task, date),
      schedule: taskScheduleLabel(task),
      done: !!completion,
      doneBy: completion?.by ?? null,
      doneAt: completion?.completedAt || null,
    };
  });
}

export function taskDaySummary(data: HouseholdData, date = new Date()) {
  const tasks = tasksForDate(data, date);
  const byAssignee: Record<string, { total: number; done: number; pending: string[] }> = {};
  for (const task of tasks) {
    const key = task.assignee === "Ambos" ? "Ambos" : task.assignee.split(" ")[0];
    byAssignee[key] ??= { total: 0, done: 0, pending: [] };
    byAssignee[key].total += 1;
    if (task.done) byAssignee[key].done += 1;
    else byAssignee[key].pending.push(task.title);
  }
  return {
    date: localDateKey(date),
    total: tasks.length,
    done: tasks.filter((t) => t.done).length,
    pending: tasks.filter((t) => !t.done).length,
    byAssignee,
    tasks,
  };
}

/** Histórico recente de quem fez o quê (últimos dias, mais novo primeiro). */
export function taskHistory(data: HouseholdData, limit = 20) {
  const titles = new Map(data.taskDefinitions.map((t) => [t.id, t.title]));
  return Object.entries(data.completions)
    .map(([key, record]) => {
      const [taskId, when] = key.split(":");
      return {
        taskId,
        title: titles.get(taskId) ?? taskId,
        date: when ?? "",
        doneBy: record.by,
        doneAt: record.completedAt || null,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.doneAt).localeCompare(String(a.doneAt)))
    .slice(0, limit);
}
