const STORAGE_KEY = "branchwriter:state:v1";

export type PersistedState<T> = {
  version: 1;
  data: T;
};

export function loadState<T>(): T | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedState<T>;
    if (parsed?.version !== 1) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function saveState<T>(data: T): void {
  try {
    const payload: PersistedState<T> = { version: 1, data };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage unavailable (private mode, quota); silently skip.
  }
}

export function clearState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
