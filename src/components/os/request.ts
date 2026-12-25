import { api, ApiError } from "@/client/api";

/** With a PIN set, the session locks after a long idle time. */
export class SessionLocked extends Error {}

/** api() plus the two session cases every Life OS screen has to handle. */
export async function osRequest<T>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> {
  try {
    return await api<T>(path, opts);
  } catch (err) {
    // A full reload on purpose: nothing from the signed-out session should stay in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (err instanceof ApiError && err.status === 401) window.location.assign("/login");
    if (err instanceof ApiError && err.status === 423) throw new SessionLocked("Session locked. Go to Rafa and enter your PIN.");
    throw err;
  }
}

export const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong");
