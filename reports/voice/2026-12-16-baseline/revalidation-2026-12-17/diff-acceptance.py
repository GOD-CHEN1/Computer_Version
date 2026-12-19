# -*- coding: utf-8 -*-
"""Dump acceptance-matrix routes/merges for one tree.

Usage: python diff-acceptance.py <tree> <out.json>
Cases are read from pr46_acceptance.py without importing it.
"""
import ast
import json
import sys
from pathlib import Path

tree = sys.argv[1]
out_path = sys.argv[2]
sys.path.insert(0, tree)

from conversation.service import _route, _current_risk_text  # noqa: E402
from conversation.turn_taking import merge_segments  # noqa: E402

src = Path(__file__).resolve().parent / "pr46_acceptance.py"
module = ast.parse(src.read_text(encoding="utf-8"))
cases = {}
for node in module.body:
    if isinstance(node, ast.Assign) and len(node.targets) == 1:
        target = node.targets[0]
        if isinstance(target, ast.Name) and target.id in ("ROUTE_CASES", "MERGE_CASES"):
            cases[target.id] = ast.literal_eval(node.value)

routes = {}
for row in cases["ROUTE_CASES"]:
    cid, text = row[0], row[1]
    routes[cid] = [_route(text, []), _current_risk_text(text)]

merges = {}
for row in cases["MERGE_CASES"]:
    cid, segments = row[0], row[1]
    merges[cid] = [segments, merge_segments(segments)]

Path(out_path).write_text(
    json.dumps({"routes": routes, "merges": merges}, ensure_ascii=False, indent=1),
    encoding="utf-8",
)
print(f"routes={len(routes)} merges={len(merges)} -> {out_path}")
