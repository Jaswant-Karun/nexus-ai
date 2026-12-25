# NEXUS AI — Snapdragon® AI Lab Hybrid Edge-to-Cloud Architecture

## 1. Verified Hardware Compatibility & Host Audit

| Environment / Target | Processor / Accelerator | Runtime Support | Status in Current Workspace |
| :--- | :--- | :--- | :--- |
| **Snapdragon Mobile Flagship** (8 Elite / 8 Gen 3 / 8 Gen 2) | Hexagon NPU (HTP) + Oryon/Kryo CPU + Adreno GPU | Qualcomm QAIRT (QNN HTP), Qualcomm Genie, LiteRT QNN Delegate, ONNX Runtime QNN EP | Supported target; integration interface implemented (`SnapdragonAiBridge.kt`) |
| **Snapdragon Compute PC** (X Elite / X Plus) | 45 TOPS Hexagon NPU (Windows on ARM) | ONNX Runtime QNN EP (`onnxruntime-qnn`), DirectML | Target deployment path documented |
| **Current Build Workstation** | **12th Gen Intel® Core™ i5-12450H** (x86_64, 8 cores) | Host CPU only (No Hexagon NPU, no QNN/Genie SDK attached) | **Verified Active Host** (CPU fallback mode strictly reported; **never** claims NPU acceleration) |

> **Engineering Principle:** NEXUS AI explicitly probes SoC identity (`Build.SOC_MANUFACTURER`, `Build.SOC_MODEL`, `Build.HARDWARE`), native runtime libraries (`libQnnHtp.so`, `libonnxruntime_qnn.so`, `libGenie.so`), and compiled Qualcomm AI Hub model files (`filesDir/nexus_models`). `npuAvailable` returns `true` **only** when all three are present.

---

## 2. Supported Qualcomm Developer Ecosystem & Runtimes

1. **Qualcomm AI Hub (`qai_hub_models` / `aihub.qualcomm.com`):**
   - Compiles and profiles PyTorch/ONNX models directly against physical Snapdragon devices, exporting **QNN Context Binaries (`.bin`/`.dlc`)**, **ONNX models for QNN EP**, or **LiteRT (`.tflite`)** compiled for Hexagon HTP.
2. **Qualcomm AI Engine Direct (QAIRT / QNN):**
   - Low-level hardware abstraction targeting Hexagon HTP (`libQnnHtp.so`), Adreno GPU, and ARM64 CPU backends.
3. **Qualcomm Genie (Gen AI Engine):**
   - Autoregressive LLM inference engine executing W4A16/W8A16 quantized QNN Context Binaries with KV-cache management on Hexagon HTP.
4. **ONNX Runtime QNN Execution Provider (`onnxruntime-qnn`) / LiteRT QNN Delegate:**
   - Ideal for compact encoder models (`all-MiniLM-L6-v2` INT8) performing on-device embeddings, PII detection, and document pre-filtering.

---

## 3. Recommended Model Architectures & Quantization

| Model | Role in NEXUS AI | Recommended Quantization | Estimated Runtime RAM | Minimum Device RAM | Target Runtime |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `all-MiniLM-L6-v2` | Local chunk embedding & semantic pre-filter | **INT8 Static** | ~42 MB | 3 GB | ONNX Runtime QNN EP / LiteRT QNN |
| `Llama-3.2-1B-Instruct` | Instant offline chat, intent classification, quick summaries | **W4A16** + selective W8A16 | ~850 MB | 4 GB | Qualcomm Genie / QNN HTP |
| `Gemma-2-2B-IT` | On-device Q&A and offline drafting | **W4A16** | ~1,500 MB | 6 GB | Qualcomm Genie / LiteRT QNN |
| `Llama-3.2-3B-Instruct` | High-quality mobile assistant (8 Gen 3 / 8 Elite) | **W4A16** + selective W8A16 | ~1,950 MB | 8 GB | Qualcomm Genie / QNN HTP |
| `Phi-3.5-mini-Instruct` | Structured code & reasoning triage (flagship devices) | **W4A16** | ~2,350 MB | 12 GB | Qualcomm Genie / ONNX QNN EP |
| `NEXUS ML-Core` | Always-available deterministic reference fallback | Pure Dart N-gram | ~24 MB | Any | Host CPU (Zero NPU required) |

**Why W4A16 + Selective W8A16?**
Compressing weights to 4 bits reduces model size by ~4× relative to FP16 so 1B–3B models stay safely below Android Low Memory Killer (`LMK`) thresholds, while keeping activations at FP16 preserves reasoning fidelity and minimizes memory-bandwidth bottlenecks on LPDDR5x.

---

## 4. Proposed Hybrid Edge-to-Cloud Architecture

