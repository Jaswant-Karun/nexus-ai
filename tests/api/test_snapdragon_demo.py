import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "backend" / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from fastapi.testclient import TestClient
from main import app


HEALTHCARE_PROMPT = (
    "Analyze the feasibility of launching a low-cost AI-powered healthcare appointment "
    "platform for small clinics. Identify the required architecture, technology stack, "
    "risks, privacy requirements, estimated development roadmap and recommended "
    "implementation strategy."
)


class SnapdragonHealthcareDemoTests(unittest.TestCase):
    def test_healthcare_appointment_platform_12_stage_awse_pipeline(self):
        client = TestClient(app)

        # Stage 1-5: Problem submission, interpretation, domain/complexity, AWSE workflow DAG, dynamic agents
        plan_res = client.post(
            "/v1/orchestration/plan",
            json={"problem": HEALTHCARE_PROMPT},
        )
        self.assertEqual(plan_res.status_code, 200)
        plan = plan_res.json()

        pu = plan.get("problem_understanding", {})
        self.assertTrue(pu.get("objective"))
        self.assertTrue(pu.get("domain"))
        self.assertIn(pu.get("complexity"), ("low", "medium", "high"))
        self.assertGreaterEqual(len(plan.get("selected_agents", [])), 3)
        self.assertGreaterEqual(len(plan.get("workflow_graph", [])), 3)

        # Stage 6-12: Real execution, RAG/research, Critic, Validator, explainability, final report
        exec_res = client.post(
            "/v1/orchestration/execute",
            json={"problem": HEALTHCARE_PROMPT, "execution_mode": "auto"},
        )
        self.assertEqual(exec_res.status_code, 200)
        exec_data = exec_res.json()

        self.assertIn(exec_data.get("status"), ("completed", "needs_revision", "paused_clarification"))
        self.assertTrue(exec_data.get("execution_id"))
        self.assertIsInstance(exec_data.get("explainability"), dict)
        self.assertIsInstance(exec_data.get("critic_summary"), dict)
        self.assertIsInstance(exec_data.get("validation_summary"), dict)
        self.assertTrue(exec_data.get("final_solution"))

        rep_res = client.post(
            "/v1/orchestration/report",
            json={"problem": HEALTHCARE_PROMPT},
        )
        self.assertEqual(rep_res.status_code, 200)
        rep_data = rep_res.json()
        self.assertTrue(rep_data.get("title") or rep_data.get("summary") or rep_data.get("sections"))


if __name__ == "__main__":
    unittest.main()
