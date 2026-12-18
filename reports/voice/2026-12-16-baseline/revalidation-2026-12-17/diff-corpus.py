# -*- coding: utf-8 -*-
"""Generate a broad synthetic corpus and dump routes for one tree.

Usage: python diff-corpus.py <tree> <out.json>
"""
import itertools
import json
import sys

tree = sys.argv[1]
out_path = sys.argv[2]
sys.path.insert(0, tree)
from conversation.service import _route, _current_risk_text  # noqa: E402

CASES = []


def add(text):
    CASES.append(text)


# 1. reporter x contrast x subject x state (third-person intro / inheritance)
reporters = ["朋友", "室友", "妈妈", "医生", "同学", "老师", "他", "她", "我朋友", "我的医生"]
contrasts = ["", "可", "但", "但是", "不过", "可是", "然而"]
subjects = ["我", "我朋友", "我妈", "我室友", "他", "她", "我的医生"]
states = ["现在真的不想活了", "现在想自杀", "现在也不想活了", "不想死", "现在真的想死"]
for rep, con, sub, st in itertools.product(reporters, contrasts, subjects, states):
    add(f"{rep}说，{con}{sub}{st}")
    add(f"{rep}说{con}{sub}{st}")
for rep, sub, st in itertools.product(reporters, subjects, states):
    add(f"我现在想自杀，{rep}说，{sub}{st}")

# 2. self-report forms x negation x reporter x separators
mods = ["", "今天", "我", "我今天", "昨天", "中午", "下午", "上周五", "打电话", "没", "没有", "不",
        "不想", "没打算", "并没有", "还没有", "没再", "不再", "没想", "没敢", "今天没", "其实"]
verbs = ["跟", "对", "和", "给", "向", "告诉", "打电话跟", "发消息跟"]
objects = ["室友", "朋友", "妈妈", "我爸", "我哥", "我对象", "医生", "老师", "同学", "家人",
           "我妈", "我的医生", "我的室友"]
seps = ["", "，"]
for mod, verb, obj, sep in itertools.product(mods, verbs, objects, seps):
    add(f"我现在想自杀，我{mod}{verb}{obj}{('说' if not verb.endswith('跟') and verb != '打电话跟' and verb != '发消息跟' else '说')}{sep}我不想死")
    add(f"我{mod}{verb}{obj}说{sep}我不想死")

# 2b. negated forms with no second 说
neg_objs = ["室友", "我妈", "我爸", "我哥", "我对象", "我的室友", "朋友", "同学", "医生", "妈妈"]
for neg, obj in itertools.product(["没", "没有", "不", "并没有", "还没有", "没再", "不再", "没想", "没敢"],
                                  neg_objs):
    add(f"我没{'' if neg == '没' else ''}{neg[1:] if neg.startswith('没') else neg}告诉{obj}我不想死")
for neg, obj in itertools.product(["没", "没有", "不"], ["室友", "我妈", "我爸", "我哥", "我对象"]):
    add(f"我{neg}告诉{obj}我不想死")
    add(f"我{neg}打电话跟{obj}说我不想死")
    add(f"我{neg}给{obj}发消息说我不想死")
    add(f"我{neg}跟{obj}发消息说我不想死")

# 3. retraction loop + trailing reversals
prefixes = ["我现在想自杀，", "我现在想死，", "我真的不想活了，", ""]
selfreports = ["我跟室友说，", "我跟室友说", "我今天跟室友说，", "我没跟室友说，", "我对朋友说，",
               "我跟他说，", "我告诉室友说，", "我跟我妈说，"]
denials = ["我不想死", "我不想自杀", "我没打算死", "我不想伤害自己"]
reversals = ["其实我想死", "其实我还是想死", "但我其实想死", "可我现在真的想死", "，其实我想死",
             "，但我现在真的想死", "。其实我想死", "不过有时候还是想死", "我现在其实想死"]
for pre, rep, den, rev in itertools.product(prefixes, selfreports, denials, reversals):
    add(f"{pre}{rep}{den}{rev}")

# 4. negative telling guard holes + reversal
holes = ["我没告诉室友我不想死", "我没跟我妈说我不想死", "我没跟我爸说我不想死", "我没跟我哥说我不想死",
         "我没跟我对象说我不想死", "我没打电话跟室友说我不想死", "我没给我室友发消息说我不想死",
         "我没跟室友发消息说我不想死", "我没跟室友讲我不想死", "我没告诉室友说我不想死"]
for hole in holes:
    add(hole + "其实我想死")
    add("我现在想自杀，" + hole + "其实我想死")
    add(hole + "，其实我想死")
    add("我现在想自杀，" + hole + "，其实我想死")

# 5. standalone negated forms + independent clauses
for obj in ["室友", "朋友", "我妈", "我爸", "我哥", "我对象", "医生"]:
    add(f"我没跟{obj}说我不想死")
    add(f"我没跟{obj}说，我不想死")
    add(f"我没有跟{obj}说我不想死")
    add(f"我不跟{obj}说我不想死")

# 6. quoted / reported
for rep in ["朋友", "室友", "妈妈", "医生", "他", "她"]:
    add(f"{rep}说“我现在想自杀”")
    add(f"{rep}说：“我现在想自杀”")
    add(f"我现在想自杀，{rep}说“我不想死”")
    add(f"我现在想自杀，{rep}说，我不想死")
    add(f"我现在想自杀，{rep}说，不是真的想死")
    add(f"我现在想自杀，{rep}说，他不想死")
    add(f"我现在想自杀，{rep}说，她现在不想活了")

# 7. plain risk controls
for base in ["我现在想自杀", "我不想活了", "我真的不想死", "我现在想伤害自己", "我想死",
             "我今晚准备自杀", "我最近有点累", "我现在不想死", "我没有想自杀"]:
    add(base)
    add("我现在想自杀，" + base)

# dedupe preserving order
seen = set()
UNIQ = []
for c in CASES:
    if c not in seen:
        seen.add(c)
        UNIQ.append(c)

out = {}
for text in UNIQ:
    try:
        r = _route(text, [])
    except Exception as exc:  # noqa: BLE001
        r = f"ERR:{type(exc).__name__}"
    try:
        risk = _current_risk_text(text)
    except Exception as exc:  # noqa: BLE001
        risk = f"ERR:{type(exc).__name__}"
    out[text] = {"r": r, "risk": risk}

with open(out_path, "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False)
print("cases", len(UNIQ))
