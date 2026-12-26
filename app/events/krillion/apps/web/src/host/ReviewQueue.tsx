import { useId, useRef, useState } from "react";
import { MAX_ANSWER_LEN, REVIEWABLE, type Ack, type AnswerOption, type PendingGroup, type ReviewTarget } from "./contracts";
import type { HostClient, HostView } from "./hostClient";
import styles from "./host.module.css";

const NEW = "new";
const plural = (n: number) => `${n} ${n === 1 ? "player" : "players"}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export default function ReviewQueue({ view, client, onResult }: { view: HostView; client: HostClient; onResult: (ack: Ack) => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { groups, answers, pendingCount, queueError, game, connection } = view;
  const reviewable = game !== null && REVIEWABLE.includes(game.state);

  async function decide(action: Promise<Ack>) {
    const ack = await action;
    onResult(ack);
    // The card is gone, so keyboard focus returns to the top of the queue.
    if (ack.ok) heading.current?.focus();
    return ack;
  }

  return (
    <section className={styles.queue} aria-labelledby="queue-heading">
      <h2 id="queue-heading" ref={heading} tabIndex={-1}>
        Answers to review{pendingCount > 0 && <span className={styles.badge}>{pendingCount}</span>}
      </h2>

      {queueError && (
        <p className={styles.notice} role="alert">
          {queueError}{" "}
          <button type="button" className={styles.link} onClick={() => void client.reloadQueue()}>
            Try again
          </button>
        </p>
      )}

      {groups.length > 0 ? (
        <ul className={styles.cards}>
          {groups.map((group) => (
            <GroupCard
              key={`${game?.question?.id}:${group.normalized}`}
              group={group}
              answers={answers}
              disabled={connection !== "connected"}
              onApprove={(target) => decide(client.approve(group.normalized, target))}
              onReject={() => decide(client.reject(group.normalized))}
            />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>
          {pendingCount > 0
            ? "Loading answers…"
            : reviewable
              ? "Nothing to review. Answers the game does not recognise appear here."
              : "Answers the game does not recognise appear here while a question is running."}
        </p>
      )}
    </section>
  );
}

interface CardProps {
  group: PendingGroup;
  answers: AnswerOption[];
  disabled: boolean;
  onApprove: (target: ReviewTarget) => Promise<Ack>;
  onReject: () => Promise<Ack>;
}

function GroupCard({ group, answers, disabled, onApprove, onReject }: CardProps) {
  const id = useId();
  const { rawExamples, playerCount, suggestedCanonical, confidence } = group;
  const match = suggestedCanonical ? answers.find((a) => same(a.canonical, suggestedCanonical)) : undefined;

  // Until the host picks something, the AI suggestion is preselected. Nothing is approved without a click.
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState(suggestedCanonical ?? "");
  const [busy, setBusy] = useState(false);
  const choice = picked ?? match?.id ?? (suggestedCanonical ? NEW : "");
  const existing = answers.find((a) => a.id === choice);
  const label = choice === NEW ? name.trim() : existing?.canonical;

  async function run(action: () => Promise<Ack>) {
    setBusy(true);
    const ack = await action();
    if (!ack.ok) setBusy(false);
  }

  return (
    <li className={styles.card}>
      <div className={styles.typed}>
        <h3>{rawExamples[0]}</h3>
        <p>
          {plural(playerCount)}
          {rawExamples.length > 1 && <>, also typed {rawExamples.slice(1).map((raw) => `“${raw}”`).join(", ")}</>}
        </p>
        <p className={styles.suggestion}>
          {suggestedCanonical ? (
            <>
              AI suggests <strong>{suggestedCanonical}</strong> ({Math.round(confidence * 100)}% confidence)
            </>
          ) : (
            "No AI suggestion"
          )}
        </p>
      </div>

      <form
        className={styles.decision}
        onSubmit={(event) => {
          event.preventDefault();
          if (label) void run(() => onApprove(choice === NEW ? { newCanonical: label } : { answerId: choice }));
        }}
      >
        <div className={styles.field}>
          <label htmlFor={`${id}-target`}>Accept as</label>
          <select id={`${id}-target`} value={choice} disabled={busy} onChange={(e) => setPicked(e.target.value)}>
            <option value="" disabled>
              Choose an answer
            </option>
            <option value={NEW}>New answer…</option>
            <optgroup label="Existing answers">
              {answers.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.canonical}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        {choice === NEW && (
          <div className={styles.field}>
            <label htmlFor={`${id}-name`}>New answer name</label>
            <input id={`${id}-name`} value={name} maxLength={MAX_ANSWER_LEN} disabled={busy} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className={styles.cardButtons}>
          <button
            type="submit"
            className={styles.accept}
            disabled={disabled || busy || !label}
            aria-label={label && `${choice === NEW ? "Create" : "Accept as"} ${label}`}
          >
            {choice === NEW ? "Create" : "Accept"}
          </button>
          <button type="button" className={styles.reject} disabled={disabled || busy} aria-label={`Reject ${rawExamples[0]}`} onClick={() => void run(onReject)}>
            Reject
          </button>
        </div>
      </form>
    </li>
  );
}
