from pathlib import Path
import sys
import unittest

ROOT_DIR = Path(__file__).resolve().parents[2]
AGENTS_DIR = ROOT_DIR / "agents"
AI_SERVICE_DIR = ROOT_DIR / "backend" / "ai-service"
for p in (str(AGENTS_DIR), str(AI_SERVICE_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from shared.search_engine import validate_and_canonicalize_url  # noqa: E402
from tools.tool_registry import calculate  # noqa: E402


class SecurityHardeningTests(unittest.TestCase):
    def test_calculator_blocks_python_code_injection_and_exponent_dos(self):
        self.assertEqual(calculate("(2 + 3) * 4"), "20")
        self.assertEqual(calculate("-15 / 3"), "-5")

        rce_attempt = calculate("(1).__class__.__base__.__subclasses__()")
        self.assertTrue(rce_attempt.startswith("Error:"))

        import_attempt = calculate("__import__('os').system('echo pwn')")
        self.assertTrue(import_attempt.startswith("Error:"))

        dos_attempt = calculate("9 ** 999999")
        self.assertTrue(dos_attempt.startswith("Error:"))

    def test_python_url_validator_blocks_ssrf_targets(self):
        for unsafe in [
            "http://localhost:8080/health",
            "http://127.0.0.1:5432/",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]/",
            "http://10.0.0.1/",
            "http://metadata.google.internal/",
            "file:///etc/passwd",
        ]:
            self.assertIsNone(validate_and_canonicalize_url(unsafe), msg=f"Should block {unsafe}")

        valid = validate_and_canonicalize_url("https://docs.python.org/3/library/ast.html?utm_source=x")
        self.assertIsNotNone(valid)
        assert valid is not None
        self.assertEqual(valid[2], "docs.python.org")


if __name__ == "__main__":
    unittest.main()
