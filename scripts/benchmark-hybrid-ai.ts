import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { performance } from "node:perf_hooks";

for (const envPath of [
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../.env.local"),
  path.resolve(__dirname, "../apps/web/.env"),
  path.resolve(__dirname, "../apps/web/.env.local"),
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

async function run(): Promise<void> {
  const [{ evaluateHybridExecutionTarget, redactPromptPii }, { chunkText }] = await Promise.all([
    import("../apps/web/lib/ai/router"),
    import("../apps/web/lib/document-pipeline"),
  ]);

  const iterations = 100;
  const samplePrompt =
    "Summarize logs for admin@nexus.example with token nx_live_abcd1234567890 and explain vector search";
  const sampleDoc = Array.from(
    { length: 40 },
    (_, i) => `Section ${i + 1}: NEXUS AI coordinates multi-agent research with Qdrant hybrid retrieval.`,
  ).join(" ");

  // 1. Measure Hybrid Edge vs Cloud Classifier Latency
  const routeStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    evaluateHybridExecutionTarget(
      [{ role: "user", content: samplePrompt }],
      { isSnapdragon: false, npuAvailable: false, totalRamMb: 8192, privacyShield: true },
    );
  }
  const routeAvgMs = (performance.now() - routeStart) / iterations;

  // 2. Measure On-Device PII Redaction Latency
  const piiStart = performance.now();
  for (let i = 0; i < iterations; i++) {
    redactPromptPii(samplePrompt);
  }
  const piiAvgMs = (performance.now() - piiStart) / iterations;

  // 3. Measure Local Document Chunking Latency
  const chunkStart = performance.now();
  let lastChunks = 0;
  for (let i = 0; i < iterations; i++) {
    lastChunks = chunkText(sampleDoc).length;
  }
  const chunkAvgMs = (performance.now() - chunkStart) / iterations;

  // 4. Optional Live Local Web/Gateway Probe (never fabricated if offline)
  const webUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
  let cloudProbe: string = "Offline / server not started";
  try {
    const t0 = performance.now();
    const res = await fetch(`${webUrl}/api/health?probe=live`, { signal: AbortSignal.timeout(1500) });
    if (res.ok) {
      cloudProbe = `${(performance.now() - t0).toFixed(2)} ms (HTTP ${res.status})`;
    }
  } catch {
    // Expected when server is not running
  }

  console.log(
    JSON.stringify(
      {
        benchmark: "nexus_hybrid_ai_host_baseline",
        hostNote: "Measured on build host CPU (no Snapdragon Hexagon NPU attached)",
        iterations,
        measured: {
          hybridRouterAvgMs: Number(routeAvgMs.toFixed(4)),
          piiRedactionAvgMs: Number(piiAvgMs.toFixed(4)),
          localDocChunkingAvgMs: Number(chunkAvgMs.toFixed(4)),
          chunksProduced: lastChunks,
          localServerLivenessRtt: cloudProbe,
        },
        unmeasuredTargets: {
          snapdragonHexagonNpu: "Requires physical Snapdragon device + bundled QNN HTP / Genie artifacts",
        },
      },
      null,
      2,
    ),
  );
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
