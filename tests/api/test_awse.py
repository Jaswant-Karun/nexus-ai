from __future__ import annotations

import sys
import unittest
from pathlib import Path


API_ROOT = Path(__file__).parents[2] / "backend" / "api"
if str(API_ROOT) not in sys.path:
	 sys.path.insert(0, str(API_ROOT))

from unittest.mock import patch

from schemas.model import ModelResponse  # noqa: E402
from schemas.orchestration import OrchestrationRequest  # noqa: E402
from services.orchestration_service import (  # noqa: E402
	build_orchestration,
	execute_orchestration,
	generate_solution_report,
)


class AwseServiceTests(unittest.TestCase):
	def test_classifies_complex_cloud_problem_and_selects_tools(self) -> None:
		result = build_orchestration(
			OrchestrationRequest(
				problem="Compare AWS and Azure for deploying an AI SaaS platform with a low budget."
			)
		)

		self.assertEqual(result.domain, "software")
		self.assertEqual(result.complexity, "high")
		self.assertIn("external-search-adapter", result.selected_tools)
		self.assertIn("cost-calculator", result.selected_tools)
		self.assertEqual(len(result.workflow), 7)
		self.assertEqual(result.validation_status, "pending")

	def test_execution_completes_workflow_and_validation_with_fallback(self) -> None:
		with patch("services.orchestration_service.available_providers", return_value=[]):
			result = execute_orchestration(
				OrchestrationRequest(problem="Create a plan for a low-cost smart irrigation system for farmers.")
			)

		self.assertTrue(all(agent.status == "completed" for agent in result.agents))
		self.assertTrue(all(node.status == "completed" for node in result.workflow))
		self.assertEqual(result.validation_status, "passed")
		self.assertGreaterEqual(result.confidence, 72)

	def test_execution_and_report_use_live_ai_synthesis_when_available(self) -> None:
		council_json = (
			'{"intent":"Build low-cost smart irrigation","domain":"agriculture",'
			'"plan":["Survey soil moisture needs","Select ESP32 + capacitive sensors","Pilot drip valve control","Validate savings"],'
			'"agent_outputs":{"Research Agent":"Capacitive sensors resist corrosion better than resistive probes."},'
			'"decision_factors":["Water efficiency","BOM cost"],"assumptions":["2G/LoRa coverage available"],'
			'"confidence":91,"final_output":"Solar ESP32 drip pilot validated."}'
		)
		report_json = (
			'{"title":"Smart Irrigation Pilot","summary":"Low-cost solar drip controller",'
			'"recommendation":"Deploy ESP32 + capacitive moisture nodes with solar trickle charging.",'
			'"implementation_steps":["Bench test sensors","Install 1-plot pilot"],'
			'"cost_estimate":"$180-$320 per plot","risks":["Sensor drift over monsoon season"]}'
		)
		with patch("services.orchestration_service.available_providers", return_value=[("gemini", object())]):
			with patch(
				"services.orchestration_service.complete_with_fallback",
				side_effect=[
					ModelResponse(model="gemini-2.5-flash", provider="gemini", content=council_json),
					ModelResponse(model="gemini-2.5-flash", provider="gemini", content=council_json),
					ModelResponse(model="gemini-2.5-flash", provider="gemini", content=report_json),
				],
			):
				exec_res = execute_orchestration(
					OrchestrationRequest(problem="I want to develop a low-cost smart irrigation system for small farmers.")
				)
				self.assertEqual(exec_res.confidence, 91)
				self.assertIn("Capacitive sensors", exec_res.agents[0].output)
				report_res = generate_solution_report(
					OrchestrationRequest(problem="I want to develop a low-cost smart irrigation system for small farmers.")
				)
				self.assertEqual(report_res.title, "Smart Irrigation Pilot")
				self.assertEqual(report_res.cost_estimate, "$180-$320 per plot")


if __name__ == "__main__":
	unittest.main()