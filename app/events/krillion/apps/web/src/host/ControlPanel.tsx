import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { REVIEWABLE, type Ack, type AdminState, type LeaderboardEntry, type RoundCommand } from "./contracts";
import type { HostClient, HostView } from "./hostClient";
import type { MockHostSocket } from "./mockHostSocket";
import ReviewQueue from "./ReviewQueue";
import StatusBand from "./StatusBand";
import styles from "./host.module.css";

const TOAST_MS = 7000;

interface Props {
  client: HostClient;
  practice: MockHostSocket;
  onEnd: (reason: "expired" | "logout") => void;
}

export default function ControlPanel({ client, practice, onEnd }: Props) {
  const view = useSyncExternalStore(client.subscribe, client.getView, client.getView);
  const { game, connection } = view;
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const showResult = useCallback((ack: Ack) => {
    setToast(ack.ok ? null : { id: Date.now(), text: ack.error ?? "Something went wrong. Please try again" });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (connection === "unauthorized") onEnd("expired");
  }, [connection, onEnd]);

  return (
    <main className={styles.page}>
      {connection === "disconnected" && (
        <p className={styles.offline} role="alert">
          Disconnected. Reconnecting… The game keeps running, but your buttons are off until you are back.
        </p>
      )}

      {game ? (
        <>
          <div className={styles.top}>
            <StatusBand view={view} game={game} />
            <RoundControls view={view} game={game} client={client} onResult={showResult} />
          </div>
          <div className={styles.columns}>
            <ReviewQueue view={view} client={client} onResult={showResult} />
            <Leaderboard entries={view.leaderboard} />
          </div>
        </>
      ) : (
        <p className={styles.empty}>Connecting to the game…</p>
      )}

      <footer className={styles.footer}>
        <p>Practice game with made-up players. Reloading starts it again.</p>
        <button type="button" className={styles.link} onClick={practice.dropConnection}>
          Test a lost connection
        </button>
        <button type="button" className={styles.link} onClick={practice.expireSession}>
          Test an ended session
        </button>
        <button type="button" className={styles.link} onClick={() => onEnd("logout")}>
          Log out
        </button>
      </footer>

      {toast && (
        <div key={toast.id} className={styles.toast} role="alert">
          <p>{toast.text}</p>
          <button type="button" onClick={() => setToast(null)}>
            Dismiss
          </button>
        </div>
      )}
    </main>
  );
}

function startLabel(game: AdminState): string {
  if (game.state === "LOBBY") return "Start question 1";
  if (game.questionIndex + 1 >= game.totalQuestions) return "Finish game";
  return `Start question ${game.questionIndex + (game.state === "FINISHED" ? 1 : 2)}`;
}

function RoundControls({ view, game, client, onResult }: { view: HostView; game: AdminState; client: HostClient; onResult: (ack: Ack) => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"round:skip" | "round:forceContinue" | null>(null);
  const { state, paused } = game;
  const off = busy || view.connection !== "connected";

  async function run(command: RoundCommand) {
    setBusy(true);
    onResult(await client.run(command));
    setBusy(false);
  }

  const button = (label: string, enabled: boolean, onClick: () => void, className?: string) => (
    <button type="button" className={className} disabled={off || !enabled} onClick={onClick}>
      {label}
    </button>
  );
  const canStart = state === "LOBBY" || state === "REVEAL";
  const isOpen = state === "QUESTION_OPEN";

  // Every button keeps its place in every state, so the host can find it without looking.
  return (
    <div className={styles.controls}>
      <p className={styles.question}>{game.question?.text ?? (state === "LOBBY" ? "The first question is hidden until you start." : "Thanks for hosting.")}</p>
      <div className={styles.buttons} role="group" aria-label="Round controls">
        {button(startLabel(game), canStart, () => void run("round:start"), canStart ? styles.primary : undefined)}
        {button("Lock now", isOpen, () => void run("round:lock"), isOpen && !paused ? styles.primary : undefined)}
        {paused ? button("Resume", isOpen, () => void run("round:resume"), styles.primary) : button("Pause", isOpen, () => void run("round:pause"))}
        {button("Continue anyway", state === "REVIEW", () => setConfirming("round:forceContinue"))}
        {button("Skip question", REVIEWABLE.includes(state), () => setConfirming("round:skip"), styles.danger)}
      </div>

      {confirming === "round:skip" && (
        <Confirm title="Skip this question?" action="Skip question" onCancel={() => setConfirming(null)} onConfirm={() => void run("round:skip")}>
          Nobody gets points for it, and you cannot bring it back.
        </Confirm>
      )}
      {confirming === "round:forceContinue" && (
        <Confirm title="Continue without reviewing?" action="Continue anyway" onCancel={() => setConfirming(null)} onConfirm={() => void run("round:forceContinue")}>
          {`${view.pendingCount} unreviewed ${view.pendingCount === 1 ? "answer counts" : "answers count"} as wrong and get no points.`}
        </Confirm>
      )}
    </div>
  );
}

function Confirm({ title, action, children, onCancel, onConfirm }: { title: string; action: string; children: string; onCancel: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="confirm-title" onClose={onCancel}>
      <h2 id="confirm-title">{title}</h2>
      <p>{children}</p>
      <div className={styles.buttons}>
        <button type="button" onClick={() => dialog.current?.close()}>
          Go back
        </button>
        <button
          type="button"
          className={styles.dangerSolid}
          onClick={() => {
            onConfirm();
            dialog.current?.close();
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}

function Leaderboard({ entries }: { entries: LeaderboardEntry[] }) {
  return (
    <section className={styles.leaderboard} aria-labelledby="leaderboard-heading">
      <h2 id="leaderboard-heading">Leaderboard</h2>
      {entries.length === 0 ? (
        <p className={styles.empty}>Scores appear after the next results.</p>
      ) : (
        <ol>
          {entries.map((entry) => (
            <li key={entry.playerId}>
              <span>{entry.rank}</span>
              <span>{entry.name}</span>
              <span>{entry.score.toLocaleString("en-IN")}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
