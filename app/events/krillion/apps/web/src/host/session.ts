const KEY = "krillion_host_token_v1";
const MOCK_TOKEN = "mock-host";
const listeners = new Set<() => void>();

export const isMockMode = process.env.NEXT_PUBLIC_GAME_MOCK === "1";

export function subscribeToSession(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToken(): string | null {
  try {
    const token = window.sessionStorage.getItem(KEY);
    // A practice token must never open the live panel, or the other way round.
    return token && (token === MOCK_TOKEN) === isMockMode ? token : null;
  } catch {
    return null;
  }
}

function setToken(token: string | null) {
  try {
    if (token) window.sessionStorage.setItem(KEY, token);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked. The host then has to log in again.
  }
  listeners.forEach((listener) => listener());
}

export const logOut = () => setToken(null);

/** Practice login only. The live `POST /api/host/login` call comes with the live socket. */
export function logInToMock() {
  setToken(MOCK_TOKEN);
}
