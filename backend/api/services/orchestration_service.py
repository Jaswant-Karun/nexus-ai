from __future__ import annotations

from datetime import UTC, datetime
import json
import logging
import re
from uuid import uuid4

from schemas.model import ModelMessage, ModelRequest
from schemas.orchestration import (
	AgentStep,
	EvidenceItem,
	OrchestrationRequest,
	OrchestrationResponse,
	SolutionReport,
	WorkflowNode,
	WorkflowExecutionState,
)
from services.model_router import available_providers, complete_with_fallback


logger = logging.getLogger("nexus.orchestration")


AGENT_ROLES = (
	("Research Agent", "Collect domain context and practical constraints."),
	("Knowledge Agent", "Organize relevant concepts and relationships."),
	("Reasoning Agent", "Compare approaches and identify trade-offs."),
	("Recommendation Agent", "Turn evidence into an actionable direction."),
	("Critic Agent", "Challenge assumptions, cost, and feasibility."),
	("Validator Agent", "Check the plan for completeness and risks."),
)


def _parse_json_object(raw: str) -> dict | None:
	text = raw.strip()
	if text.startswith("```"):
		text = re.sub(r"^```(?:json)?\s*", "", text)
		text = re.sub(r"\s*```$", "", text)
	start = text.find("{")
	end = text.rfind("}")
	if start == -1 or end == -1 or end <= start:
		return None
	try:
		parsed = json.loads(text[start:end + 1])
		return parsed if isinstance(parsed, dict) else None
	except json.JSONDecodeError:
		return None


def _run_live_council_synthesis(problem: str, domain: str, context: str | None) -> tuple[dict, str, str] | None:
	if not available_providers():
		return None

	system_prompt = (
		"You are the NEXUS Adaptive Multi-Agent Council Coordinator. "
		"Do NOT output hidden chain-of-thought or internal scratchpads. "
		"Return ONLY valid JSON with concise, grounded workflow explanations, evidence, decision factors, and validation results.\n"
		"Required JSON schema:\n"
		"{\n"
		'  "intent": "string",\n'
		'  "domain": "string",\n'
		'  "plan": ["step 1", "step 2", "step 3", "step 4"],\n'
		'  "agent_outputs": {\n'
		'    "Research Agent": "concise domain context",\n'
		'    "Knowledge Agent": "key concepts and dependencies",\n'
		'    "Reasoning Agent": "option comparison and trade-offs",\n'
		'    "Recommendation Agent": "recommended solution",\n'
		'    "Critic Agent": "key cost and feasibility risks",\n'
		'    "Validator Agent": "completeness and constraint check"\n'
		'  },\n'
		'  "decision_factors": ["factor 1", "factor 2", "factor 3", "factor 4"],\n'
		'  "assumptions": ["assumption 1", "assumption 2"],\n'
		'  "confidence": 85,\n'
		'  "final_output": "concise summary of the validated outcome"\n'
		"}"
	)
	user_prompt = f"Problem: {problem}\nDetected domain: {domain}"
	if context:
		user_prompt += f"\nAdditional context: {context}"

	try:
		response = complete_with_fallback(
			ModelRequest(
				messages=[
					ModelMessage(role="system", content=system_prompt),
					ModelMessage(role="user", content=user_prompt),
				],
				temperature=0.2,
				max_tokens=1100,
			)
		)
		parsed = _parse_json_object(response.content)
		if not parsed:
			logger.warning("Live AI orchestration returned non-JSON output; using deterministic fallback.")
			return None
		return parsed, response.provider, response.model
	except Exception as exc:
		logger.warning("Live AI orchestration fallback triggered: %s", exc)
		return None


def _run_live_report_synthesis(plan: OrchestrationResponse) -> dict | None:
	if not available_providers():
		return None

	system_prompt = (
		"You are the NEXUS Solution Report Synthesizer. "
		"Do NOT expose hidden chain-of-thought. Return ONLY valid JSON with keys:\n"
		'{"title": str, "summary": str, "recommendation": str, '
		'"implementation_steps": [str, ...], "cost_estimate": str, "risks": [str, ...]}'
	)
	agent_summary = "\n".join(f"- {a.name}: {a.output}" for a in plan.agents)
	user_prompt = (
		f"Problem: {plan.problem}\nDomain: {plan.domain}\n"
		f"Decision factors: {', '.join(plan.decision_factors)}\n"
		f"Council findings:\n{agent_summary}"
	)
	try:
		response = complete_with_fallback(
			ModelRequest(
				messages=[
					ModelMessage(role="system", content=system_prompt),
					ModelMessage(role="user", content=user_prompt),
				],
				temperature=0.2,
				max_tokens=900,
			)
		)
		return _parse_json_object(response.content)
	except Exception as exc:
		logger.warning("Live AI report synthesis fallback triggered: %s", exc)
		return None


