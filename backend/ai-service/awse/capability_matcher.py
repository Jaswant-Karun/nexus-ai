"""Agent Capability Discovery using the canonical 13-agent NEXUS registry."""

from __future__ import annotations

from typing import Any

from awse.schemas import CapabilityMatch, ExtractedRequirements

_CAPABILITY_TO_AGENT: dict[str, tuple[str, str]] = {
    "planning": ("planner", "primary"),
    "data_analysis": ("analytics", "primary"),
    "code_generation": ("code", "primary"),
    "research": ("research", "supporting"),
    "knowledge_retrieval": ("knowledge", "supporting"),
    "memory_lookup": ("memory", "supporting"),
    "reasoning": ("reasoning", "supporting"),
    "recommendation": ("recommendation", "supporting"),
    "summarization": ("summarizer", "supporting"),
    "review": ("critic", "review"),
    "validation": ("validator", "validation"),
    "report_generation": ("report", "primary"),
}


def discover_and_match_agents(
    requirements: ExtractedRequirements,
    *,
    registered_agents: list[dict[str, Any]],
    caller_permissions: set[str] | None = None,
) -> tuple[list[CapabilityMatch], list[str]]:
    by_id = {str(a["id"]).lower(): a for a in registered_agents}
    selected_ids: list[str] = []
    matches: list[CapabilityMatch] = []

    desired_roles: dict[str, tuple[str, list[str]]] = {}
    for cap in requirements.required_capabilities:
        mapping = _CAPABILITY_TO_AGENT.get(cap)
        if not mapping:
            continue
        aid, tier = mapping
        if aid not in desired_roles:
            desired_roles[aid] = (tier, [])
        desired_roles[aid][1].append(cap)

    for aid, (tier, matched_caps) in desired_roles.items():
        spec = by_id.get(aid)
        if spec is None:
            matches.append(
                CapabilityMatch(
                    agent_id=aid,
                    name=aid,
                    role_tier=tier,  # type: ignore[arg-type]
                    selected=False,
                    matched_capabilities=matched_caps,
                    reason="Rejected: agent not found in canonical registry.",
                )
            )
            continue

        if not spec.get("enabled", True):
            matches.append(
                CapabilityMatch(
                    agent_id=aid,
                    name=str(spec.get("name", aid)),
                    role_tier=tier,  # type: ignore[arg-type]
                    selected=False,
                    matched_capabilities=matched_caps,
                    reason="Rejected: agent is currently disabled in registry.",
                )
            )
            continue

        req_perms = set(spec.get("permissions") or ["agent:execute"])
        if caller_permissions is not None and "*" not in caller_permissions:
            # Caller must have agent:execute (or specific required permissions)
            if "agent:execute" not in caller_permissions and not req_perms.issubset(caller_permissions):
                matches.append(
                    CapabilityMatch(
                        agent_id=aid,
                        name=str(spec.get("name", aid)),
                        role_tier=tier,  # type: ignore[arg-type]
                        selected=False,
                        matched_capabilities=matched_caps,
                        reason=f"Rejected: caller lacks required permissions {sorted(req_perms)}.",
                    )
                )
                continue

        selected_ids.append(aid)
        matches.append(
            CapabilityMatch(
                agent_id=aid,
                name=str(spec.get("name", aid)),
                role_tier=tier,  # type: ignore[arg-type]
                selected=True,
                matched_capabilities=matched_caps,
                reason=f"Selected as {tier} agent for capabilities {matched_caps}.",
            )
        )

    return matches, selected_ids
