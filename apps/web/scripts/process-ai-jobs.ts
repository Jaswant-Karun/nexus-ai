import "dotenv/config";
import { processPendingAiJobs } from "../lib/ai-job-worker";

async function main(): Promise<void> {
  const aggregate = { processed: 0, completed: 0, retried: 0, failed: 0 };
  for (let pass = 0; pass < 5; pass++) {
    const res = await processPendingAiJobs(25, true);
    aggregate.processed += res.processed;
    aggregate.completed += res.completed;
    aggregate.retried += res.retried;
    aggregate.failed += res.failed;
    if (res.processed === 0) break;
  }
  console.log(
    `AI Job Worker complete: processed=${aggregate.processed}, completed=${aggregate.completed}, retried=${aggregate.retried}, failed=${aggregate.failed}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
