import { useState, type FormEvent } from "react";
import { isMockMode, logInToMock } from "./session";
import styles from "./host.module.css";

export default function LoginScreen({ expired, onLogin }: { expired: boolean; onLogin: () => void }) {
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const secret = String(new FormData(event.currentTarget).get("secret") ?? "").trim();
    if (!secret) return setError("Enter the host secret");
    onLogin();
    logInToMock();
  }

  return (
    <main className={`${styles.page} ${styles.login}`}>
      <form className={styles.loginForm} onSubmit={submit} noValidate>
        <h1>Host a Krillion game</h1>
        {expired && (
          <p className={styles.notice} role="status">
            Your host session ended. Log in again. The game keeps running.
          </p>
        )}
        {isMockMode ? (
          <p>This is a practice game with made-up players. Any secret works.</p>
        ) : (
          <p className={styles.notice}>
            This page is not connected to a game server yet. To practise, start the site with{" "}
            <code>NEXT_PUBLIC_GAME_MOCK=1</code>.
          </p>
        )}
        <label htmlFor="secret">Host secret</label>
        <input
          id="secret"
          name="secret"
          type="password"
          autoComplete="off"
          disabled={!isMockMode}
          aria-invalid={error !== null}
          aria-describedby={error ? "secret-error" : undefined}
          onChange={() => setError(null)}
        />
        {error && (
          <p id="secret-error" className={styles.fieldError} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={styles.primary} disabled={!isMockMode}>
          Log in
        </button>
      </form>
    </main>
  );
}
