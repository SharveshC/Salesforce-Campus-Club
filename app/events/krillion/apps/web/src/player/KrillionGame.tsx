"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  EV,
  type AnswerAckPayload,
  type ErrorFatalPayload,
  type LeaderboardPayload,
  type PlayerSession,
  type QuestionOpenPayload,
  type RarityTier,
  type RevealPayload,
  type StateSnapshotPayload,
} from "../lib/contracts";
import {
  clearPlayerSession,
  getServerUrl,
  isMockModeEnabled,
  joinGame,
  loadPlayerSession,
  savePlayerSession,
} from "../lib/api";
import {
  computeRemainingSeconds,
  gameReducer,
  INITIAL_GAME_STATE,
} from "../lib/gameStore";
import {
  createMockSocket,
  type MockSocketController,
} from "../lib/mockSocket";
import { createSocket, type KrillionSocket } from "../lib/socket";
import { KickedScreen } from "./components/ConnectionBanner";
import FinishedScreen from "./FinishedScreen";
import JoinScreen from "./JoinScreen";
import LobbyScreen from "./LobbyScreen";
import QuestionScreen from "./QuestionScreen";
import RevealScreen from "./RevealScreen";
import VerifyingScreen from "./VerifyingScreen";
import OceanWorld from "./world/OceanWorld";
import { pixelFont } from "./font";
import styles from "./KrillionGame.module.css";

const DEMO_TIERS: RarityTier[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "invalid",
  "none",
];

