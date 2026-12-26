# NEXUS AI — Local Model Setup Guide (CPU-First, Offline)

Target baseline hardware: **Intel Core i5-12450H, 16 GB RAM, integrated graphics (CPU-only)**.

## 1. Directory Layout

Place local model weights manually under the configured `NEXUS_LOCAL_MODELS_DIR` (default `./models`):

```text
models/
├── llm/          # Quantized .gguf language models
├── embeddings/   # Local embedding models (Milestone 7)
├── classifiers/  # Trained NEXUS task models (Milestone 4)
└── rerankers/    # Local reranker models (Milestone 7)
```

NEXUS AI **never** downloads model weights automatically at startup.

## 2. Recommended CPU-Compatible GGUF Models (1B–3B Class)

| Model | Quantization | File Size | Est. RAM | License | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Qwen2.5-1.5B-Instruct** | `Q4_K_M` | ~1.0 GB | ~1.6 GB | Apache-2.0 | Best JSON & instruction balance for 16 GB host alongside Docker |
| **Llama-3.2-1B-Instruct** | `Q4_K_M` | ~0.8 GB | ~1.3 GB | Llama 3.2 Community | Ultra-fast CPU latency |
| **Phi-3.5-mini-instruct** | `Q4_K_M` | ~2.3 GB | ~3.4 GB | MIT | Higher reasoning quality; use when RAM headroom ≥ 4 GB |

Verify SHA-256 checksums before loading:
```powershell
Get-FileHash .\models\llm\<model-file>.gguf -Algorithm SHA256
```

## 3. Installing `llama-cpp-python` (CPU-Only)

### Windows (Native Python)
Use prebuilt CPU wheels (no CUDA required) or MSVC Build Tools:
```powershell
pip install llama-cpp-python --prefer-binary
```
If building from source on Windows without a wheel: install **Visual Studio Build Tools (C++ CMake tools)** and run:
```powershell
$env:CMAKE_ARGS="-DGGML_CUDA=off"
pip install llama-cpp-python --no-cache-dir
```

### Linux / Docker
CPU wheels install directly in `python:3.11-slim` (`pip install llama-cpp-python --prefer-binary`). Mount `./models:/app/models` in `docker-compose.yml` so weights are never baked into images.

## 4. Environment Configuration

```env
NEXUS_LOCAL_MODELS_DIR=./models
NEXUS_DEFAULT_MODEL=
NEXUS_LOCAL_INFERENCE_THREADS=4
NEXUS_LOCAL_MAX_MEMORY_MB=4096
NEXUS_LOCAL_MAX_CONTEXT=2048
NEXUS_LOCAL_MAX_CONCURRENT_REQUESTS=1
NEXUS_LOCAL_INFERENCE_TIMEOUT_S=60
```