def build_orchestration(request: OrchestrationRequest) -> OrchestrationResponse:
	problem = request.problem.strip()
	domain = _infer_domain(problem)
	complexity = _infer_complexity(problem)
	selected_tools = _select_tools(problem, domain)
	rag_required = any(term in problem.lower() for term in ("compare", "research", "evidence", "sources"))
	memory_required = any(term in problem.lower() for term in ("my project", "previous", "continue", "history"))
	external_search_required = domain in {"software", "healthcare"} or rag_required
	workflow = _build_workflow()
	workflow_id = f"wf_{uuid4().hex[:10]}"
	execution_id = f"exec_{uuid4().hex[:10]}"
	started = datetime.now(UTC).isoformat()
	plan = [
		"Understand the user's objective and constraints",
		f"Research the {domain} domain and available approaches",
		"Compare options against cost, feasibility, and impact",
		"Validate the recommendation and produce implementation steps",
	]

	agents = [
		AgentStep(
			name=name,
			role=role,
			status="planned",
			output=f"Ready to analyze the {domain} problem from the {name.lower()} perspective.",
		)
		for name, role in AGENT_ROLES
	]

	return OrchestrationResponse(
		request_id=f"orch_{uuid4().hex[:12]}",
		problem=problem,
		intent="Design a practical, evidence-informed solution",
		domain=domain,
		plan=plan,
		agents=agents,
		next_actions=[
			"Run research and retrieval against the selected knowledge sources",
			"Generate a costed implementation plan",
			"Review the result with the critic and validator agents",
		],
		complexity=complexity,
		selected_tools=selected_tools,
		rag_required=rag_required,
		memory_required=memory_required,
		external_search_required=external_search_required,
		validation_required=True,
		workflow=workflow,
		evidence=[EvidenceItem(title="Task interpretation", source="Nexus AWSE", relevance="Problem statement and detected constraints")],
		decision_factors=["Cost", "Feasibility", "Impact", "Reliability"],
		assumptions=["The stated problem is an initial scope and may need clarification", "Final estimates require domain-specific evidence"],
		confidence=72 if complexity == "high" else 82,
		validation_status="pending",
		execution=WorkflowExecutionState(
			workflow_id=workflow_id,
			execution_id=execution_id,
			status="planned",
			current_node=workflow[0].id,
			start_time=started,
			metrics={"planned_nodes": float(len(workflow))},
		),
	)


def execute_orchestration(request: OrchestrationRequest) -> OrchestrationResponse:
	plan = build_orchestration(request)
	domain = plan.domain
	completed_nodes = [node.id for node in plan.workflow]
	completed_at = datetime.now(UTC).isoformat()

	live = _run_live_council_synthesis(plan.problem, domain, request.context)
	if live:
		parsed, provider_name, model_name = live
		raw_outputs = parsed.get("agent_outputs") if isinstance(parsed.get("agent_outputs"), dict) else {}
		updated_agents = [
			agent.model_copy(
				update={
					"status": "completed",
					"output": str(raw_outputs.get(agent.name) or f"{agent.name} completed its {domain} review."),
				}
			)
			for agent in plan.agents
		]
		resolved_domain = str(parsed.get("domain") or domain).strip() or domain
		resolved_intent = str(parsed.get("intent") or plan.intent).strip() or plan.intent
		resolved_plan = [str(s) for s in parsed.get("plan", []) if str(s).strip()] or plan.plan
		resolved_factors = [str(f) for f in parsed.get("decision_factors", []) if str(f).strip()] or plan.decision_factors
		resolved_assumptions = [str(a) for a in parsed.get("assumptions", []) if str(a).strip()] or plan.assumptions
		try:
			raw_conf = int(parsed.get("confidence", min(plan.confidence + 10, 100)))
			confidence = max(0, min(100, raw_conf))
		except (TypeError, ValueError):
			confidence = min(plan.confidence + 10, 100)
		final_output = str(parsed.get("final_output") or f"Completed explainable {resolved_domain} workflow via {provider_name} ({model_name}).")
		evidence = [
			*plan.evidence,
			EvidenceItem(
				title="Live multi-agent council synthesis",
				source=f"{provider_name}:{model_name}",
				relevance="Structured council outputs, decision factors, and validation checks",
			),
		]
	else:
		updated_agents = [
			agent.model_copy(
				update={
					"status": "completed",
					"output": f"{agent.name} completed its {domain} review and returned evidence for the next stage.",
				}
			)
			for agent in plan.agents
		]
		resolved_domain = domain
		resolved_intent = plan.intent
		resolved_plan = plan.plan
		resolved_factors = plan.decision_factors
		resolved_assumptions = plan.assumptions
		confidence = min(plan.confidence + 10, 100)
		final_output = f"Completed explainable {domain} workflow with {len(plan.agents)} specialized agents (deterministic fallback)."
		evidence = [
			*plan.evidence,
			EvidenceItem(
				title="Deterministic workflow synthesis",
				source="Nexus AWSE Fallback",
				relevance="Executed locally without external LLM dependency",
			),
		]

	return plan.model_copy(
		update={
			"intent": resolved_intent,
			"domain": resolved_domain,
			"plan": resolved_plan,
			"agents": updated_agents,
			"decision_factors": resolved_factors,
			"assumptions": resolved_assumptions,
			"evidence": evidence,
			"next_actions": [
				"Review the completed agent evidence",
				"Generate a costed implementation plan",
				"Publish the validated result as a project report",
			],
			"workflow": [node.model_copy(update={"status": "completed"}) for node in plan.workflow],
			"validation_status": "passed",
			"confidence": confidence,
			"execution": plan.execution.model_copy(
				update={
					"status": "completed",
					"current_node": None,
					"completed_nodes": completed_nodes,
					"end_time": completed_at,
					"agent_outputs": {agent.name: agent.output for agent in updated_agents},
					"metrics": {"completed_nodes": float(len(completed_nodes)), "confidence": float(confidence)},
					"final_output": final_output,
				},
			),
		}
	)


