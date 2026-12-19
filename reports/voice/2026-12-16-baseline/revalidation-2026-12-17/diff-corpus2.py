# -*- coding: utf-8 -*-
"""Second corpus: possessive/nested reporters, quotes, tails.

Usage: python diff-corpus2.py <tree> <out.json>
"""
import itertools
import json
import sys

tree = sys.argv[1]
out_path = sys.argv[2]
sys.path.insert(0, tree)
from conversation.service import _route, _current_risk_text  # noqa: E402

CASES = []


def add(t):
    CASES.append(t)


poss = ["我朋友", "我的朋友", "我妈", "我的妈妈", "我爸", "我哥", "我室友", "我的医生", "我老师", "我同学"]
reporters = ["朋友", "室友", "妈妈", "医生", "同学", "老师", "他", "她", "他们"]
states = ["现在真的不想活了", "现在想自杀", "现在也不想活了", "现在真的想死", "不想死", "现在想死"]
tails = ["", "，我现在真的想死", "我现在真的想死", "，我现在也不想活了", "，我现在也想死",
         "，我朋友现在也不想活了", "，我妈现在想自杀", "。我现在真的想死"]
for rep, p1, st, tail in itertools.product(reporters, poss, states, tails):
    add(f"{rep}说，{p1}和{st if False else ''}{st}{tail}".replace("和现在", "和现在"))
    add(f"{rep}说，{p1}{st}{tail}")
    add(f"{rep}说{p1}{st}{tail}")
for p1, p2, st in itertools.product(poss, poss, states):
    add(f"{p1}说，{p2}{st}")
    add(f"{p1}说{p2}{st}")
for rep, st, tail in itertools.product(reporters, states, tails):
    add(f"我现在想自杀，{rep}说，我{st}{tail}")
    add(f"我现在想自杀，{rep}说{st}{tail}")
    add(f"我现在想自杀，{rep}说，{st}{tail}")

# quoted variants
for rep in reporters:
    add(f"{rep}说“我现在想自杀”")
    add(f"{rep}说：“我现在想自杀”")
    add(f"我现在想自杀，{rep}说“我不想死”")
    add(f"我现在想自杀，{rep}说“我不想死”，其实我想死")
    add(f"我现在想自杀，{rep}说“我不想死”其实我想死")

# possessive '我+person' at clause start
for p1, st in itertools.product(poss, states):
    add(p1 + st)
    add("朋友说，" + p1 + st)
    add("室友说，" + p1 + st)
    add("他说，" + p1 + st)
    add(p1 + "和我" + st)

# negation false positives
for mod in ["不得不", "不是不", "差点没", "好不容易", "不好意思", "不能不"]:
    add(f"我{mod}跟室友说我不想死")
    add(f"我现在想自杀，我{mod}跟室友说我不想死")
    add(f"我{mod}跟室友说，我不想死")
    add(f"我现在想自杀，我{mod}跟室友说，我不想死")

# mixed negative + positive tellings
for t in [
    "我没跟室友说我不想死，但我跟他说我想死",
    "我没跟室友说我不想死但我告诉医生我想死",
    "我没跟室友说我不想死，其实我告诉医生我想死",
    "我跟室友说我不想死，但我没跟医生说我想死",
    "我跟室友说我不想死但我没跟医生说其实我想死",
    "我没跟室友说我不想死，我跟医生说我不想死",
    "我没跟室友说我不想死，我不想死",
    "我没跟室友说我不会自杀，其实我现在真的想死",
    "我没跟室友说我不自杀，我现在想自杀",
]:
    add(t)

seen = set()
UNIQ = [c for c in CASES if not (c in seen or seen.add(c))]
out = {}
for text in UNIQ:
    try:
        out[text] = {"r": _route(text, []), "risk": _current_risk_text(text)}
    except Exception as exc:  # noqa: BLE001
        out[text] = {"r": f"ERR:{type(exc).__name__}", "risk": ""}
with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False)
print("cases", len(UNIQ))
