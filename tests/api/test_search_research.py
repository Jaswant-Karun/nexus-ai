from __future__ import annotations

import importlib
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from _isolation import AGENTS_ROOT, activate_service_root

ROOT_DIR = Path(__file__).resolve().parents[2]
AI_SVC_TOOL_PATH = ROOT_DIR / "backend" / "ai-service" / "tools" / "tool_registry.py"


class SearchAndResearchEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self._restore = activate_service_root(AGENTS_ROOT)
        from shared import search_engine

        self.se = search_engine
        self.se.unregister_search_provider("mock_primary")
        self.se.unregister_search_provider("mock_fallback")
        self.se.unregister_search_provider("mock_timeout")

    def tearDown(self) -> None:
        self.se.unregister_search_provider("mock_primary")
        self.se.unregister_search_provider("mock_fallback")
        self.se.unregister_search_provider("mock_timeout")
        self._restore()

    def test_validation_url_sanitization_dedup_and_missing_metadata(self) -> None:
        with self.assertRaises(self.se.SearchValidationError):
            self.se.execute_external_search({"query": "a"})

        def mock_provider(req, timeout_s):
            return [
                # Invalid / unsafe URLs must be rejected
                {"title": "Bad hash link", "url": "#", "snippet": "Invalid stub"},
                {"title": "XSS scheme", "url": "javascript:alert(1)", "snippet": "Unsafe"},
                {"title": "Relative URL", "url": "/local/only", "snippet": "No host"},
                # Valid + tracking-param duplicate (same canonical URL after stripping www & utm_*)
                {
                    "title": "Drip Irrigation Low Cost Telemetry Guide",
                    "url": "https://www.fao.org/irrigation/drip-guide/?utm_source=test",
                    "snippet": "Gravity-fed drip kits reduce smallholder water consumption by 40 percent.",
                    "published_at": "2025-09-12",
                    "score": 0.92,
                },
                {
                    "title": "Drip Irrigation Low Cost Telemetry Guide",
                    "url": "https://fao.org/irrigation/drip-guide",
                    "snippet": "Duplicate tracking link entry.",
                    "score": 0.80,
                },
                # Valid entry with intentionally missing publication date -> published_at stays None
                {
                    "title": "Solar Soil Moisture Controller Specs",
                    "url": "https://agritech.example.org/solar-controller",
                    "snippet": "ESP32 capacitive probes operate below 40mW average draw.",
                    "published_at": "unknown",
                    "score": 0.88,
                },
            ]

        self.se.register_search_provider("mock_primary", mock_provider)
        resp = self.se.execute_external_search(
            self.se.ExternalSearchRequest(query="drip irrigation telemetry", provider="mock_primary", top_k=6)
        )

        self.assertEqual(resp.provider_status, "ok")
        self.assertEqual(resp.invalid_urls_rejected, 3)
        self.assertEqual(resp.duplicates_removed, 1)
        self.assertEqual(len(resp.results), 2)

        first = resp.results[0]
        self.assertEqual(first.domain, "fao.org")
        self.assertEqual(first.published_at, "2025-09-12")
        self.assertEqual(first.citation_index, 1)

        second = resp.results[1]
        self.assertEqual(second.domain, "agritech.example.org")
        self.assertIsNone(second.published_at)
        self.assertIn("published_at", second.metadata_missing)
        self.assertEqual(len(resp.evidence), 2)

    def test_timeout_and_unavailable_fallback_behavior(self) -> None:
        def timeout_provider(req, timeout_s):
            raise httpx.ReadTimeout("upstream timed out")

        def healthy_fallback(req, timeout_s):
            return [
                {
                    "title": "Benchmark Irrigation Study",
                    "url": "https://research.example.edu/study",
                    "snippet": "Empirical sensor comparison shows capacitive probes resist corrosion.",
                    "published_at": "2026-01-20",
                    "score": 0.9,
                }
            ]

        self.se.register_search_provider("mock_timeout", timeout_provider)
        self.se.register_search_provider("mock_fallback", healthy_fallback)

        with patch.dict("os.environ", {"SEARCH_FALLBACK_PROVIDERS": "mock_timeout,mock_fallback"}):
            # Explicitly requesting failing provider reports timeout cleanly without fabricating
            fail_resp = self.se.execute_external_search(
                self.se.ExternalSearchRequest(query="irrigation benchmark", provider="mock_timeout")
            )
            self.assertEqual(fail_resp.provider_status, "timeout")
            self.assertEqual(fail_resp.results, [])

        # Automatic fallback chain recovers cleanly
        def auto_timeout(req, timeout_s):
            raise httpx.ReadTimeout("slow")

        self.se.unregister_search_provider("mock_timeout")
        self.se.register_search_provider("mock_timeout", auto_timeout)
        with patch.dict("os.environ", {"SEARCH_PROVIDER": "mock_timeout", "SEARCH_FALLBACK_PROVIDERS": "mock_fallback"}):
            ok_resp = self.se.execute_external_search(
                self.se.ExternalSearchRequest(query="irrigation benchmark", provider="auto")
            )
            self.assertEqual(ok_resp.provider_status, "ok")
            self.assertEqual(ok_resp.provider_used, "mock_fallback")
            self.assertEqual(ok_resp.attempts[0].status, "timeout")
            self.assertEqual(len(ok_resp.results), 1)

    def test_tool_registry_no_longer_returns_hash_stub(self) -> None:
        import importlib.util

        spec = importlib.util.spec_from_file_location("ai_svc_tool_registry", str(AI_SVC_TOOL_PATH))
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        sys.modules["ai_svc_tool_registry"] = mod
        try:
            spec.loader.exec_module(mod)
            web_search = mod.web_search
        finally:
            sys.modules.pop("ai_svc_tool_registry", None)

        with patch.dict(
            "os.environ",
            {
                "SEARCH_PROVIDER": "auto",
                "SEARCH_FALLBACK_PROVIDERS": "tavily",
                "TAVILY_API_KEY": "",
                "SERPER_API_KEY": "",
                "BRAVE_SEARCH_API_KEY": "",
                "SEARXNG_URL": "",
            },
        ):
            res = web_search("smart agriculture telemetry")
            self.assertEqual(len(res), 1)
            self.assertNotEqual(res[0].get("url"), "#")
            self.assertEqual(res[0].get("provider_status"), "unconfigured")

    def test_research_agent_citation_traceability_and_sections(self) -> None:
        research_mod = importlib.import_module("research-agent.agent")
        agent = research_mod.create_agent()

        mock_llm_payload = json.dumps(
            {
                "summary": "Gravity drip reduces water use [1]. Out-of-range citation [99] must be dropped.",
                "retrieved_facts": [
                    {"statement": "Gravity drip reduces water use by 40%.", "citations": [1]},
                    {"statement": "Unsupported hallucinated link only.", "citations": [99]},
                ],
                "assumptions": ["Local soil salinity not measured."],
                "model_analysis": "Analytical trade-off: prioritize capacitive probes over resistive probes.",
                "follow_ups": ["What solar panel wattage fits regional cloud cover?"],
            }
        )

        class _FakeResp:
            content = mock_llm_payload
            total_tokens = 180
            model = "mock-research-model"
            provider = "mock"
            cost_usd = 0.0

        with patch.object(agent, "llm_chat", return_value=_FakeResp()):
            out = agent.research(
                "low-cost drip irrigation",
                sources=[
                    {
                        "title": "FAO Smallholder Drip Brief",
                        "url": "https://fao.org/drip",
                        "content": "Gravity-fed drip kits reduce smallholder water consumption by 40%.",
                        "published_at": "2025-05-01",
                    }
                ],
                use_external=False,
            )

        self.assertEqual(out["source_count"], 1)
        self.assertEqual(out["citations"][0]["domain"], "fao.org")
        self.assertEqual(out["retrieved_facts"][0]["citations"], [1])
        # Citation [99] does not exist, so traceability guard strips it
        self.assertEqual(out["retrieved_facts"][1]["citations"], [])
        self.assertIn("capacitive probes", out["model_analysis"])
        self.assertGreaterEqual(len(out["assumptions"]), 1)


if __name__ == "__main__":
    unittest.main()
