export type DrawMode = "no-repeat" | "random";

/**
 * Students eligible for the next draw.
 * - `no-repeat`: everyone in the class who has not answered yet this round.
 * - `random`: the whole class, repetition allowed.
 */
export function buildPool(
  ids: readonly number[],
  served: readonly number[],
  mode: DrawMode,
): number[] {
  if (mode === "random") return [...ids];
  const used = new Set(served);
  return ids.filter((id) => !used.has(id));
}

/** Pick one id from the pool, tolerating a custom RNG in tests. */
export function pickCandidate(
  pool: readonly number[],
  rand: () => number = Math.random,
): number | null {
  if (pool.length === 0) return null;
  const raw = Math.floor(rand() * pool.length);
  const index = Math.min(Math.max(raw, 0), pool.length - 1);
  return pool[index] ?? null;
}

/**
 * "换一个": never return the student currently on screen, so a skip always
 * visibly changes the result.
 */
export function skipCandidate(
  pool: readonly number[],
  currentId: number | null,
  rand: () => number = Math.random,
): number | null {
  return pickCandidate(
    pool.filter((id) => id !== currentId),
    rand,
  );
}

/** 0–100 progress for the round bar; guards against empty classes. */
export function progressPercent(served: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, (served / total) * 100));
}
