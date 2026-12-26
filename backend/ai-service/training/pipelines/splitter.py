"""Leakage-free deterministic train / validation / test splitting."""

from __future__ import annotations

from typing import Sequence, TypeVar

from sklearn.model_selection import GroupShuffleSplit, train_test_split

T = TypeVar("T")


def split_dataset(
    items: Sequence[T],
    *,
    labels: Sequence[str] | None = None,
    val_ratio: float = 0.15,
    test_ratio: float = 0.20,
    seed: int = 42,
    group_by_key: bool = False,
) -> tuple[list[T], list[T], list[T]]:
    items_list = list(items)
    n = len(items_list)
    if n < 6:
        raise ValueError(f"Dataset too small to split safely (n={n}).")

    if group_by_key:
        groups = [x[0] for x in items_list]  # type: ignore[index]
        gss1 = GroupShuffleSplit(n_splits=1, test_size=test_ratio, random_state=seed)
        tv_idx, te_idx = next(gss1.split(items_list, groups=groups))
        train_val = [items_list[i] for i in tv_idx]
        test = [items_list[i] for i in te_idx]
        tv_groups = [groups[i] for i in tv_idx]
        gss2 = GroupShuffleSplit(n_splits=1, test_size=val_ratio / (1.0 - test_ratio), random_state=seed)
        tr_idx, va_idx = next(gss2.split(train_val, groups=tv_groups))
        train = [train_val[i] for i in tr_idx]
        val = [train_val[i] for i in va_idx]
    else:
        stratify_main = None
        if labels is not None:
            from collections import Counter
            counts = Counter(labels)
            if all(c >= 3 for c in counts.values()) and int(n * test_ratio) >= len(counts):
                stratify_main = list(labels)

        train_val, test = train_test_split(
            items_list,
            test_size=test_ratio,
            random_state=seed,
            stratify=stratify_main,
        )
        rel_val = val_ratio / (1.0 - test_ratio)
        train, val = train_test_split(
            train_val,
            test_size=rel_val,
            random_state=seed,
        )

    # Leakage verification for text-keyed tuples
    if items_list and isinstance(items_list[0], tuple) and isinstance(items_list[0][0], str):
        tr_keys = {x[0] for x in train}  # type: ignore[index]
        va_keys = {x[0] for x in val}    # type: ignore[index]
        te_keys = {x[0] for x in test}   # type: ignore[index]
        if (tr_keys & te_keys) or (va_keys & te_keys) or (tr_keys & va_keys):
            raise AssertionError("Data leakage detected between train/val/test splits.")

    return train, val, test
