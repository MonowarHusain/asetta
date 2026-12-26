/** How long the server may stay silent before the app calls it out of reach. Firestore's own limit. */
export const OUT_OF_REACH_MS = 10_000;

/**
 * Resolves once the server can't be reached: at once offline, else on "offline" or after the
 * limit. Never after `signal` aborts.
 */
export function whenOutOfReach(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return new Promise(() => {});
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const cleanUp = () => {
      clearTimeout(timer);
      if (typeof window !== "undefined") {
        window.removeEventListener("offline", done);
      }
      signal.removeEventListener("abort", cleanUp);
    };

    const done = () => {
      cleanUp();
      resolve();
    };

    const timer = setTimeout(done, OUT_OF_REACH_MS);
    if (typeof window !== "undefined") {
      window.addEventListener("offline", done);
    }
    signal.addEventListener("abort", cleanUp, { once: true });
  });
}
