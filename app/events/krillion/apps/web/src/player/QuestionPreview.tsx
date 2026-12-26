"use client";

import { useEffect, useState } from "react";
import QuestionScreen from "./QuestionScreen";

/**
 * Standalone visual preview fixture for `/events/krillion/question-preview`.
 * Question text is a placeholder fixture only; live questions come from the server.
 */
export default function QuestionPreview() {
  const [submitted, setSubmitted] = useState(false);
  const [savedAnswer, setSavedAnswer] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(30);

  useEffect(() => {
    if (submitted) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [submitted]);

  return (
    <QuestionScreen
      question="[PREVIEW FIXTURE] Server-supplied diving prompt appears here."
      remainingSeconds={remainingSeconds}
      maxSeconds={30}
      questionIndex={1}
      totalQuestions={5}
      depth={240}
      submitted={submitted}
      savedAnswer={savedAnswer}
      connectionStatus="mock"
      onSubmit={(answer) => {
        setSavedAnswer(answer);
        setSubmitted(true);
      }}
    />
  );
}
