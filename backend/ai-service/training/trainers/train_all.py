"""Train and evaluate all 7 NEXUS AI specialized intelligence models on CPU."""

from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.multiclass import OneVsRestClassifier
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.preprocessing import MultiLabelBinarizer

AI_SERVICE_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = AI_SERVICE_DIR.parent.parent
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from training.datasets.nexus_datasets import (  # noqa: E402
    AGENT_CLASSES,
    DOMAIN_CLASSES,
    get_agent_selection_dataset,
    get_complexity_dataset,
    get_domain_dataset,
    get_intent_dataset,
    get_quality_dataset,
    get_retrieval_dataset,
    get_workflow_planning_dataset,
)
from training.pipelines.splitter import split_dataset  # noqa: E402
from training.preprocessing.text import (  # noqa: E402
    clean_text,
    extract_complexity_features,
    extract_quality_features,
    extract_retrieval_features,
)

SEED = 42


def _text_features() -> FeatureUnion:
    return FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), lowercase=True, sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), lowercase=True, sublinear_tf=True)),
    ])


def _measure_latency_ms(fn, samples: list[Any]) -> float:
    if not samples:
        return 0.0
    t0 = time.perf_counter()
    for s in samples:
        fn(s)
    return round(((time.perf_counter() - t0) * 1000.0) / len(samples), 3)


def _save_artifact(obj: Any, path: Path) -> float:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        backup = path.with_suffix(path.suffix + ".bak")
        backup.write_bytes(path.read_bytes())
    joblib.dump(obj, path, compress=3)
    return round(path.stat().st_size / 1024.0, 2)


def _validate_dag(nodes: list[dict[str, Any]], edges: list[tuple[str, str]]) -> bool:
    node_ids = {n["id"] for n in nodes}
    indeg = {nid: 0 for nid in node_ids}
    adj: dict[str, list[str]] = {nid: [] for nid in node_ids}
    for src, dst in edges:
        if src not in node_ids or dst not in node_ids or src == dst:
            return False
        adj[src].append(dst)
        indeg[dst] += 1
    q = [nid for nid, deg in indeg.items() if deg == 0]
    visited = 0
    while q:
        cur = q.pop(0)
        visited += 1
        for nxt in adj[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)
    return visited == len(node_ids)


def _template_dag(pattern: str) -> tuple[list[dict[str, Any]], list[tuple[str, str]]]:
    if pattern == "sequential_basic":
        nodes = [{"id": "n1", "agent": "planner"}, {"id": "n2", "agent": "reasoning"}, {"id": "n3", "agent": "validator"}]
        edges = [("n1", "n2"), ("n2", "n3")]
    elif pattern == "parallel_research_analysis":
        nodes = [
            {"id": "n1", "agent": "planner"},
            {"id": "n2", "agent": "research"},
            {"id": "n3", "agent": "analytics"},
            {"id": "n4", "agent": "recommendation"},
            {"id": "n5", "agent": "validator"},
        ]
        edges = [("n1", "n2"), ("n1", "n3"), ("n2", "n4"), ("n3", "n4"), ("n4", "n5")]
    elif pattern == "conditional_code_review":
        nodes = [
            {"id": "n1", "agent": "planner"},
            {"id": "n2", "agent": "code"},
            {"id": "n3", "agent": "critic"},
            {"id": "n4", "agent": "validator"},
        ]
        edges = [("n1", "n2"), ("n2", "n3"), ("n3", "n4")]
    elif pattern == "rag_grounded_report":
        nodes = [
            {"id": "n1", "agent": "planner"},
            {"id": "n2", "agent": "knowledge"},
            {"id": "n3", "agent": "summarizer"},
            {"id": "n4", "agent": "validator"},
            {"id": "n5", "agent": "report"},
        ]
        edges = [("n1", "n2"), ("n2", "n3"), ("n3", "n4"), ("n4", "n5")]
    else:
        nodes = [
            {"id": "n1", "agent": "planner"},
            {"id": "n2", "agent": "research"},
            {"id": "n3", "agent": "reasoning"},
            {"id": "n4", "agent": "recommendation"},
            {"id": "n5", "agent": "critic"},
            {"id": "n6", "agent": "validator"},
            {"id": "n7", "agent": "report"},
        ]
        edges = [("n1", "n2"), ("n1", "n3"), ("n2", "n4"), ("n3", "n4"), ("n4", "n5"), ("n5", "n6"), ("n6", "n7")]
    return nodes, edges


