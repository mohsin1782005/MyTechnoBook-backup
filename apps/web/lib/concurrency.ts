// Dashboard connection-pool fix: Supabase's session-mode pooler caps
// concurrent connections tenant-wide at pool_size:15 (see the earlier
// csv-import.worker.ts PrismaClient singleton fix for the same root
// constraint). The Owner Dashboard's per-branch low-stock check was the
// one place in the app whose parallel request count scales with data
// (branch count) instead of staying fixed - for this business's 10
// branches, selecting "All Branches" fired 10 simultaneous requests from
// one page load alone, on top of the dashboard's other fixed calls, which
// could burst past the pool's ceiling well before any other user's
// traffic is even in the picture.
//
// Runs `tasks` with at most `limit` in flight at once, preserving result
// order - a bounded alternative to `Promise.all(items.map(...))` for any
// fan-out whose size depends on how much data the tenant has, not a fixed
// screen layout.
export async function runWithConcurrencyLimit<T>(
  tasks: Array<() => Promise<T>>,
  limit: number,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < tasks.length) {
      const current = nextIndex++;
      results[current] = await tasks[current]();
    }
  }

  const workerCount = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
