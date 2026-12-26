# AWSE Testing

Run the automated AWSE suite offline:
```powershell
python backend/ai-service/awse/tests/test_awse.py -v
```
Verifies task normalization, confidence-aware fallback, `UNKNOWN` handling, capability matching, DAG synthesis, cycle/invalid-agent rejection, permission checks, Milestone 5 execution, org isolation, and offline operation (`socket.create_connection` blocked).
