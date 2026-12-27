# NEXUS AI — Local Model Setup & Checksums

NEXUS AI operates **100% locally** without external AI API keys, cloud inference endpoints, or Ollama.
Large binary model weights are excluded from Git tracking via `.gitignore` and must be placed in `models/` on a fresh clone.

---

## 1. Installed Local Models

| Role | Model Name | Official Source Repository | Exact Local Path | Size (Bytes) | SHA-256 Checksum | License |
| --- | --- | --- | --- | --- | --- | --- |
| **Primary LLM** | `Qwen2.5-1.5B-Instruct` (`Q4_K_M`) | `Qwen/Qwen2.5-1.5B-Instruct-GGUF` | `models/llm/qwen2.5-1.5b-instruct-q4_k_m.gguf` | `1,117,320,736` | `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e` | Apache 2.0 |
| **Fallback LLM** | `Qwen2.5-0.5B-Instruct` (`Q4_K_M`) | `Qwen/Qwen2.5-0.5B-Instruct-GGUF` | `models/llm/qwen2.5-0.5b-instruct-q4_k_m.gguf` | `491,400,032` | `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db` | Apache 2.0 |
| **Embedding Model** | `all-MiniLM-L6-v2` (ONNX, 384-dim) | `sentence-transformers/all-MiniLM-L6-v2` | `models/embeddings/all-MiniLM-L6-v2/onnx/model.onnx` | `90,405,214` | `6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452` | Apache 2.0 |

Metadata files (`models/embeddings/all-MiniLM-L6-v2/config.json` and `tokenizer.json`, plus the 7 trained `.joblib` task classifiers/rerankers in `models/classifiers/` and `models/rerankers/`) remain tracked in Git.

---

## 2. Runtime Dependencies

CPU-only inference dependencies in `backend/ai-service/requirements.txt`:

- `llama-cpp-python==0.3.2` (installed via CPU wheel index `https://abetlen.github.io/llama-cpp-python/whl/cpu`)
- `onnxruntime>=1.19.0`
- `tokenizers>=0.20.0`
- `scikit-learn>=1.4.0`
- `numpy>=1.26.0,<3.0.0`

---

## 3. Fresh Installation Download Commands

Run from the repository root (`nexus-ai/`) using `huggingface_hub`:

```powershell
python -c "from huggingface_hub import hf_hub_download; hf_hub_download(repo_id='Qwen/Qwen2.5-1.5B-Instruct-GGUF', filename='qwen2.5-1.5b-instruct-q4_k_m.gguf', local_dir='models/llm')"
python -c "from huggingface_hub import hf_hub_download; hf_hub_download(repo_id='Qwen/Qwen2.5-0.5B-Instruct-GGUF', filename='qwen2.5-0.5b-instruct-q4_k_m.gguf', local_dir='models/llm')"
python -c "from huggingface_hub import hf_hub_download; hf_hub_download(repo_id='sentence-transformers/all-MiniLM-L6-v2', filename='onnx/model.onnx', local_dir='models/embeddings/all-MiniLM-L6-v2')"
```

After downloading, verify each file's SHA-256 checksum against Section 1 before starting `nexus-ai-service`.
