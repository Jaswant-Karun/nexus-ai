"""Task-specific trained ML model registry integrated with NEXUS Local Model Engine."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from local_engine.config import LocalEngineConfig
from training.preprocessing.text import (
    clean_text,
    extract_complexity_features,
    extract_quality_features,
    extract_retrieval_features,
)
from training.trainers.train_all import _template_dag, _validate_dag


class TaskModelRegistry:
    """Loads and executes NEXUS's 7 trained CPU task models without external APIs."""

    MODEL_FILES = {
        "intent_classifier": ("classifiers", "intent_classifier_v1.joblib"),
        "domain_classifier": ("classifiers", "domain_classifier_v1.joblib"),
        "complexity_classifier": ("classifiers", "complexity_classifier_v1.joblib"),
        "agent_selector": ("classifiers", "agent_selector_v1.joblib"),
        "workflow_planner": ("classifiers", "workflow_planner_v1.joblib"),
        "retrieval_ranker": ("rerankers", "retrieval_ranker_v1.joblib"),
        "quality_evaluator": ("classifiers", "quality_evaluator_v1.joblib"),
    }

    def __init__(self, config: LocalEngineConfig | None = None) -> None:
        self._config = config or LocalEngineConfig.from_env()
        self._lock = threading.RLock()
        self._loaded: dict[str, Any] = {}

    def _artifact_path(self, name: str) -> Path:
        if name not in self.MODEL_FILES:
            raise ValueError(f"Unknown specialized model '{name}'.")
        sub, fname = self.MODEL_FILES[name]
        return self._config.models_dir / sub / fname

    def load_classifier(self, name: str) -> Any:
        with self._lock:
            if name in self._loaded:
                return self._loaded[name]
            path = self._artifact_path(name)
            if not path.exists():
                raise FileNotFoundError(f"Trained model artifact missing: {path.name}")
            model = joblib.load(path)
            self._loaded[name] = model
            return model

    def unload_classifier(self, name: str) -> bool:
        with self._lock:
            return self._loaded.pop(name, None) is not None

    def get_status(self) -> dict[str, Any]:
        manifest_path = self._config.models_dir / "classifiers" / "manifest.json"
        manifest: dict[str, Any] = {}
        if manifest_path.exists():
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except Exception:
                manifest = {}

        models_meta = manifest.get("models") or {}
        items: list[dict[str, Any]] = []
        for name in self.MODEL_FILES:
            path = self._artifact_path(name)
            meta = models_meta.get(name) or {}
            items.append({
                "id": name,
                "installed": path.exists(),
                "loaded": name in self._loaded,
                "version": meta.get("version", "v1.0.0"),
                "algorithm": meta.get("algorithm", "scikit-learn"),
                "size_kb": round(path.stat().st_size / 1024.0, 2) if path.exists() else 0.0,
                "inference_latency_ms": meta.get("inference_latency_ms"),
                "metrics": meta.get("metrics") or {},
            })
        return {
            "trained_at": manifest.get("trained_at"),
            "onnx_conversion_status": manifest.get("onnx_conversion_status", "joblib"),
            "models": items,
            "datasets": manifest.get("datasets") or {},
        }

    def predict_intent(self, text: str, threshold: float = 0.14) -> dict[str, Any]:
        model = self.load_classifier("intent_classifier")
        cleaned = clean_text(text)
        t0 = time.perf_counter()
        probs = model.predict_proba([cleaned])[0]
        idx = int(np.argmax(probs))
        conf = float(probs[idx])
        label = str(model.classes_[idx]) if conf >= threshold else "unknown"
        return {
            "intent": label,
            "confidence": round(conf, 4),
            "uncertain": label == "unknown",
            "latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        }

    def predict_domain(self, text: str, threshold: float = 0.28) -> dict[str, Any]:
        bundle = self.load_classifier("domain_classifier")
        vec, clf, mlb = bundle["vectorizer"], bundle["classifier"], bundle["mlb"]
        t0 = time.perf_counter()
        probs = clf.predict_proba(vec.transform([clean_text(text)]))[0]
        pairs = sorted(
            [(str(mlb.classes_[i]), round(float(probs[i]), 4)) for i in range(len(mlb.classes_))],
            key=lambda x: x[1],
            reverse=True,
        )
        selected = [d for d, p in pairs if p >= threshold]
        if not selected:
            selected = ["unknown"]
        return {
            "domains": selected,
            "probabilities": dict(pairs[:5]),
            "latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        }

    def assess_complexity(self, text: str) -> dict[str, Any]:
        bundle = self.load_classifier("complexity_classifier")
        vec, clf = bundle["vectorizer"], bundle["classifier"]
        cleaned = clean_text(text)
        t0 = time.perf_counter()
        x = np.hstack([vec.transform([cleaned]).toarray(), extract_complexity_features([cleaned])])
        probs = clf.predict_proba(x)[0]
        idx = int(np.argmax(probs))
        return {
            "complexity": str(clf.classes_[idx]),
            "confidence": round(float(probs[idx]), 4),
            "latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        }

    def recommend_agents(self, text: str, threshold: float = 0.32) -> dict[str, Any]:
        bundle = self.load_classifier("agent_selector")
        vec, clf, mlb = bundle["vectorizer"], bundle["classifier"], bundle["mlb"]
        t0 = time.perf_counter()
        probs = clf.predict_proba(vec.transform([clean_text(text)]))[0]
        scores = {str(mlb.classes_[i]): round(float(probs[i]), 4) for i in range(len(mlb.classes_))}
        recommended = [a for a, s in sorted(scores.items(), key=lambda x: x[1], reverse=True) if s >= threshold]
        if not recommended:
            recommended = ["planner", "reasoning", "validator"]
        return {
            "agents": recommended,
            "scores": scores,
            "latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        }

    def plan_workflow(self, text: str) -> dict[str, Any]:
        model = self.load_classifier("workflow_planner")
        t0 = time.perf_counter()
        probs = model.predict_proba([clean_text(text)])[0]
        idx = int(np.argmax(probs))
        pattern = str(model.classes_[idx])
        nodes, edges = _template_dag(pattern)
        dag_valid = _validate_dag(nodes, edges)
        if not dag_valid:
            pattern = "sequential_basic"
            nodes, edges = _template_dag(pattern)
            dag_valid = _validate_dag(nodes, edges)
        return {
            "pattern": pattern,
            "confidence": round(float(probs[idx]), 4),
            "dag_valid": dag_valid,
            "nodes": nodes,
            "edges": [{"source": s, "target": d} for s, d in edges],
            "latency_ms": round((time.perf_counter() - t0) * 1000, 3),
        }

    def rank_documents(self, query: str, passages: list[str]) -> list[dict[str, Any]]:
        if not passages:
            return []
        clf = self.load_classifier("retrieval_ranker")
        feats = np.asarray([extract_retrieval_features(query, p) for p in passages], dtype=np.float32)
        probs = clf.predict_proba(feats)[:, 1]
        ranked = sorted(
            [{"index": i, "passage": passages[i], "score": round(float(probs[i]), 4)} for i in range(len(passages))],
            key=lambda x: x["score"],
            reverse=True,
        )
        return ranked

    def evaluate_quality(self, query: str, output_text: str, evidence_count: int = 0) -> dict[str, Any]:
        clf = self.load_classifier("quality_evaluator")
        feat = np.asarray([extract_quality_features(query, output_text, evidence_count)], dtype=np.float32)
        probs = clf.predict_proba(feat)[0]
        idx = int(np.argmax(probs))
        return {
            "quality": str(clf.classes_[idx]),
            "confidence": round(float(probs[idx]), 4),
            "evidence_count": evidence_count,
        }


_TASK_REG_LOCK = threading.Lock()
_TASK_REG_SINGLETON: TaskModelRegistry | None = None


def get_task_model_registry() -> TaskModelRegistry:
    global _TASK_REG_SINGLETON
    with _TASK_REG_LOCK:
        if _TASK_REG_SINGLETON is None:
            _TASK_REG_SINGLETON = TaskModelRegistry()
        return _TASK_REG_SINGLETON
