/** Index of the last entry at or before `at` in an ascending list; -1 when `at` is before the first. */
export function lastAtOrBefore(ascending: readonly number[], at: number): number {
  let lo = 0, hi = ascending.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ascending[mid]! <= at) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}
