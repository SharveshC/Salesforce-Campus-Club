import {
  GAME_LIMITS,
  type JoinRequestBody,
  type JoinResponseBody,
  type PlayerSession,
} from "./contracts";

const SESSION_STORAGE_KEY = "krillion_player_session_v1";

export function getServerUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_SERVER_URL?.trim();
  if (!url) return null;
  return url.replace(/\/+$/, "");
}

export function isMockModeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_GAME_MOCK === "1";
}

export function validateJoinInput(
  name: string,
  code: string
): { ok: true; name: string; code: string } | { ok: false; error: string } {
  const trimmedName = name.trim();
  const trimmedCode = code.trim();

  if (
    trimmedName.length < GAME_LIMITS.JOIN_NAME_MIN ||
    trimmedName.length > GAME_LIMITS.JOIN_NAME_MAX
  ) {
    return {
      ok: false,
      error: `Diver name must be ${GAME_LIMITS.JOIN_NAME_MIN}–${GAME_LIMITS.JOIN_NAME_MAX} characters.`,
    };
  }

  if (!trimmedCode) {
    return {
      ok: false,
      error: "Enter your expedition game code to dive.",
    };
  }

  return { ok: true, name: trimmedName, code: trimmedCode };
}

export function savePlayerSession(session: PlayerSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function loadPlayerSession(): PlayerSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlayerSession>;
    if (
      typeof parsed.token === "string" &&
      typeof parsed.playerId === "string" &&
      typeof parsed.name === "string" &&
      typeof parsed.gameCode === "string"
    ) {
      return {
        token: parsed.token,
        playerId: parsed.playerId,
        name: parsed.name,
        gameCode: parsed.gameCode,
        isMock: Boolean(parsed.isMock),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPlayerSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export type JoinResult =
  | { ok: true; session: PlayerSession }
  | { ok: false; error: string; unconfigured?: boolean };

/**
 * Calls `POST ${NEXT_PUBLIC_SERVER_URL}/api/join` per Part A8.
 * Never fabricates a live backend session when `NEXT_PUBLIC_SERVER_URL` is absent.
 */
export async function joinGame(
  code: string,
  name: string
): Promise<JoinResult> {
  const validated = validateJoinInput(name, code);
  if (!validated.ok) return validated;

  if (isMockModeEnabled()) {
    const session: PlayerSession = {
      token: "mock-preview-token",
      playerId: "preview-player-me",
      name: validated.name,
      gameCode: validated.code.toUpperCase(),
      isMock: true,
    };
    savePlayerSession(session);
    return { ok: true, session };
  }

  const serverUrl = getServerUrl();
  if (!serverUrl) {
    return {
      ok: false,
      unconfigured: true,
      error:
        "Live game server is not configured yet (set NEXT_PUBLIC_SERVER_URL or NEXT_PUBLIC_GAME_MOCK=1).",
    };
  }

  const body: JoinRequestBody = {
    code: validated.code,
    name: validated.name,
  };

  try {
    const response = await fetch(`${serverUrl}/api/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = (await response.json().catch(() => ({}))) as Partial<
      JoinResponseBody & { error: string }
    >;

    if (!response.ok) {
      return {
        ok: false,
        error:
          typeof data.error === "string"
            ? data.error
            : response.status === 401
              ? "Invalid expedition code. Check with your host."
              : "Unable to connect to the dive server.",
      };
    }

    if (
      typeof data.token !== "string" ||
      typeof data.playerId !== "string" ||
      typeof data.name !== "string"
    ) {
      return {
        ok: false,
        error: "Server returned an unexpected join payload.",
      };
    }

    const session: PlayerSession = {
      token: data.token,
      playerId: data.playerId,
      name: data.name,
      gameCode: validated.code.toUpperCase(),
      isMock: false,
    };
    savePlayerSession(session);
    return { ok: true, session };
  } catch {
    return {
      ok: false,
      error: "Network error — could not reach the KRILLION dive server.",
    };
  }
}
