"""
NEXUS AI Service — Tool Registry
Manages callable tools available to AI agents: search, code execution,
file read/write, API calls, database queries, and custom tools.
"""

from __future__ import annotations

import ast
import inspect
import operator
from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class ToolSpec:
    name:        str
    description: str
    fn:          Callable
    parameters:  dict[str, Any] = field(default_factory=dict)
    category:    str = "general"   # search | code | file | api | db | general


class ToolRegistry:
    """Central registry of AI agent tools with OpenAI function-calling schema."""

    def __init__(self):
        self._tools: dict[str, ToolSpec] = {}

    def register(self, name: str, description: str,
                 fn: Callable, parameters: dict | None = None,
                 category: str = "general") -> None:
        self._tools[name] = ToolSpec(
            name=name, description=description, fn=fn,
            parameters=parameters or {}, category=category,
        )

    def get(self, name: str) -> ToolSpec | None:
        return self._tools.get(name)

    def call(self, name: str, **kwargs) -> Any:
        spec = self.get(name)
        if not spec:
            raise ValueError(f"Tool '{name}' not registered")
        return spec.fn(**kwargs)

    def to_openai_schema(self) -> list[dict]:
        """Return OpenAI function-calling schema for all tools."""
        return [
            {
                "type": "function",
                "function": {
                    "name":        t.name,
                    "description": t.description,
                    "parameters":  t.parameters,
                },
            }
            for t in self._tools.values()
        ]

    def list_tools(self, category: str | None = None) -> list[dict]:
        tools = self._tools.values()
        if category:
            tools = [t for t in tools if t.category == category]  # type: ignore[assignment]
        return [{"name": t.name, "description": t.description,
                 "category": t.category} for t in tools]


# ── Default global registry ────────────────────────────────────────────────────
registry = ToolRegistry()


# ── Built-in tools ─────────────────────────────────────────────────────────────
def web_search(query: str, top_k: int = 5) -> list[dict]:
    """Execute configured external web search provider without fabricating URLs."""
    import sys
    from pathlib import Path

    agents_dir = Path(__file__).resolve().parents[3] / "agents"
    if str(agents_dir) not in sys.path:
        sys.path.insert(0, str(agents_dir))

    from shared.search_engine import ExternalSearchRequest, execute_external_search

    resp = execute_external_search(ExternalSearchRequest(query=query, top_k=min(max(top_k, 1), 25)))
    if resp.results:
        return [
            {
                "title": r.title,
                "snippet": r.snippet,
                "url": r.url,
                "domain": r.domain,
                "published_at": r.published_at,
                "provider": r.provider,
                "relevance_score": r.relevance_score,
            }
            for r in resp.results
        ]
    return [
        {
            "provider_status": resp.provider_status,
            "error": resp.error or "No external search results returned.",
        }
    ]


_SAFE_BINOPS: dict[type, Callable[[float, float], float]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}
_SAFE_UNARYOPS: dict[type, Callable[[float], float]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _eval_math_ast(node: ast.AST, depth: int = 0) -> float:
    if depth > 16:
        raise ValueError("Expression nesting depth exceeded")
    if isinstance(node, ast.Expression):
        return _eval_math_ast(node.body, depth + 1)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return float(node.value)
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_UNARYOPS:
        return _SAFE_UNARYOPS[type(node.op)](_eval_math_ast(node.operand, depth + 1))
    if isinstance(node, ast.BinOp):
        left = _eval_math_ast(node.left, depth + 1)
        right = _eval_math_ast(node.right, depth + 1)
        if isinstance(node.op, ast.Pow):
            if abs(right) > 1000 or abs(left) > 1e9:
                raise ValueError("Exponent bounds exceeded")
            return float(left**right)
        fn = _SAFE_BINOPS.get(type(node.op))
        if fn is None:
            raise ValueError(f"Unsupported operator: {type(node.op).__name__}")
        return float(fn(left, right))
    raise ValueError(f"Disallowed expression node: {type(node).__name__}")


def calculate(expression: str) -> str:
    """Safely evaluate a pure arithmetic expression using AST whitelisting (no eval RCE)."""
    expr = (expression or "").strip()
    if not expr or len(expr) > 256:
        return "Error: Expression must be between 1 and 256 characters."
    try:
        tree = ast.parse(expr, mode="eval")
        val = _eval_math_ast(tree)
        if val.is_integer():
            return str(int(val))
        return str(val)
    except Exception as e:
        return f"Error: {e}"


def get_current_datetime() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


registry.register("web_search",          "Search the web for information",
                   web_search,           category="search",
                   parameters={"type": "object",
                                "properties": {"query": {"type": "string"},
                                               "top_k": {"type": "integer"}},
                                "required": ["query"]})

registry.register("calculate",           "Evaluate a mathematical expression",
                   calculate,            category="general",
                   parameters={"type": "object",
                                "properties": {"expression": {"type": "string"}},
                                "required": ["expression"]})

registry.register("get_current_datetime", "Get the current UTC datetime",
                   get_current_datetime,  category="general",
                   parameters={"type": "object", "properties": {}})
