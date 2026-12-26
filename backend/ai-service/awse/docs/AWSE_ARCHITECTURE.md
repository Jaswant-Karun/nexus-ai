# AWSE Architecture

NEXUS Independent Adaptive Workflow Synthesis Engine (`backend/ai-service/awse/`):

```text
User Task
  ↓
Task Normalization & Confidence-Aware Understanding (understanding.py + Milestone 4 TaskModelRegistry)
  ↓
Deterministic Requirement Extraction (requirements.py)
  ↓
Agent Capability Discovery (capability_matcher.py + 13-agent registry)
  ↓
Resource-Aware Dynamic DAG Synthesis (synthesizer.py — sequential/parallel/conditional/hybrid)
  ↓
14-Point DAG & Safety Validator (validator.py)
  ↓
Rule-Based Plan Quality Evaluation (quality.py) & Explainability (explainability.py)
  ↓
Milestone 5 MultiAgentCoordinator (agents/communication/coordinator.py)
```
