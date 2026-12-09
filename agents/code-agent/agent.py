"""NEXUS AI — Code Agent (code generation, review, debugging, refactoring, test generation)."""

from __future__ import annotations

import os
import re
import sys
from typing import Any

from pydantic import BaseModel

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Code Agent — a senior software engineer.
Write clean, type-annotated, documented production code with explicit error handling.
Support Python, TypeScript, Go, SQL, Dart, and Bash. Follow SOLID principles and avoid placeholders."""


class CodeOutput(BaseModel):
    agent: str = "code-agent"
    language: str
    code: str
    full_response: str
    tokens_used: int = 0
    model: str = "auto"


class CodeAgent(BaseSpecializedAgent):
    agent_type = "code"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("code")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        lang = str(req.data.get("language", "python"))
        action = str(req.data.get("action", "generate")).lower()
        if action == "review":
            return self.review(req.task, language=lang)
        if action == "debug":
            return self.debug(req.task, error=str(req.data.get("error", "")), language=lang)
        if action == "refactor":
            return self.refactor(req.task, goal=str(req.data.get("goal", "readability")))
        if action == "tests":
            return self.write_tests(req.task, framework=str(req.data.get("framework", "pytest")))
        return self.generate(req.task, language=lang, context=req.context)

    def _call(self, prompt: str, sys_override: str | None = None) -> tuple[str, int, str]:
        msgs: list[dict[str, str]] = [{"role": "system", "content": sys_override or SYSTEM}]
        msgs.extend(self.history[-8:])
        msgs.append({"role": "user", "content": prompt})
        resp = self.llm_chat(msgs)
        self.history.extend([
            {"role": "user", "content": prompt},
            {"role": "assistant", "content": resp.content},
        ])
        return resp.content, resp.total_tokens, resp.model

    def generate(self, spec: str, language: str = "python", context: str = "") -> dict[str, Any]:
        self._log("tool.code_extractor", f"Generating {language} implementation")
        ctx_line = f"\nContext:\n{context}\n" if context else ""
        ans, tok, model = self._call(
            f"Write production {language} code for:\n{spec}{ctx_line}\nInclude type annotations, error handling, and concise docstrings."
        )
        out = CodeOutput(
            language=language,
            code=self._extract(ans, language),
            full_response=ans,
            tokens_used=tok,
            model=model,
        )
        return out.model_dump()

    def review(self, code: str, language: str = "python") -> dict[str, Any]:
        ans, tok, model = self._call(
            f"Review this {language} code. Score correctness, security, performance, and readability (1-10 each) and list concrete fixes.\n```{language}\n{code}\n```"
        )
        return {"agent": "code-agent", "language": language, "review": ans, "tokens_used": tok, "model": model}

    def debug(self, code: str, error: str, language: str = "python") -> dict[str, Any]:
        ans, tok, model = self._call(
            f"Debug this {language} code. Error: {error}\n```{language}\n{code}\n```\nIdentify root cause and return fixed code."
        )
        return {"agent": "code-agent", "language": language, "debug": ans, "code": self._extract(ans, language), "tokens_used": tok, "model": model}

    def refactor(self, code: str, goal: str = "readability") -> dict[str, Any]:
        ans, tok, model = self._call(f"Refactor for {goal} while preserving exact behavior:\n{code}")
        return {"agent": "code-agent", "refactored": ans, "tokens_used": tok, "model": model}

    def write_tests(self, code: str, framework: str = "pytest") -> dict[str, Any]:
        self._log("tool.test_scaffolder", f"Generating {framework} unit tests")
        ans, tok, model = self._call(f"Write comprehensive {framework} tests (happy path, edge cases, errors):\n{code}")
        return {"agent": "code-agent", "tests": ans, "tokens_used": tok, "model": model}

    @staticmethod
    def _extract(text: str, lang: str) -> str:
        m = re.search(rf"```{re.escape(lang)}\s*\n(.*?)```", text, re.DOTALL | re.IGNORECASE)
        if m:
            return m.group(1).strip()
        generic = re.search(r"```[a-zA-Z0-9_-]*\s*\n(.*?)```", text, re.DOTALL)
        return generic.group(1).strip() if generic else text.strip()


def create_agent(spec: AgentSpec | None = None) -> CodeAgent:
    return CodeAgent(spec=spec)


def run(task: str, language: str = "python") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=task, data={"language": language}))
    return res.data if res.success else {"agent": "code-agent", "language": language, "code": "", "full_response": "", "error": res.error, "tokens_used": res.tokens_used}