```
User Input / Local Document (Flutter App)
        │
        ▼
[On-Device Tier: SnapdragonAiBridge + SnapdragonAiService]
  ├── 1. Hardware & Memory Probe (SoC, RAM, QNN/Genie libs)
  ├── 2. On-Device PII Redaction ("Privacy Shield": Bearer tokens, API keys, emails, phones)
  ├── 3. Local Document Cleaning & Chunking (700-char windows before sync)
  └── 4. Hybrid Router (evaluateHybridRoute / POST /api/ai/hybrid-route)
        │
        ├── Lightweight / Offline / Edge-Eligible + Verified NPU ──▶ Qualcomm Genie / QNN HTP
        ├── Lightweight / Unprovisioned / Non-Snapdragon       ──▶ Verified CPU Fallback (ML-Core)
        └── Complex / Multi-Agent AWSE / Enterprise RAG        ──▶ Scrubbed Prompt -> NEXUS Cloud
                                                                    (Web BFF -> FastAPI Gateway -> AI Service -> Qdrant)
```

### Trade-Offs Addressed
- **Privacy:** Sensitive tokens, credentials, emails, and phone numbers are scrubbed **on-device** before outbound HTTPS transmission (`redactSensitiveText()` / `redactPromptPii()`).
- **Latency & Cost:** Intent triage, chunking, PII masking, and short offline answers execute locally with zero cloud token spend.
- **Scale & Accuracy:** Multi-agent debate (13 agents), AWSE DAG orchestration, and shared Qdrant RAG stay on NEXUS Cloud where large-context models and team databases reside.
- **Ollama Clarification:** Running generic local Ollama models on x86/desktop does **not** utilize a Snapdragon NPU; NPU offload explicitly requires QNN HTP / ONNX QNN EP / LiteRT QNN delegate binaries compiled for Hexagon HTP.

---

## 5. Benchmark Methodology & Honest Reporting

Because no physical Snapdragon device or QNN SDK runtime is present in this environment, **no NPU speedup figures are fabricated**. Instead, NEXUS AI includes two reproducible real measurement harnesses:
1. **Desktop Host Baseline:** `pnpm --filter @nexus-ai/web exec tsx ../../scripts/benchmark-hybrid-ai.ts`
   - Measures real wall-clock CPU latency over 100 iterations for Hybrid Router classification, on-device PII redaction, and local document chunking, plus optional local `/api/health?probe=live` RTT.
2. **Mobile In-App Benchmark:** `SnapdragonLabScreen` (`SnapdragonAiService.runMeasuredCpuBenchmark`)
   - Probes actual Android device SoC/ABI/RAM/QNN shared libs, runs a 25-iteration CPU timing pass on device, probes real cloud `/api/health` RTT when connected, and labels Hexagon NPU latency as `Not measured` until QNN/Genie assets run on physical Snapdragon hardware.

To collect physical NPU vs. CPU vs. Cloud metrics on a Qualcomm device:
1. Compile target W4A16 Genie/QNN binaries via `qai-hub-models` (`python -m qai_hub_models.models.llama_v3_2_3b_instruct.export --device "Samsung Galaxy S24"` or Snapdragon 8 Elite QRD).
2. Bundle `libQnnHtp.so` + JNI wrapper (`libnexus_qnn_jni.so`) under `apps/mobile/android/app/src/main/jniLibs/arm64-v8a/` and push compiled `.bin` context files into app `files/nexus_models/`.
3. Run **Run CPU Bench** vs native `qnn-net-run` / `genie-t2t-run` profiling and record time-to-first-token (TTFT), decode tokens/sec, peak RSS, and battery/thermal draw.

---

## 6. Demo Instructions (Build & Present)

1. Launch NEXUS AI backend/web locally (`pnpm --filter @nexus-ai/web dev` or Docker stack).
2. Open the Flutter mobile app and navigate to **Settings -> Snapdragon AI Lab & Hybrid Engine** (or Chat menu -> **Snapdragon AI Lab & Hybrid**).
3. Show **Hardware Verification**: demonstrate honest SoC/NPU capability reporting (no fake green NPU badge on non-Snapdragon/unprovisioned hosts).
4. Enter a prompt containing an API key and email into **Hybrid Edge vs. Cloud Router Tester**, toggle **Privacy Shield**, and observe on-device PII scrubbing and routing decision parity with `POST /api/ai/hybrid-route`.
5. Tap **Run CPU Bench** to show real measured local latency compared live against backend RTT, then return to **AI Chat**, toggle **Privacy Shield**, and stream an answer grounded by NEXUS Cloud + Qdrant RAG.

---

## 7. Limitations & Future Work

- **Current Limitation:** `SnapdragonAiBridge.kt` provides native `probeCapabilities` hardware/library inspection and JNI entry hooks (`RUNTIME_NOT_PROVISIONED` / `JNI_BINDING_STUB`), because Qualcomm QAIRT C++ SDK shared libraries (`libQnnHtp.so`, `libGenie.so`) and multi-gigabyte QNN context binaries cannot be redistributed or executed on an x86_64 host.
- **Next Milestone:** Compile C++ JNI glue linking Qualcomm QAIRT / Genie SDK headers (`arm64-v8a`), run on-device profiling on Snapdragon 8 Elite / 8 Gen 3, and publish empirical TTFT, tok/s, and W/token comparisons against Cloud APIs.
