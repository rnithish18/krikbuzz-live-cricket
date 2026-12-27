import type { PublicUser } from "@krikbuzz/shared";

const TOKEN_KEY = "krikbuzz_auth_token";
const USER_KEY = "krikbuzz_auth_user";

export function loadStoredAuth(): { token: string | null; user: PublicUser | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return { token: null, user: null };
    return { token, user: JSON.parse(rawUser) as PublicUser };
  } catch {
    return { token: null, user: null };
  }
}

export function saveStoredAuth(token: string, user: PublicUser): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredAuth(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}
