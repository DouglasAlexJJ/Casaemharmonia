"use client";
import { useCallback, useEffect, useState } from "react";
import { getFirebaseServices } from "@/lib/firebase";

type TokenInfo = {
  tokenId: string;
  label: string;
  scopes: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
};
type Activity = {
  id: string;
  action: string;
  description?: string;
  text?: string;
  amount?: number;
  date?: string;
  at?: string;
  tokenLabel?: string;
};

async function api(path: string, init: RequestInit = {}) {
  const user = getFirebaseServices()?.auth.currentUser;
  if (!user) throw new Error("Faça login de novo.");
  const idToken = await user.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${idToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Falhou.");
  return data;
}

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ACTION_LABEL: Record<string, string> = {
  "entry.created": "lançou",
  "note.created": "postou recado",
  "task.completed": "marcou tarefa feita",
  "task.uncompleted": "desmarcou tarefa",
  "token.created": "token criado",
  "token.revoked": "token revogado",
};

export default function AiAccessView() {
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [newToken, setNewToken] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [t, a] = await Promise.all([api("/api/ai/tokens"), api("/api/ai/activity")]);
      setTokens(t.tokens);
      setActivity(a.activity);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falhou.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createToken() {
    try {
      const data = await api("/api/ai/tokens", {
        method: "POST",
        body: JSON.stringify({ label: "Meu Muse" }),
      });
      setNewToken(data.token);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falhou.");
    }
  }

  async function revoke(tokenId: string) {
    if (!window.confirm("Revogar este token? A IA perde o acesso na hora.")) return;
    try {
      await api("/api/ai/tokens", { method: "DELETE", body: JSON.stringify({ tokenId }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falhou.");
    }
  }

  return (
    <div className="view-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MEU MUSE</p>
          <h1>Acesso da <em>minha IA</em></h1>
          <p className="page-subtitle">
            Você conta ganhos, gastos e tarefas pro seu Muse; ele lança direto aqui, posta recados
            no feed da casa e lê o resumo pra te responder. Sem fila de aprovação: tudo fica com
            origem e auditoria, e você apaga no painel se algo entrar errado.
          </p>
        </div>
      </div>

      {error && <p role="alert" className="access-error">{error}</p>}

      <section className="panel dash-panel">
        <h2>Token da minha IA</h2>
        <p className="dash-empty">
          Cada um gera o seu, logado com o próprio Google, e entrega só pro seu Muse pelo canal
          seguro. Nunca é seu login/senha. Sem validade, dá pra revogar na hora. O privado
          continua só seu: o token da Bruna não alcança seu privado, e vice-versa.
        </p>
        <button className="button button-primary" onClick={() => void createToken()}>
          Gerar token
        </button>
        {newToken && (
          <p>
            <strong>Copie agora, ele não aparece de novo:</strong>
            <br />
            <code style={{ wordBreak: "break-all" }}>{newToken}</code>
          </p>
        )}
        <div className="dash-notes">
          {tokens.map((t) => (
            <article key={t.tokenId} className="dash-note">
              <div className="dash-note-main">
                <p>
                  {t.label} · {t.expiresAt ? `expira ${t.expiresAt.slice(0, 10)}` : "sem validade"}
                  {t.revokedAt ? " · REVOGADO" : ""}
                  {t.lastUsedAt ? ` · último uso ${t.lastUsedAt.slice(0, 10)}` : " · nunca usado"}
                </p>
                <small>{t.scopes.join(", ")}</small>
              </div>
              {!t.revokedAt && (
                <button className="button button-soft" onClick={() => void revoke(t.tokenId)}>
                  Revogar
                </button>
              )}
            </article>
          ))}
          {tokens.length === 0 && <p className="dash-empty">Nenhum token ainda.</p>}
        </div>
      </section>

      <section className="panel dash-panel" style={{ marginTop: 14 }}>
        <h2>O que minha IA fez</h2>
        {activity.length === 0 && <p className="dash-empty">Nada ainda. Quando seu Muse lançar algo, aparece aqui.</p>}
        <div className="dash-notes">
          {activity.map((row) => (
            <article key={row.id} className="dash-note">
              <div className="dash-note-main">
                <p>
                  {ACTION_LABEL[row.action] ?? row.action}
                  {row.description ? `: ${row.description}` : row.text ? `: ${row.text}` : ""}
                  {typeof row.amount === "number" ? ` · ${money(row.amount)}` : ""}
                </p>
                <small>
                  {row.date ?? ""} {row.at ? `· ${String(row.at).slice(0, 16).replace("T", " ")}` : ""}
                  {row.tokenLabel ? ` · ${row.tokenLabel}` : ""}
                </small>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
