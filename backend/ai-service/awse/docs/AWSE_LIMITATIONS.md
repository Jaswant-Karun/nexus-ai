# AWSE Known Limitations

1. **GGUF Neural Model Optionality:** Until `llama-cpp-python` and a `.gguf` model are installed in `models/llm/`, AWSE runs purely on trained Milestone 4 classifiers, deterministic requirement/capability rules, and the Milestone 5 coordinator (`local_llm_used: false`).
2. **In-Memory Workflow Record Store:** `AwseEngine._records` holds AWSE planning metadata in memory alongside Milestone 5 `SharedContextStore` (PostgreSQL workflow persistence is bridged via `apps/web` `/api/workflows`).
3. **Web & Flutter Dedicated AWSE Screens:** Existing `/problem-understanding` page and mobile client will be updated to consume `/api/v1/awse/*` in **Milestone 9**.
