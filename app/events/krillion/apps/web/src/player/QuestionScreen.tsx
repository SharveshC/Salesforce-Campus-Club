"use client";

import { useEffect, useRef, useState } from "react";
import {
  GAME_LIMITS,
  type AnswerRejectReason,
  type ConnectionStatus,
} from "../lib/contracts";
import { ConnectionBanner } from "./components/ConnectionBanner";
import DepthGauge from "./components/DepthGauge";
import OceanStage from "./components/OceanStage";
import { GameHeader } from "./components/PixelLogo";
import PixelSubmarine from "./components/PixelSubmarine";
import styles from "./QuestionScreen.module.css";

interface QuestionScreenProps {
  /** Server-supplied question text. Never hardcode questions inside this component. */
  question: string;
  /** Informational countdown in seconds (driven by server offset in KrillionGame). */
  remainingSeconds: number;
  /** Optional round index (0-based) and total rounds from server. */
  questionIndex?: number;
  totalQuestions?: number;
  /** Optional max duration in seconds for animating the countdown bar fill. */
  maxSeconds?: number;
  /** Server-provided current depth in meters. */
  depth?: number;
  submitted?: boolean;
  submitting?: boolean;
  paused?: boolean;
  savedAnswer?: string | null;
  submitError?: AnswerRejectReason | null;
  connectionStatus?: ConnectionStatus;
  onSubmit: (answer: string) => void;
}

const REJECT_MESSAGES: Record<AnswerRejectReason, string> = {
  late: "That arrived after time ran out, so it wasn’t counted.",
  duplicate: "You already locked in an answer for this question.",
  invalid: "The server couldn’t read that answer. Try typing it again.",
  closed: "This question has closed.",
};

/** Lamps in the countdown bar. */
const AIR_CELLS = 20;

export default function QuestionScreen({
  question,
  remainingSeconds,
  questionIndex,
  totalQuestions,
  maxSeconds = 30,
  depth,
  submitted = false,
  submitting = false,
  paused = false,
  savedAnswer = null,
  submitError = null,
  connectionStatus = "connected",
  onSubmit,
}: QuestionScreenProps) {
  const [answer, setAnswer] = useState(savedAnswer ?? "");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const timeExpired = remainingSeconds <= 0;
  const locked = submitted || submitting || paused || timeExpired;
  const urgent = remainingSeconds > 0 && remainingSeconds <= 5 && !submitted;
  const litCells =
    maxSeconds > 0
      ? Math.min(AIR_CELLS, Math.ceil((remainingSeconds / maxSeconds) * AIR_CELLS))
      : 0;

  // Ready the keyboard when a question opens or the host resumes the round.
  useEffect(() => {
    if (!locked) inputRef.current?.focus({ preventScroll: true });
  }, [question, locked]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = answer.trim();
    if (!cleaned || locked) return;
    onSubmit(cleaned);
  }

  const buttonLabel = submitted
    ? "Answer locked in"
    : submitting
      ? "Sending…"
      : paused
        ? "Paused by the host"
        : timeExpired
          ? "Time’s up"
          : "Submit answer";

  return (
    <OceanStage depth={depth} mood="active">
      <GameHeader
        connectionStatus={connectionStatus}
        badgeText={
          typeof questionIndex === "number" && typeof totalQuestions === "number" && totalQuestions > 0
            ? `${questionIndex + 1} of ${totalQuestions}`
            : undefined
        }
      />
      {connectionStatus !== "mock" && <ConnectionBanner status={connectionStatus} />}

      <main className={styles.main}>
        <div className={styles.hud}>
          <DepthGauge depth={depth} compact />

          <div
            className={`${styles.timer} ${urgent ? styles.timerUrgent : ""} ${paused ? styles.timerPaused : ""}`}
          >
            <div className={styles.timerReadout} role="timer" aria-label="Time left">
              <span>{paused ? "Paused" : "Time"}</span>
              <strong key={urgent ? remainingSeconds : "steady"}>{remainingSeconds}s</strong>
            </div>
            <div className={styles.cells} aria-hidden="true">
              {Array.from({ length: AIR_CELLS }, (_, i) => (
                <i key={i} className={i < litCells ? styles.cellLit : ""} />
              ))}
            </div>
          </div>
        </div>

        <div className={styles.subBay}>
          <PixelSubmarine mode={urgent ? "diving" : "idle"} size="md" />
        </div>

        <section className={styles.terminal}>
          <h1 className={styles.questionText}>{question}</h1>

          <form onSubmit={handleSubmit} className={styles.form} noValidate>
            <label htmlFor="krillion-answer" className={styles.label}>
              Your answer
              <span>
                {(submitted && savedAnswer ? savedAnswer : answer).length}/{GAME_LIMITS.MAX_ANSWER_LEN}
              </span>
            </label>

            <div className={styles.entry}>
              <input
                ref={inputRef}
                id="krillion-answer"
                type="text"
                className={styles.answerInput}
                value={submitted && savedAnswer ? savedAnswer : answer}
                onChange={(e) => setAnswer(e.target.value)}
                maxLength={GAME_LIMITS.MAX_ANSWER_LEN}
                disabled={locked}
                autoComplete="off"
                autoCorrect="off"
                enterKeyHint="send"
                aria-describedby="krillion-answer-note"
              />
              <button
                type="submit"
                className={styles.submitButton}
                disabled={locked || !answer.trim()}
              >
                {buttonLabel}
              </button>
            </div>

            <p
              id="krillion-answer-note"
              className={`${styles.note} ${submitError ? styles.noteError : ""}`}
              role={submitError ? "alert" : "status"}
            >
              {submitError
                ? REJECT_MESSAGES[submitError]
                : submitted
                  ? "Holding here until everyone has answered."
                  : timeExpired && !paused
                    ? "Waiting for the server to close the question."
                    : "Think of something nobody else will say."}
            </p>
          </form>
        </section>
      </main>
    </OceanStage>
  );
}