def train_and_evaluate_all(models_dir: Path | None = None) -> dict[str, Any]:
    root_models = (models_dir or (REPO_ROOT / "models")).resolve()
    clf_dir = root_models / "classifiers"
    rerank_dir = root_models / "rerankers"
    reports_dir = AI_SERVICE_DIR / "training" / "reports"
    reports_dir.mkdir(parents=True, exist_ok=True)

    started_all = time.perf_counter()
    results: dict[str, Any] = {}
    datasets_meta: dict[str, Any] = {}
    version = "v1.0.0"

    # 1. Intent Classification Model
    t0 = time.perf_counter()
    intent_data, intent_info = get_intent_dataset()
    datasets_meta["intent"] = intent_info.__dict__
    tr, va, te = split_dataset(intent_data, labels=[y for _, y in intent_data], seed=SEED)
    intent_pipe = Pipeline([
        ("tfidf", _text_features()),
        ("clf", LogisticRegression(max_iter=1000, C=6.0, random_state=SEED)),
    ])
    intent_pipe.fit([clean_text(x) for x, _ in tr + va], [y for _, y in tr + va])
    te_x = [clean_text(x) for x, _ in te]
    te_y = [y for _, y in te]
    preds = intent_pipe.predict(te_x)
    size_kb = _save_artifact(intent_pipe, clf_dir / "intent_classifier_v1.joblib")
    results["intent_classifier"] = {
        "version": version,
        "algorithm": "TfidfVectorizer(1-2gram) + LogisticRegression",
        "artifact": "classifiers/intent_classifier_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda s: intent_pipe.predict_proba([s]), te_x),
        "metrics": {
            "accuracy": round(float(accuracy_score(te_y, preds)), 4),
            "precision_macro": round(float(precision_score(te_y, preds, average="macro", zero_division=0)), 4),
            "recall_macro": round(float(recall_score(te_y, preds, average="macro", zero_division=0)), 4),
            "f1_macro": round(float(f1_score(te_y, preds, average="macro", zero_division=0)), 4),
            "confusion_matrix_size": len(confusion_matrix(te_y, preds)),
        },
        "test_samples": len(te),
    }

    # 2. Domain Classification Model (Multi-label)
    t0 = time.perf_counter()
    dom_data, dom_info = get_domain_dataset()
    datasets_meta["domain"] = dom_info.__dict__
    tr, va, te = split_dataset(dom_data, seed=SEED)
    mlb_dom = MultiLabelBinarizer(classes=DOMAIN_CLASSES)
    y_tr = mlb_dom.fit_transform([y for _, y in tr + va])
    y_te = mlb_dom.transform([y for _, y in te])
    dom_vec = _text_features()
    x_tr_dom = dom_vec.fit_transform([clean_text(x) for x, _ in tr + va])
    x_te_dom = dom_vec.transform([clean_text(x) for x, _ in te])
    dom_clf = OneVsRestClassifier(LogisticRegression(max_iter=1000, C=6.0, random_state=SEED))
    dom_clf.fit(x_tr_dom, y_tr)
    dom_probs = dom_clf.predict_proba(x_te_dom)
    dom_preds = (dom_probs >= 0.30).astype(int)
    size_kb = _save_artifact({"vectorizer": dom_vec, "classifier": dom_clf, "mlb": mlb_dom}, clf_dir / "domain_classifier_v1.joblib")
    results["domain_classifier"] = {
        "version": version,
        "algorithm": "TfidfVectorizer + OneVsRest(LogisticRegression)",
        "artifact": "classifiers/domain_classifier_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda s: dom_clf.predict_proba(dom_vec.transform([s])), [x for x, _ in te]),
        "metrics": {
            "micro_f1": round(float(f1_score(y_te, dom_preds, average="micro", zero_division=0)), 4),
            "macro_f1": round(float(f1_score(y_te, dom_preds, average="macro", zero_division=0)), 4),
            "precision_micro": round(float(precision_score(y_te, dom_preds, average="micro", zero_division=0)), 4),
            "recall_micro": round(float(recall_score(y_te, dom_preds, average="micro", zero_division=0)), 4),
        },
        "test_samples": len(te),
    }

    # 3. Complexity Assessment Model (Structural + TF-IDF)
    t0 = time.perf_counter()
    comp_data, comp_info = get_complexity_dataset()
    datasets_meta["complexity"] = comp_info.__dict__
    tr, va, te = split_dataset(comp_data, labels=[y for _, y in comp_data], seed=SEED)
    comp_vec = TfidfVectorizer(ngram_range=(1, 2), lowercase=True)
    x_tr_txt = comp_vec.fit_transform([clean_text(x) for x, _ in tr + va]).toarray()
    x_tr_num = extract_complexity_features([x for x, _ in tr + va])
    x_tr_comp = np.hstack([x_tr_txt, x_tr_num])
    x_te_txt = comp_vec.transform([clean_text(x) for x, _ in te]).toarray()
    x_te_num = extract_complexity_features([x for x, _ in te])
    x_te_comp = np.hstack([x_te_txt, x_te_num])
    comp_clf = LogisticRegression(max_iter=1000, C=2.5, random_state=SEED)
    comp_clf.fit(x_tr_comp, [y for _, y in tr + va])
    comp_preds = comp_clf.predict(x_te_comp)
    comp_y = [y for _, y in te]
    size_kb = _save_artifact({"vectorizer": comp_vec, "classifier": comp_clf}, clf_dir / "complexity_classifier_v1.joblib")
    results["complexity_classifier"] = {
        "version": version,
        "algorithm": "StructuralFeatures + TfidfVectorizer + LogisticRegression",
        "artifact": "classifiers/complexity_classifier_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(
            lambda s: comp_clf.predict_proba(np.hstack([comp_vec.transform([s]).toarray(), extract_complexity_features([s])])),
            [x for x, _ in te],
        ),
        "metrics": {
            "accuracy": round(float(accuracy_score(comp_y, comp_preds)), 4),
            "f1_macro": round(float(f1_score(comp_y, comp_preds, average="macro", zero_division=0)), 4),
        },
        "test_samples": len(te),
    }

    # 4. Agent Selection Model (Multi-label over 13 NEXUS agents)
    t0 = time.perf_counter()
    ag_data, ag_info = get_agent_selection_dataset()
    datasets_meta["agent_selection"] = ag_info.__dict__
    tr, va, te = split_dataset(ag_data, seed=SEED)
    mlb_ag = MultiLabelBinarizer(classes=AGENT_CLASSES)
    y_tr_ag = mlb_ag.fit_transform([y for _, y in tr + va])
    y_te_ag = mlb_ag.transform([y for _, y in te])
    ag_vec = _text_features()
    x_tr_ag = ag_vec.fit_transform([clean_text(x) for x, _ in tr + va])
    x_te_ag = ag_vec.transform([clean_text(x) for x, _ in te])
    ag_clf = OneVsRestClassifier(LogisticRegression(max_iter=1000, C=6.0, random_state=SEED))
    ag_clf.fit(x_tr_ag, y_tr_ag)
    ag_preds = (ag_clf.predict_proba(x_te_ag) >= 0.35).astype(int)
    size_kb = _save_artifact({"vectorizer": ag_vec, "classifier": ag_clf, "mlb": mlb_ag}, clf_dir / "agent_selector_v1.joblib")
    results["agent_selector"] = {
        "version": version,
        "algorithm": "TfidfVectorizer + OneVsRest(LogisticRegression)",
        "artifact": "classifiers/agent_selector_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda s: ag_clf.predict_proba(ag_vec.transform([s])), [x for x, _ in te]),
        "metrics": {
            "micro_f1": round(float(f1_score(y_te_ag, ag_preds, average="micro", zero_division=0)), 4),
            "macro_f1": round(float(f1_score(y_te_ag, ag_preds, average="macro", zero_division=0)), 4),
        },
        "test_samples": len(te),
    }

    # 5. Workflow Planning Model
    t0 = time.perf_counter()
    wf_data, wf_info = get_workflow_planning_dataset()
    datasets_meta["workflow_planning"] = wf_info.__dict__
    tr, va, te = split_dataset(wf_data, labels=[y for _, y in wf_data], seed=SEED)
    wf_pipe = Pipeline([
        ("tfidf", _text_features()),
        ("clf", LogisticRegression(max_iter=1000, C=5.0, random_state=SEED)),
    ])
    wf_pipe.fit([clean_text(x) for x, _ in tr + va], [y for _, y in tr + va])
    wf_preds = wf_pipe.predict([clean_text(x) for x, _ in te])
    wf_y = [y for _, y in te]
    dag_valid_rate = sum(1 for p in wf_preds if _validate_dag(*_template_dag(str(p)))) / max(1, len(wf_preds))
    size_kb = _save_artifact(wf_pipe, clf_dir / "workflow_planner_v1.joblib")
    results["workflow_planner"] = {
        "version": version,
        "algorithm": "TfidfVectorizer + LogisticRegression + Deterministic DAG Validator",
        "artifact": "classifiers/workflow_planner_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda s: wf_pipe.predict_proba([s]), [x for x, _ in te]),
        "metrics": {
            "accuracy": round(float(accuracy_score(wf_y, wf_preds)), 4),
            "f1_macro": round(float(f1_score(wf_y, wf_preds, average="macro", zero_division=0)), 4),
            "dag_validity_rate": round(float(dag_valid_rate), 4),
        },
        "test_samples": len(te),
    }

    # 6. Retrieval Relevance Model
    t0 = time.perf_counter()
    ret_data, ret_info = get_retrieval_dataset()
    datasets_meta["retrieval_relevance"] = ret_info.__dict__
    tr_r, va_r, te_r = split_dataset(ret_data, seed=SEED, group_by_key=True)
    x_tr_r = np.asarray([extract_retrieval_features(q, p) for q, p, _ in tr_r + va_r], dtype=np.float32)
    y_tr_r = [y for _, _, y in tr_r + va_r]
    x_te_r = np.asarray([extract_retrieval_features(q, p) for q, p, _ in te_r], dtype=np.float32)
    y_te_r = [y for _, _, y in te_r]
    ret_clf = LogisticRegression(max_iter=1000, random_state=SEED)
    ret_clf.fit(x_tr_r, y_tr_r)
    ret_preds = ret_clf.predict(x_te_r)
    size_kb = _save_artifact(ret_clf, rerank_dir / "retrieval_ranker_v1.joblib")
    results["retrieval_ranker"] = {
        "version": version,
        "algorithm": "BM25+OverlapFeatures + LogisticRegression",
        "artifact": "rerankers/retrieval_ranker_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda f: ret_clf.predict_proba([f]), x_te_r.tolist()),
        "metrics": {
            "accuracy": round(float(accuracy_score(y_te_r, ret_preds)), 4),
            "f1": round(float(f1_score(y_te_r, ret_preds, zero_division=0)), 4),
        },
        "test_samples": len(te_r),
    }

    # 7. Output Quality Evaluation Model
    t0 = time.perf_counter()
    q_data, q_info = get_quality_dataset()
    datasets_meta["output_quality"] = q_info.__dict__
    tr_q, va_q, te_q = split_dataset(q_data, seed=SEED, group_by_key=True)
    x_tr_q = np.asarray([extract_quality_features(q, o, e) for q, o, e, _ in tr_q + va_q], dtype=np.float32)
    y_tr_q = [y for _, _, _, y in tr_q + va_q]
    x_te_q = np.asarray([extract_quality_features(q, o, e) for q, o, e, _ in te_q], dtype=np.float32)
    y_te_q = [y for _, _, _, y in te_q]
    qual_clf = LogisticRegression(max_iter=1000, random_state=SEED)
    qual_clf.fit(x_tr_q, y_tr_q)
    qual_preds = qual_clf.predict(x_te_q)
    size_kb = _save_artifact(qual_clf, clf_dir / "quality_evaluator_v1.joblib")
    results["quality_evaluator"] = {
        "version": version,
        "algorithm": "DeterministicEvidenceFeatures + LogisticRegression",
        "artifact": "classifiers/quality_evaluator_v1.joblib",
        "size_kb": size_kb,
        "training_ms": round((time.perf_counter() - t0) * 1000, 2),
        "inference_latency_ms": _measure_latency_ms(lambda f: qual_clf.predict_proba([f]), x_te_q.tolist()),
        "metrics": {
            "accuracy": round(float(accuracy_score(y_te_q, qual_preds)), 4),
            "f1_macro": round(float(f1_score(y_te_q, qual_preds, average="macro", zero_division=0)), 4),
        },
        "test_samples": len(te_q),
    }

    report = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "seed": SEED,
        "total_training_ms": round((time.perf_counter() - started_all) * 1000, 2),
        "onnx_conversion_status": "not_converted (skl2onnx not installed; joblib CPU artifacts active)",
        "datasets": datasets_meta,
        "models": results,
    }
    (reports_dir / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    clf_dir.mkdir(parents=True, exist_ok=True)
    (clf_dir / "manifest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    out = train_and_evaluate_all()
    print(json.dumps(out, indent=2))