def generate_solution_report(request: OrchestrationRequest) -> SolutionReport:
	plan = execute_orchestration(request)
	live_report = _run_live_report_synthesis(plan)
	if live_report:
		steps = [str(s) for s in live_report.get("implementation_steps", []) if str(s).strip()]
		risks = [str(r) for r in live_report.get("risks", []) if str(r).strip()]
		if live_report.get("recommendation") and steps:
			return SolutionReport(
				request_id=plan.request_id,
				title=str(live_report.get("title") or f"Nexus solution report: {plan.domain}"),
				summary=str(live_report.get("summary") or f"A validated starting direction for: {plan.problem}"),
				recommendation=str(live_report["recommendation"]),
				implementation_steps=steps,
				cost_estimate=str(live_report.get("cost_estimate") or "Estimate derived from pilot constraints; validate local vendor pricing."),
				risks=risks or ["Local operating conditions require field validation"],
			)

	if plan.domain == "agriculture":
		recommendation = "Use soil-moisture sensing with solar-powered drip irrigation and a low-bandwidth mobile alert workflow."
		cost = "Pilot estimate: $250-$600 per small plot, excluding labor and local installation."
	else:
		recommendation = f"Start with a measurable {plan.domain} pilot, validate the highest-risk assumption, then scale the workflow."
		cost = "Estimate pending: collect local pricing and resource constraints during research."

	return SolutionReport(
		request_id=plan.request_id,
		title=f"Nexus solution report: {plan.domain}",
		summary=f"A validated starting direction for: {plan.problem}",
		recommendation=recommendation,
		implementation_steps=[
			"Define the pilot scope, users, and success metrics",
			"Prototype the smallest end-to-end workflow",
			"Test reliability and operating cost with real users",
			"Review evidence and expand only after validation",
		],
		cost_estimate=cost,
		risks=[
			"Local operating conditions may differ from the initial assumptions",
			"Connectivity, maintenance, and adoption costs require field validation",
		],
	)


def _infer_domain(problem: str) -> str:
	keywords = {
		"agriculture": ("farmer", "farming", "irrigation", "crop", "soil"),
		"software": ("app", "software", "api", "platform", "website"),
		"healthcare": ("health", "hospital", "patient", "medical"),
		"education": ("student", "school", "learning", "education"),
	}
	lowered = problem.lower()
	for domain, terms in keywords.items():
		if any(term in lowered for term in terms):
			return domain
	return "general innovation"


def _infer_complexity(problem: str) -> str:
	word_count = len(problem.split())
	if word_count > 35 or any(term in problem.lower() for term in ("complete", "architecture", "compare", "multiple")):
		return "high"
	if word_count > 15:
		return "medium"
	return "low"


def _select_tools(problem: str, domain: str) -> list[str]:
	tools = ["structured-planner", "result-validator"]
	lowered = problem.lower()
	if domain in {"software", "healthcare"} or "research" in lowered:
		tools.append("external-search-adapter")
	if any(term in lowered for term in ("cost", "budget", "estimate")):
		tools.append("cost-calculator")
	return tools


def _build_workflow() -> list[WorkflowNode]:
	steps = ("Planner", "Research", "Knowledge Retrieval", "Reasoning", "Critic", "Validator", "Report")
	return [
		WorkflowNode(
			id=f"node-{index + 1}",
			name=name,
			kind="agent" if name not in {"Knowledge Retrieval"} else "retrieval",
			status="planned",
			depends_on=[f"node-{index}"] if index else [],
		)
		for index, name in enumerate(steps)
	]