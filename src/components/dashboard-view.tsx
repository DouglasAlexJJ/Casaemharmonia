"use client";

import { useMemo, useState } from "react";
import Icon from "@/components/icon";
import {
  HouseholdData,
  HouseNote,
  PrivateEntry,
  Profile,
  getTaskAssignee,
  getTasksForDate,
  localDateKey,
  taskScheduleLabel,
  monthKey,
  taskCompletionKey,
} from "@/lib/household";
import { summarizeMonth, summarizePrivate } from "@/lib/summary";
import { taskHistory } from "@/lib/tasks-summary";

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const firstName = (p: Profile | "Casa") => (p === "Casa" ? "Casa" : p.split(" ")[0]);
const CATEGORY_COLORS = ["#3c5078", "#d99b54", "#7a9e7e", "#b8624e", "#8a7ca8", "#5b8a99", "#c2a15c", "#96705a"];

function formatDay(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

type Props = {
  data: HouseholdData;
  privateEntries: PrivateEntry[];
  profile: Profile;
  uid: string;
  month: Date;
  onMonthChange: (month: Date) => void;
  onDeleteTransaction: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onAddNote: (text: string) => void;
  onToggleTask: (key: string) => void;
  onGoFinance: () => void;
  onGoTasks: () => void;
};

export default function DashboardView({
  data, privateEntries, profile, uid, month, onMonthChange,
  onDeleteTransaction, onDeleteNote, onAddNote, onToggleTask, onGoFinance, onGoTasks,
}: Props) {
  const [noteText, setNoteText] = useState("");
  const monthId = monthKey(month);
  const summary = useMemo(() => summarizeMonth(data, monthId), [data, monthId]);
  const mine = useMemo(() => summarizePrivate(privateEntries, monthId), [privateEntries, monthId]);
  const monthLabel = month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const flowTotal = Math.max(1, summary.income + summary.expense);
  const incomePct = Math.round((summary.income / flowTotal) * 100);
  const today = new Date();
  const tasksToday = getTasksForDate(today, data.taskDefinitions);
  const doneToday = tasksToday.filter((t) => data.completions[taskCompletionKey(t, today)]).length;
  const unpaidBills = data.bills
    .filter((bill) => !data.billPayments.some((p) => p.billId === bill.id && p.month === monthId))
    .sort((a, b) => (a.dueDay ?? 99) - (b.dueDay ?? 99));
  const maxCategory = Math.max(1, ...summary.byCategory.map((c) => c.total));

  const shiftMonth = (delta: number) =>
    onMonthChange(new Date(month.getFullYear(), month.getMonth() + delta, 1, 12));

  return (
    <div className="view-content dashboard">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PAINEL DA CASA · DOUGLAS &amp; BRUNA</p>
          <h1>Como está a <em>casa</em> neste mês</h1>
          <p className="page-subtitle">
            Vocês contam os ganhos e gastos pros Muses, eles lançam aqui e se falam pelo feed.
          </p>
        </div>
        <div className="month-navigator" aria-label="Mês do painel">
          <button className="icon-button" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">‹</button>
          <strong>{monthLabel}</strong>
          <button className="icon-button" onClick={() => shiftMonth(1)} aria-label="Próximo mês">›</button>
        </div>
      </div>

      <section className="dash-hero panel">
        <div className="dash-hero-main">
          <span className="dash-hero-label">Saldo do mês</span>
          <strong className={summary.balance < 0 ? "dash-hero-value negative-value" : "dash-hero-value"}>
            {money(summary.balance)}
          </strong>
          <span className="dash-hero-note">
            Entradas {money(summary.income)} · Saídas {money(summary.expense)}
            {summary.reserve > 0 ? ` · Reserva ${money(summary.reserve)}` : ""}
          </span>
          <div className="dash-flow" role="img" aria-label={`Entradas ${incomePct}% do fluxo do mês`}>
            <span className="dash-flow-income" style={{ width: `${incomePct}%` }} />
            <span className="dash-flow-expense" style={{ width: `${100 - incomePct}%` }} />
          </div>
          <div className="dash-flow-legend">
            <span><i className="dash-dot dash-dot-income" /> Entradas</span>
            <span><i className="dash-dot dash-dot-expense" /> Saídas</span>
          </div>
        </div>
        <div className="dash-hero-side">
          <div className="dash-mini">
            <span>Salários e depósitos</span>
            <strong>{money(summary.deposits)}</strong>
          </div>
          <div className="dash-mini">
            <span>Outras entradas</span>
            <strong>{money(summary.otherIncome)}</strong>
          </div>
          <div className="dash-mini">
            <span>Contas e dívidas pagas</span>
            <strong>{money(summary.billsPaid + summary.debtsPaid)}</strong>
          </div>
          <div className="dash-mini">
            <span>Meu privado ({firstName(profile)})</span>
            <strong>{money(mine.balance)}</strong>
          </div>
        </div>
      </section>

      <section className="dash-people">
        {(["Douglas Alexander", "Bruna Toth", "Casa"] as const).map((person) => {
          const row = summary.byPerson[person];
          return (
            <article key={person} className="panel dash-person">
              <span className={`avatar ${person === "Bruna Toth" ? "avatar-bruna" : ""}`}>
                {person === "Casa" ? "⌂" : firstName(person)[0]}
              </span>
              <div>
                <strong>{firstName(person)}</strong>
                <small>entrou {money(row.income)} · saiu {money(row.expense)}</small>
              </div>
              <strong className={row.balance < 0 ? "negative-value" : ""}>{money(row.balance)}</strong>
            </article>
          );
        })}
      </section>

      <div className="dash-grid">
        <section className="panel dash-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">PARA ONDE FOI</p>
              <h2>Por categoria</h2>
            </div>
            <span className="panel-period">{monthLabel}</span>
          </div>
          {summary.byCategory.length === 0 && (
            <p className="dash-empty">Nada lançado neste mês ainda. Conta pro seu Muse o primeiro ganho ou gasto.</p>
          )}
          <div className="dash-categories">
            {summary.byCategory.slice(0, 8).map((row, index) => (
              <div key={row.category} className="dash-category">
                <div className="dash-category-top">
                  <span>
                    <i className="category-dot" style={{ background: CATEGORY_COLORS[index % CATEGORY_COLORS.length] }} />
                    {row.category}
                  </span>
                  <strong>
                    {row.expense > 0 ? `−${money(row.expense)}` : ""}
                    {row.expense > 0 && row.income > 0 ? " · " : ""}
                    {row.income > 0 ? `+${money(row.income)}` : ""}
                  </strong>
                </div>
                <div className="budget-progress">
                  <span
                    style={{
                      width: `${Math.max(3, Math.round((row.total / maxCategory) * 100))}%`,
                      background: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="dash-subsection">
            <h3>Contas ainda abertas</h3>
            {unpaidBills.length === 0 && <p className="dash-empty">Nenhuma conta pendente neste mês.</p>}
            {unpaidBills.slice(0, 5).map((bill) => (
              <div key={bill.id} className="dash-line">
                <span>{bill.name}{bill.dueDay ? ` · vence dia ${bill.dueDay}` : ""}</span>
                <strong>{money(bill.plannedAmount)}</strong>
              </div>
            ))}
          </div>

          <div className="dash-subsection">
            <h3>
              Tarefas de hoje · {doneToday}/{tasksToday.length}{" "}
              <button className="text-action" onClick={onGoTasks}>ver todas</button>
            </h3>
            <div className="budget-progress dash-task-progress" role="img"
              aria-label={`${doneToday} de ${tasksToday.length} tarefas feitas hoje`}>
              <span style={{ width: `${tasksToday.length ? Math.round((doneToday / tasksToday.length) * 100) : 0}%`, background: "#7a9e7e" }} />
            </div>
            {(["Douglas Alexander", "Bruna Toth", "Ambos"] as const).map((person) => {
              const mine = tasksToday.filter((t) => getTaskAssignee(t, today) === person);
              if (!mine.length) return null;
              return (
                <div key={person} className="dash-task-group">
                  <small className="dash-task-owner">{person === "Ambos" ? "Ambos" : firstName(person)}</small>
                  {mine.map((task) => {
                    const key = taskCompletionKey(task, today);
                    const completion = data.completions[key];
                    const done = !!completion;
                    return (
                      <label key={task.id} className="dash-task-row">
                        <input type="checkbox" checked={done} onChange={() => onToggleTask(key)} />
                        <span className={done ? "dash-done" : ""}>{task.title}</span>
                        <small>
                          {taskScheduleLabel(task) ?? ""}
                          {done && completion ? ` · feito por ${firstName(completion.by)}${completion.origin ? ` (${completion.origin})` : ""}` : ""}
                        </small>
                      </label>
                    );
                  })}
                </div>
              );
            })}
            {tasksToday.length === 0 && <p className="dash-empty">Sem tarefas previstas para hoje ({localDateKey(today)}).</p>}
            {taskHistory(data, 5).length > 0 && (
              <>
                <small className="dash-task-owner">Últimas feitas</small>
                {taskHistory(data, 5).map((row, i) => (
                  <div key={`${row.taskId}:${row.date}:${i}`} className="dash-line">
                    <span>✓ {row.title}</span>
                    <small>{firstName(row.doneBy)} · {formatDay(row.date)}</small>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>

        <section className="panel dash-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">ÚLTIMOS LANÇAMENTOS</p>
              <h2>Quem lançou o quê</h2>
            </div>
            <button className="text-action" onClick={onGoFinance}>extrato completo</button>
          </div>
          {summary.recent.length === 0 && (
            <p className="dash-empty">Nenhum lançamento neste mês. Ex.: “Muse, gastei 180 no mercado hoje”.</p>
          )}
          <div className="dash-recent">
            {summary.recent.map((row) => (
              <article key={`${row.kind}:${row.id}`} className="dash-recent-row">
                <span className={`recent-icon ${row.direction === "income" ? "recent-income" : "recent-expense"}`}>
                  <Icon name={row.direction === "income" ? "arrowDown" : "arrowUp"} size={15} />
                </span>
                <div className="dash-recent-main">
                  <strong>{row.description}</strong>
                  <small>
                    {row.category} · {formatDay(row.date)} · {firstName(row.person)} · via {row.origin}
                  </small>
                </div>
                <strong className={row.direction === "income" ? "amount-income" : "amount-expense"}>
                  {row.direction === "income" ? "+" : "−"}{money(row.amount)}
                </strong>
                {row.deletableId && row.ownerUid === uid && (
                  <button
                    className="text-action danger-action"
                    onClick={() => {
                      if (window.confirm(`Apagar “${row.description}” de ${money(row.amount)}?`)) {
                        onDeleteTransaction(row.deletableId!);
                      }
                    }}
                  >
                    apagar
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>

      <section className="panel dash-panel dash-feed">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">FEED DA CASA</p>
            <h2>Recados entre vocês e os Muses</h2>
          </div>
        </div>
        <form
          className="dash-note-form"
          onSubmit={(event) => {
            event.preventDefault();
            const text = noteText.trim();
            if (!text) return;
            onAddNote(text);
            setNoteText("");
          }}
        >
          <input
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            maxLength={500}
            placeholder="Deixar um recado pra casa…"
            aria-label="Novo recado"
          />
          <button className="button button-primary" type="submit">Postar</button>
        </form>
        {data.notes.length === 0 && (
          <p className="dash-empty">
            Nenhum recado ainda. Os Muses postam aqui coisas como “falta lançar o VR” ou “mercado já lançado”.
          </p>
        )}
        <div className="dash-notes">
          {data.notes.slice(0, 20).map((note: HouseNote) => (
            <article key={note.id} className="dash-note">
              <span className={`avatar tiny ${note.createdBy === "Bruna Toth" ? "avatar-bruna" : ""}`}>
                {firstName(note.createdBy)[0]}
              </span>
              <div className="dash-note-main">
                <p>{note.kind === "reminder" ? "⏰ " : ""}{note.text}</p>
                <small>
                  {note.origin ?? firstName(note.createdBy)} ·{" "}
                  {new Date(note.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                </small>
              </div>
              {note.createdByUid === uid && (
                <button
                  className="text-action danger-action"
                  onClick={() => {
                    if (window.confirm("Apagar este recado?")) onDeleteNote(note.id);
                  }}
                >
                  apagar
                </button>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
