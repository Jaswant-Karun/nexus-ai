import os
import sys
import time
import unittest
from pathlib import Path

os.environ.setdefault("JWT_SECRET", "nexus-test-jwt-secret-key-min-32-chars!!")

import jwt
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "backend" / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from main import app  # noqa: E402


HEALTHCARE_PROMPT = (
    "Analyze the feasibility of launching a low-cost AI-powered healthcare appointment "
    "platform for small clinics. Identify the required architecture, technology stack, "
    "risks, privacy requirements, estimated development roadmap and recommended "
    "implementation strategy."
)


class SnapdragonHealthcareDemoTests(unittest.TestCase):
    def test_healthcare_appointment_platform_12_stage_awse_pipeline(self):
        token = jwt.encode(
            {
                "sub": "demo-presenter-1",
                "email": "presenter@nexus.ai",
                "role": "ADMIN",
                "orgId": "demo-org-1",
                "exp": int(time.time()) + 3600,
            },
            os.environ["JWT_SECRET"],
            algorithm="HS256",
        )
        headers = {
            "Authorization": f"Bearer {token}",
            "x-user-id": "demo-presenter-1",
            "x-org-id": "demo-org-1",
        }

        client = TestClient(app)

        # Stage 1-5: Problem submission, interpretation, domain/complexity, AWSE workflow DAG, dynamic agents
        plan_res = client.post(
            "/v1/orchestration/plan",
            headers=headers,
            json={"problem": HEALTHCARE_PROMPT},
        )
        self.assertEqual(plan_res.status_code, 200)
        plan = plan_res.json()

        pu = plan.get("understanding") or {}
        self.assertTrue(pu.get("objective"))
        self.assertTrue(plan.get("domain"))
        self.assertIn(plan.get("complexity"), ("low", "medium", "high"))
        self.assertGreaterEqual(len(plan.get("selected_agents", [])), 3)
        self.assertGreaterEqual(len(plan.get("workflow", [])), 3)

        # Stage 6-12: Real execution, RAG/research, Critic, Validator, explainability, final report
        exec_res = client.post(
            "/v1/orchestration/execute",
            headers=headers,
            json={"problem": HEALTHCARE_PROMPT, "execution_mode": "auto"},
        )
        self.assertEqual(exec_res.status_code, 200)
        exec_data = exec_res.json()

        exec_state = exec_data.get("execution") or {}
        self.assertTrue(exec_state.get("execution_id"))
        self.assertIn(exec_state.get("status"), ("completed", "needs_revision", "paused_clarification", "failed"))
        self.assertIsInstance(exec_data.get("explainability"), dict)

        if exec_state.get("status") in ("completed", "needs_revision"):
            qc = exec_data.get("quality_control") or {}
            self.assertIsInstance(qc.get("critic"), dict)
            self.assertIsInstance(qc.get("validation"), dict)
            self.assertIsInstance(exec_data.get("report"), dict)
        else:
            # Provider unconfigured/timed out: must still return structured execution state cleanly
            self.assertIsInstance(exec_state.get("errors"), list)

        rep_res = client.post(
            "/v1/orchestration/report",
            headers=headers,
            json={"problem": HEALTHCARE_PROMPT},
        )
        self.assertEqual(rep_res.status_code, 200)
        rep_data = rep_res.json()
        self.assertTrue(rep_data.get("title") and rep_data.get("summary") and rep_data.get("recommendation"))


if __name__ == "__main__":
    unittest.main()