export default function KrillionGame() {
  const [session, setSession] = useState<PlayerSession | null>(null);
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [state, dispatch] = useReducer(gameReducer, INITIAL_GAME_STATE);
  const [countdown, setCountdown] = useState<{ questionId: string; seconds: number } | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);

  const socketRef = useRef<KrillionSocket | null>(null);
  const mockRef = useRef<MockSocketController | null>(null);

  // Restore the saved session after mount, so the server-rendered HTML still matches.
  useEffect(() => {
    const restore = window.setTimeout(() => {
      const existing = loadPlayerSession();
      if (!existing) return;
      // A demo session only survives a refresh in mock mode; a live one needs a server URL.
      if (existing.isMock ? isMockModeEnabled() : getServerUrl()) {
        setSession(existing);
      } else {
        clearPlayerSession();
      }
    }, 0);
    return () => window.clearTimeout(restore);
  }, []);

  // Connect transport when session becomes active
  useEffect(() => {
    if (!session) return;

    let controller: MockSocketController | null = null;
    let socket: KrillionSocket;

    if (session.isMock) {
      controller = createMockSocket(session.name);
      mockRef.current = controller;
      socket = controller.socket;
      dispatch({ type: "CONNECTION", status: "mock" });
    } else {
      mockRef.current = null;
      socket = createSocket(session.token, "/");
      dispatch({
        type: "CONNECTION",
        status: getServerUrl() ? "connecting" : "unconfigured",
      });
    }

    socketRef.current = socket;

    const handleSnapshot = (payload: StateSnapshotPayload) => {
      dispatch({ type: "SNAPSHOT", payload });
    };
    const handleQuestionOpen = (payload: QuestionOpenPayload) => {
      dispatch({ type: "QUESTION_OPEN", payload });
    };
    const handleAnswerAck = (payload: AnswerAckPayload) => {
      dispatch({ type: "ANSWER_ACK", payload });
    };
    const handleLocked = () => {
      dispatch({ type: "ROUND_LOCKED" });
    };
    const handleVerifying = () => {
      dispatch({ type: "ROUND_VERIFYING" });
    };
    const handleReveal = (payload: RevealPayload) => {
      dispatch({ type: "ROUND_REVEAL", payload });
    };
    const handleLeaderboard = (payload: LeaderboardPayload) => {
      dispatch({ type: "LEADERBOARD_UPDATE", payload });
    };
    const handleFinished = (payload: LeaderboardPayload) => {
      dispatch({ type: "GAME_FINISHED", payload });
    };
    const handleFatal = (payload: ErrorFatalPayload) => {
      dispatch({ type: "FATAL_ERROR", payload });
      socket.disconnect();
    };

    socket.on(EV.STATE_SNAPSHOT, handleSnapshot);
    socket.on(EV.QUESTION_OPEN, handleQuestionOpen);
    socket.on(EV.ANSWER_ACK, handleAnswerAck);
    socket.on(EV.ROUND_LOCKED, handleLocked);
    socket.on(EV.ROUND_VERIFYING, handleVerifying);
    socket.on(EV.ROUND_REVEAL, handleReveal);
    socket.on(EV.LEADERBOARD_UPDATE, handleLeaderboard);
    socket.on(EV.GAME_FINISHED, handleFinished);
    socket.on(EV.ERROR_FATAL, handleFatal);

    socket.onConnect(() => {
      dispatch({ type: "CONNECTION", status: session.isMock ? "mock" : "connected" });
    });
    socket.onDisconnect(() => {
      if (!session.isMock) {
        dispatch({ type: "CONNECTION", status: getServerUrl() ? "disconnected" : "unconfigured" });
      }
    });
    socket.onReconnectAttempt(() => {
      dispatch({ type: "CONNECTION", status: "reconnecting" });
    });

    socket.connect();

    return () => {
      socket.off(EV.STATE_SNAPSHOT, handleSnapshot);
      socket.off(EV.QUESTION_OPEN, handleQuestionOpen);
      socket.off(EV.ANSWER_ACK, handleAnswerAck);
      socket.off(EV.ROUND_LOCKED, handleLocked);
      socket.off(EV.ROUND_VERIFYING, handleVerifying);
      socket.off(EV.ROUND_REVEAL, handleReveal);
      socket.off(EV.LEADERBOARD_UPDATE, handleLeaderboard);
      socket.off(EV.GAME_FINISHED, handleFinished);
      socket.off(EV.ERROR_FATAL, handleFatal);
      socket.disconnect();
      controller?.dispose();
      socketRef.current = null;
      mockRef.current = null;
    };
  }, [session]);

  // Informational countdown synced against serverOffsetMs (Part A10). The server ends the round.
  useEffect(() => {
    const question = state.activeQuestion;
    if (state.roundState !== "QUESTION_OPEN" || !question) return;

    const updateTick = () => {
      const seconds = computeRemainingSeconds(
        question.endsAt,
        state.serverOffsetMs,
        state.paused,
        state.remainingMs
      );
      setCountdown((prev) =>
        prev?.questionId === question.id && prev.seconds === seconds
          ? prev
          : { questionId: question.id, seconds }
      );
    };
    updateTick();
    if (state.paused) return;
    const timer = window.setInterval(updateTick, 100);
    return () => window.clearInterval(timer);
  }, [state.roundState, state.activeQuestion, state.serverOffsetMs, state.paused, state.remainingMs]);

  const durationSeconds = Math.max(1, Math.ceil((state.questionDurationMs ?? 0) / 1000));
  const remainingSeconds =
    countdown && countdown.questionId === state.activeQuestion?.id
      ? countdown.seconds
      : Math.ceil((state.remainingMs ?? state.questionDurationMs ?? 0) / 1000);
  const depth = state.depthReported ? state.currentDepth : undefined;

  const handleJoinSubmit = useCallback(async (name: string, code: string) => {
    setJoinLoading(true);
    setJoinError(null);
    const result = await joinGame(code, name);
    setJoinLoading(false);

    if (!result.ok) {
      setJoinError(result.error);
      return result.error;
    }

    setSession(result.session);
    return null;
  }, []);

  const handleStartDemo = useCallback((name: string, code: string) => {
    setJoinError(null);
    const demoSession: PlayerSession = {
      token: "mock-preview-token",
      playerId: "preview-player-me",
      name,
      gameCode: code.toUpperCase(),
      isMock: true,
    };
    savePlayerSession(demoSession);
    setSession(demoSession);
  }, []);

  const handleReturnToSurface = useCallback(() => {
    clearPlayerSession();
    setSession(null);
    setJoinError(null);
    // Without this, a kicked or finished game would reappear on the next join.
    dispatch({ type: "RESET" });
  }, []);

  const handleAnswerSubmit = useCallback(
    (text: string) => {
      if (!state.activeQuestion || !socketRef.current) return;
      dispatch({ type: "ANSWER_PENDING", text });
      socketRef.current.emit(EV.ANSWER_SUBMIT, {
        questionId: state.activeQuestion.id,
        text,
      });
    },
    [state.activeQuestion]
  );

  const showMockControls = Boolean(session?.isMock);

  const renderScreen = () => {
    if (!session) {
      return (
        <JoinScreen
          onSubmitJoin={handleJoinSubmit}
          onStartDemo={handleStartDemo}
          submitting={joinLoading}
          externalError={joinError}
        />
      );
    }

    if (state.fatalError) {
      return (
        <KickedScreen reason={state.fatalError} onReturnToSurface={handleReturnToSurface} />
      );
    }

    switch (state.roundState) {
      case "LOBBY":
        return (
          <LobbyScreen
            playerName={session.name}
            gameCode={session.gameCode}
            playerCount={state.playerCount}
            connectionStatus={state.connectionStatus}
            depth={depth}
          />
        );

      case "QUESTION_OPEN":
        return (
          <QuestionScreen
            key={state.activeQuestion?.id}
            question={state.activeQuestion?.text ?? "Waiting for the question…"}
            remainingSeconds={remainingSeconds}
            questionIndex={state.questionIndex}
            totalQuestions={state.totalQuestions}
            maxSeconds={durationSeconds}
            depth={depth}
            submitted={state.answered}
            submitting={state.submitting}
            paused={state.paused}
            savedAnswer={state.myAnswer}
            submitError={state.submitError}
            connectionStatus={state.connectionStatus}
            onSubmit={handleAnswerSubmit}
          />
        );

      case "LOCKED":
      case "VERIFYING":
      case "REVIEW":
      case "SCORING":
        return (
          <VerifyingScreen
            playerName={session.name}
            submittedAnswer={state.myAnswer}
            depth={depth}
            connectionStatus={state.connectionStatus}
            statusLabel={
              state.roundState === "LOCKED"
                ? "Answers are locked"
                : state.roundState === "SCORING"
                  ? "Working out the scores"
                  : state.roundState === "REVIEW"
                    ? "The host is reviewing answers"
                    : "Checking every answer"
            }
          />
        );

      case "REVEAL": {
        const reveal = state.reveal;
        if (!reveal) {
          return (
            <VerifyingScreen
              playerName={session.name}
              submittedAnswer={state.myAnswer}
              depth={depth}
              connectionStatus={state.connectionStatus}
              statusLabel="Getting your result"
            />
          );
        }
        return (
          <RevealScreen
            isValid={reveal.valid}
            matchedCount={reveal.matchedCount}
            validTotal={reveal.validTotal}
            pointsEarned={reveal.points}
            totalScore={reveal.totalScore}
            yourAnswer={reveal.yourRaw}
            yourCanonical={reveal.yourCanonical}
            rarityTier={reveal.rarityTier}
            previousDepth={state.previousDepth}
            depth={reveal.depth}
            depthDelta={reveal.depthDelta}
            distribution={reveal.distribution.map((d) => ({
              label: d.canonical,
              count: d.count,
            }))}
            leaderboard={state.leaderboardTop}
            myLeaderboardEntry={state.leaderboardMe}
            previousRanks={state.previousRanks}
            currentPlayerId={session.playerId}
            connectionStatus={state.connectionStatus}
          />
        );
      }

      case "FINISHED":
        return (
          <FinishedScreen
            playerName={session.name}
            finalScore={state.myTotalScore}
            finalDepth={depth}
            leaderboard={state.leaderboardTop}
            me={state.leaderboardMe}
            currentPlayerId={session.playerId}
            connectionStatus={state.connectionStatus}
            onReturnToSurface={handleReturnToSurface}
          />
        );
    }
  };

  const triggerMockRarity = (tier: RarityTier) => {
    mockRef.current?.triggerReveal(tier);
  };

  return (
    <div className={styles.shell}>
      <OceanWorld>{renderScreen()}</OceanWorld>

      {/* Preview-only controls, shown in the offline demo and never in a live game. */}
      {showMockControls && (
        <aside className={`${styles.mockDock} ${pixelFont.className}`} aria-label="Demo controls">
          {demoOpen && (
            <div className={styles.mockButtons}>
              {DEMO_TIERS.map((tier) => (
                <button key={tier} type="button" onClick={() => triggerMockRarity(tier)}>
                  {tier}
                </button>
              ))}
              <button type="button" onClick={() => mockRef.current?.triggerFinish()}>
                finish
              </button>
              <button type="button" onClick={() => mockRef.current?.triggerReconnect()}>
                reconnect
              </button>
              <button type="button" onClick={() => mockRef.current?.triggerKicked()}>
                kicked
              </button>
              <button type="button" onClick={handleReturnToSurface}>
                exit demo
              </button>
            </div>
          )}
          <div className={styles.mockButtons}>
            <button type="button" onClick={() => mockRef.current?.advanceNext()}>
              demo: next step
            </button>
            <button
              type="button"
              aria-expanded={demoOpen}
              onClick={() => setDemoOpen((open) => !open)}
            >
              {demoOpen ? "less" : "more"}
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
