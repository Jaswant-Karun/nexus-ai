export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ scheduleBackgroundJobRunner }, { schedulePlatformWorkers }] = await Promise.all([
      import("@/lib/ai-job-worker"),
      import("@/lib/background-worker"),
    ]);
    scheduleBackgroundJobRunner();
    schedulePlatformWorkers();
  }
}
