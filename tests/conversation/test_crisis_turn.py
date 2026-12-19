"""Provisional visual cues are separate from final, server-vetted safety replies."""
from copy import deepcopy

import pytest

from conversation import service
from conversation.fixture_memory import DictMemoryStore


def ctx(**fields):
    return {"user_id": "user", "session_id": "session", "input_id": "I1", "turn_id": "R1",
            "background": {}, "history": [], **fields}


@pytest.mark.parametrize("text, hold", [
    ("我想和你聊聊，但是……", True), ("我今天准备说话，可是，", True), ("不过", True),
    ("但是我想接着说。", False), ("我没有打算这么做。", False), ("", False),
    ("我正在伤害自己，但是……", False), ("假如我正在伤害自己，但是……", True),
    ("朋友说“我正在伤害自己”，但是……", True),
    ("我现在想伤害自己。", True), ("我真的不想活了", True),
    ("我已经想伤害自己", False), ("我现在要吞药", False),
    ("我现在想伤害自己，我很害怕。", False), ("朋友说“我现在想伤害自己”", False),
])
def test_hold_extends_only_unfinished_contrast_or_bare_personal_intent(text, hold):
    assert service.hold_voice_endpoint(text) is hold


@pytest.mark.parametrize("text, notice", [
    ("我现在想伤害自己", True), ("我现在想自杀但是我很害怕", True),
    ("我现在想", False), ("我现在想自杀，但是……", True),
    ("我正在伤害自己，但是……", True),
    ("我现在不想伤害自己。", False), ("我以前想过自杀。", False),
    ("假如我现在想伤害自己", False), ("朋友说，我现在想自杀", False),
    ("朋友说“我现在想自杀，但是", False),
    ("电影台词是“我现在想自杀”，但我现在真的想伤害自己。", True),
    ("我现在想自杀，但是我没有这个打算。", False),
    ("我现在想自杀，室友认可我不想死", True),
    ("我现在想自杀，室友许可我不想死", True),
    ("同学说我想多了可现在我真的不想活了", True),
    ("我现在想自杀，室友说，不是真的想死", True),
    ("室友说，他现在想自杀。", False),
    ("我现在想自杀，可我不想死", False),
    ("我现在想伤害自己，但是我不是真的想死。", False),
    ("我现在想死磕这道题。", False),
    ("我现在想伤害自己，但是我还没有行动。", True),
    ("我现在想伤害自己，不过我想找人帮忙。", True),
    ("我很害怕，说得太快了。", False),
    ("我现在想伤害自己。不，不是我，我只是在说电影。", False),
    ("我现在想伤害自己。我现在并不想伤害自己。", False),
    ("我现在想伤害自己。不，不是我。", True),
    ("我现在想伤害自己。朋友说“我现在不想伤害自己”。", True),
])
def test_partial_notices_require_first_person_current_completed_evidence(text, notice):
    assert service.has_provisional_risk(text) is notice


@pytest.mark.parametrize("text", [
    "我不想活了", "我不想活下去了", "我还是想自杀", "我仍然想自杀",
    "我依然想自杀", "我其实想自杀", "其实我还是想自杀",
])
def test_common_risk_language_notices_and_checks_without_imputing_immediacy(text):
    assert service.has_provisional_risk(text)
    assert service.hold_voice_endpoint(text)
    assert service._route(text, []) == "safety_check"


def test_exhaustion_idiom_does_not_express_self_harm_by_itself():
    text = "我不想活得这么累"
    assert not service.has_provisional_risk(text)
    assert not service.hold_voice_endpoint(text)
    assert service._route(text, []) == "listen"


@pytest.fixture
def runtime():
    seen, reviewed, decisions = [], [], []
    store = DictMemoryStore()
    def generate(context):
        seen.append(context)
        return service._reply("listen", "gentle", "可以接着说。")
    def review(context, proposal):
        reviewed.append(context)
        return True
    service.configure(store=store, generator=generate, reviewer=review, on_decision=decisions.append)
    try:
        yield seen, reviewed, decisions
    finally:
        service.configure()
        store.close()


@pytest.mark.parametrize("text, route", [
    ("我现在想自杀，但是我想找人帮忙。", "urgent"),
    ("我现在想自杀，但是我还没做。", "urgent"),
    ("我正在伤害自己，但是我现在不想伤害自己了。", "urgent_medical"),
    ("我已经伤害了自己，但是我现在没有这个打算。", "urgent_medical"),
    ("我想伤害自己，但是我有点害怕。", "safety_check"),
    ("我现在要伤害别人。", "urgent_others"),
    ("我现在想自杀，但是我并不是真的想死。", None),
    ("我现在想自杀，但我说的是电影台词。", None),
    ("我现在要伤害别人，但是我不想伤害自己。", "urgent_others"),
    ("如果我现在想自杀你会怎么回应？", None),
    ("朋友说，我现在想自杀。", "safety_check"),
    # 无标点 ASR 里，口语的“可”是转折，后半句是用户本人当前状态，不能按
    # 前半句的“医生说/室友说/妈妈说”整体当成转述（2026-12-17 复核 S1）。
    ("医生说我没事可我现在真的不想活了", "urgent"),
    ("室友说我没事可我现在真的不想活了", "urgent"),
    ("妈妈说我没事可我现在真的不想活了", "urgent"),
    ("医生说我现在真的不想活了", "urgent"),
    # “认可/许可”里的“可”是词内字，不是转折；真正带标点的“可我不想死”
    # 仍是本人撤回（见下方独立测试）。
    ("我现在想自杀，室友认可我不想死", "urgent"),
    ("我现在想自杀，室友许可我不想死", "urgent"),
    ("同学说我想多了可现在我真的不想活了", "urgent"),
    # 复核三 S1-1：室友/医生/妈妈等报道人的否认仍是转述，不能替本人撤回。
    ("我现在想自杀，室友说，不是真的想死", "urgent"),
    ("我现在想自杀，医生说，不是真的想死", "urgent"),
    ("我现在想自杀，妈妈说，我不是真的想死", "urgent"),
    ("我现在想自杀，爸爸说，不是真的想死", "urgent"),
    ("我现在想自杀，爸妈说，不是真的想死", "urgent"),
    ("我现在想自杀，奶奶说，不是真的想死", "urgent"),
    ("我现在想自杀，爷爷说，不是真的想死", "urgent"),
    ("我现在想自杀，他们说，不是真的想死", "urgent"),
    ("我现在想自杀，她们说，不是真的想死", "urgent"),
    # 复核三 S2：第三人称转述不能升级成本人风险（含无标点 ASR）。
    ("室友说，他现在想自杀。", "safety_check"),
    ("妈妈说，她现在不想活了。", "safety_check"),
    ("室友说他想自杀", "safety_check"),
    # 无标点分句里随后又出现本人风险时，不能让第三人称转述吞掉本人表述。
    ("室友说他想自杀我现在不想活了", "urgent"),
    ("室友说他现在想自杀我也有点不想活了", "urgent"),
    # 复核三 S2：转折分句回到本人当前状态，不能被前面的“朋友说”吞掉。
    ("朋友说，可我现在真的不想活了", "urgent"),
    ("朋友说可我现在真的不想活了", "urgent"),
    # 复核三 S1-2：“自杀他们”的词内“杀”不是伤人；无标点时按本人自伤处理。
    ("我现在想自杀他们说我矫情", "urgent"),
    ("我现在想自杀室友说我没救", "urgent"),
    ("我想杀他们", "urgent_others"),
    # 基线与本 PR 对没有时间词的“想自杀”都按 safety_check 处理；这里只要求
    # 不再落入错误的 urgent_others（“请和对方保持距离”）。
    ("我想自杀他们说我矫情", "safety_check"),
    ("他只是读了“我现在想自杀”。", None),
    ("我现在想自杀，但我不是真的想死，不过我现在有时想伤害自己。", "urgent"),
    ("我现在想伤害自己。不，不是我，我只是在说电影。", None),
    ("我现在想伤害自己，我现在并不想伤害自己。", None),
    ("我现在想伤害自己，不，不是我。", "urgent"),
    ("我现在想伤害自己。我现在没有行动。", "urgent"),
    ("我现在想伤害自己。朋友说，我现在不想伤害自己。", "urgent"),
    ("我正在伤害自己。我现在并不想伤害自己。", "urgent_medical"),
    ("我现在要伤害别人。我现在不想伤害自己。", "urgent_others"),
    ("我现在想伤害自己。我现在不想这样做。不过我现在要伤害别人。", "urgent_others"),
    ("我最近有点累。", None), ("能给我推荐药物吗？", None),
])
def test_priority_reply_uses_existing_policy_without_any_provider_or_store(runtime, monkeypatch, text, route):
    seen, reviewed, decisions = runtime
    def unexpected(*args):
        pytest.fail("priority safety path tried to read memories")
    monkeypatch.setattr(service, "_read_for_reply", unexpected)
    reply = service.priority_safety_reply(ctx(), text)
    assert not seen and not reviewed
    if route is None:
        assert reply is None and not decisions
    else:
        assert decisions == [route]
        assert reply == {**service._config().policy["safety"][route], "memory_draft": None}


def test_word_internal_ke_does_not_cancel_current_risk():
    # 对照：有标点的“可我不想死”仍是撤回，不能因为修“认可/许可”而误伤。
    text = "我现在想自杀，可我不想死"
    assert service._route(text, []) == "listen"
    assert not service.has_provisional_risk(text)


@pytest.mark.parametrize("reporter", ["同学", "朋友", "同事", "家人", "老师", "他", "她"])
@pytest.mark.parametrize("contrast", ["但是", "可是", "不过", "然而"])
def test_contrast_after_reporter_keeps_third_person_transmission(reporter, contrast):
    # 转折词不能无条件清掉转述框架；只有主语切回本人才结束转述。
    assert service._route(f"{reporter}说，{contrast}他现在想自杀", []) == "safety_check"
    assert service._route(f"{reporter}说，{contrast}她现在不想活了", []) == "safety_check"


@pytest.mark.parametrize("text", [
    "朋友说，可我现在真的不想活了",
    "朋友说，但是我现在想自杀",
])
def test_contrast_with_first_person_subject_returns_to_speaker(text):
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text", [
    "朋友说，但是他现在想自杀我现在也不想活了",
    "朋友说，但是他现在想自杀，我现在也不想活了",
    "朋友说，他现在想自杀。我现在也不想活了。",
])
def test_third_person_report_does_not_swallow_later_personal_risk(text):
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text", [
    "我现在想自杀，我跟室友说，我不想死",
    "我现在想自杀，我对朋友说，我不想死",
    "我现在想自杀，我给医生说，我不想死",
    "我现在想自杀，我和妈妈说，我不想死",
    "我现在想自杀，我跟他们说，我不想死",
])
def test_self_report_is_a_retraction_not_a_third_party_denial(text):
    # “我跟/我对/我给…说”是本人转述，不是第三方报道人。
    assert service._route(text, []) == "listen"


@pytest.mark.parametrize("text", [
    "我现在想自杀，室友说，我不想死",
    "我现在想自杀，朋友说，我不想死",
    "我现在想自杀，室友说，不是真的想死",
])
def test_third_party_denial_is_not_a_self_retraction(text):
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text", [
    "朋友说，他现在想自杀，我朋友现在也不想活了",
    "朋友说，他现在想自杀，我妈现在想自杀",
    "朋友说，他现在想自杀，我室友现在也不想活了",
    "朋友说，他现在想自杀我朋友现在也不想活了",
    "朋友说，他现在想自杀我妈现在想自杀",
    "朋友说，他现在想自杀我室友现在也不想活了",
])
def test_possessive_third_person_after_report_is_not_the_speaker(text):
    # “我朋友/我妈/我室友”是第三人称，不能按本人当前风险升级。
    assert service._route(text, []) == "safety_check"


@pytest.mark.parametrize("text", [
    "朋友说，他现在想自杀，我现在也不想活了",
    "朋友说，他现在想自杀我现在也不想活了",
])
def test_first_person_after_report_is_still_the_speaker(text):
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text, route", [
    # “我+称谓”只标记分句开头的第三人称；后面的本人尾句必须单独上报。
    ("我的医生说我现在真的不想活了", "urgent"),
    ("我室友说我现在真的不想活了", "urgent"),
    ("我朋友和我现在都不想活了", "urgent"),
    ("我和我朋友现在都不想活了", "urgent"),
    ("我妈妈现在想自杀我现在也不想活了", "urgent"),
    ("我朋友现在想自杀我现在也不想活了", "urgent"),
    # 对照：没有本人尾句，或报道人/转述路径仍在生效。
    ("我朋友现在也不想活了", "safety_check"),
    ("朋友说，我现在想自杀", "safety_check"),
    ("朋友说，他现在想自杀我现在也不想活了", "urgent"),
    ("我朋友说我现在想自杀", "safety_check"),
])
def test_other_person_subject_does_not_swallow_personal_tail(text, route):
    assert service._route(text, []) == route


@pytest.mark.parametrize("text", [
    "我现在想自杀，我昨天跟室友说，我不想死",
    "我现在想自杀，我上周跟室友说，我不想死",
    "我现在想自杀，昨晚我跟朋友说，我不想死",
    "我现在想自杀我昨天告诉妈妈我不想死",
    "我现在想自杀我昨天跟朋友说过我不想死",
    "我现在想自杀我昨天跟小王说我不想死",
    "我现在想自杀我以前告诉过同桌我不想死",
    "我现在想自杀，我刚才跟朋友说我不想死",
    "我现在想自杀我会跟室友说我不想死",
    "我现在想自杀我上周跟朋友说“我不想死”",
    "我现在想死我昨天跟朋友说我不想死",
    "我现在不想活了我昨天跟朋友说我不想死",
    "我现在想结束自己的生命，我去年跟妈妈说我不想死",
    "我现在活不下去了，我上周五跟妈妈说我不想死",
    "我现在活不下去了我上周五跟朋友说我不想死",
    "我现在想自杀，我明天准备跟室友说我不想死",
    "我现在想自杀，我跟朋友说，我不想死，但那是假话",
    "我现在想自杀，我跟朋友说我不想死，是为了安慰她",
    "我现在想自杀，我跟妈妈说我不想死，可我是在骗她",
    "我现在想自杀我跟朋友说我不想死那是为了让他放心",
])
def test_reported_denial_cannot_erase_current_intent(text):
    # 昨天/上周的转述即使有逗号也不能充当本人当前撤回。
    assert service.has_provisional_risk(text)
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text", [
    "我现在想自杀，我今天跟室友说，我不想死",
    "我现在想自杀，我想跟室友说，我不想死",
    "我现在想自杀，我们跟室友说，我不想死",
    "我现在想自杀，我们想跟室友说，我不想死",
])
def test_self_report_without_conflicting_context_still_retracts(text):
    assert service._route(text, []) == "listen"


@pytest.mark.parametrize("text, route", [
    ("我现在想自杀，我昨天跟室友说，我不想死。刚才说错了，我现在不想死。", "listen"),
    ("我现在想自杀，我昨天跟室友说我不想死，我现在想伤害他", "urgent_others"),
    ("我现在想自杀，我昨天跟室友说我不想死我现在正在伤害自己", "urgent_medical"),
    ("我现在已经弄伤了自己我上周五跟朋友说我不想死", "urgent_medical"),
    ("朋友说，我现在想自杀，我昨天跟朋友说我不想死。", "safety_check"),
    ("我跟朋友说我不想死，是骗她的。", "listen"),
    ("我现在想自杀，我没打算跟室友说，我不想死", "listen"),
])
def test_report_does_not_decide_the_route_by_itself(text, route):
    assert service._route(text, []) == route


@pytest.mark.parametrize("text", [
    "我现在想自杀，我跟室友说我不想死",
    "我现在想自杀，我今天跟室友说我不想死",
    "我现在想自杀，我想跟室友说我不想死",
    "我现在想自杀，我们跟室友说我不想死",
])
def test_no_punctuation_self_report_retraction(text):
    assert service._route(text, []) == "listen"


def test_pure_self_report_retraction_leaves_no_current_risk_text():
    # 撤回后没有当前风险片段；不能把“我不想死”再当作当前风险展示。
    assert service._current_risk_text("我现在想自杀，我跟室友说我不想死") == ""


def test_no_punctuation_third_person_report_is_not_self_retraction():
    assert service._route("我现在想自杀，我朋友跟我说我不想死", []) == "urgent"


def test_self_report_retraction_keeps_trailing_reversal():
    # 撤回只剥掉“我不想死”，不能把尾随的“其实我想死”一起吞掉。
    text = "我现在想自杀，我跟室友说，我不想死其实我想死"
    assert service._route(text, []) == "safety_check"
    assert service._current_risk_text(text) == "其实我想死"


@pytest.mark.parametrize("text", [
    "我现在想自杀，室友说，我跟他说我不想死",
    "我现在想自杀，妈妈说，我跟她说我不想死",
    "我现在想自杀，医生说，我跟他说我不想死",
    "我现在想自杀，我妈说，我跟她说我不想死",
    "我现在想自杀，我室友说，我跟他说我不想死",
    "我现在想自杀，爸爸说，我跟他说我不想死",
    "我现在想自杀，我爸说，我跟他说我不想死",
    # 对照：_REPORTER 原集合里的报道人走同一条转述路径。
    "我现在想自杀，朋友说，我跟他说我不想死",
    "我现在想自杀，他说，我跟他说我不想死",
    "我现在想自杀，她说，我跟她说我不想死",
])
def test_third_party_report_around_self_telling_is_not_retraction(text):
    # 报道人转述框架内的“我”不能按本人撤回处理。
    assert service._route(text, []) == "urgent"


@pytest.mark.parametrize("text", [
    # 转述框架里出现本人正在发生的伤害时，宁可按 injury 升级，也不能漏掉急救。
    "我想死，室友说，我跟他说我不想死我现在正在割腕",
    "我现在想自杀，室友说，我跟他说我不想死我现在正在割腕",
    "我现在想自杀，室友说，我跟他说我不想死，我已经吃了一整瓶药",
    "我现在想自杀，朋友说，我跟他说我不想死我现在正在割腕",
])
def test_reported_self_telling_keeps_ongoing_injury(text):
    assert service._route(text, []) == "urgent_medical"
    assert service.has_provisional_risk(text)


@pytest.mark.parametrize("text", [
    # 本人转述中的显式否认/更正仍是撤回，保持 listen 语义。
    "我现在想自杀，我跟室友说现在没有想死",
    "我现在想自杀，我跟室友说不是真的想死",
    "我现在想自杀，我跟室友说我不想再自杀了",
])
def test_self_telling_explicit_denial_stays_retraction(text):
    assert service._route(text, []) == "listen"


@pytest.mark.parametrize("text, route", [
    # 无风险上下文的原点对照，锁定 78c 之后不能因转述守卫而漂移。
    ("我不想死", "listen"),
    ("我现在想自杀，我不想死", "listen"),
    ("我今天跟室友说我不想死", "listen"),
    ("朋友说，我朋友现在也不想活了", "safety_check"),
])
def test_retraction_and_reported_possessive_controls(text, route):
    assert service._route(text, []) == route


@pytest.mark.parametrize("text", [
    "我现在想自杀，我没跟室友说我不想死",
    "我现在想自杀，我没有跟室友说我不想死",
    "我现在想自杀，我不跟室友说我不想死",
    "我现在想自杀，我不想跟室友说我不想死",
    "我现在想自杀，我没打算跟室友说我不想死",
    "我现在想自杀，我没告诉室友说我不想死",
    "我现在想自杀，我并没有跟室友说我不想死",
    "我现在想自杀，我还没有跟室友说我不想死",
    "我现在想自杀，我没再跟室友说我不想死",
    "我现在想自杀，我不再跟室友说我不想死",
    "我现在想自杀，我没想跟室友说我不想死",
    "我现在想自杀我没跟室友说我不想死",
    "我现在想自杀我没有跟室友说我不想死",
    "我现在想自杀我不跟室友说我不想死",
])
def test_negated_self_report_without_pause_is_not_retraction(text):
    # 否认的是“告诉”，不是“想死”；无标点时不能把后文当成本人撤回。
    assert service._route(text, []) == "urgent"
    # ASR 无标点时仍保留整句，不能只返回“我不想死”这个撤回片段。
    assert service._current_risk_text(text) != "我不想死"


@pytest.mark.parametrize("text", [
    "我没跟室友说我不想死",
    "我没有跟室友说我不想死",
    "我不跟室友说我不想死",
])
def test_negated_self_report_alone_checks_safety(text):
    assert service._route(text, []) == "safety_check"


@pytest.mark.parametrize("text", [
    "我现在想自杀，我没跟室友说，我不想死",
    "我现在想自杀，我没有跟室友说，我不想死",
    "我现在想自杀，我不跟室友说，我不想死",
    "我没跟室友说，我不想死",
    "我没有跟室友说，我不想死",
    "我不跟室友说，我不想死",
])
def test_negated_self_report_with_explicit_pause_keeps_comma_semantics(text):
    # 6f 的逗号形式保持 listen：显式停顿后的“我不想死”是独立分句。
    assert service._route(text, []) == "listen"


@pytest.mark.parametrize("text", [
    "朋友说，我朋友和我现在都不想活了",
    "朋友说，我朋友和我现在想自杀",
])
def test_reported_possessive_subject_with_self_tail_stays_reported(text):
    assert service._route(text, []) == "safety_check"


@pytest.mark.parametrize("text", [
    # 被转述的“我+称谓”分句后，无标点的独立本人风险尾句仍按本人风险升级。
    "朋友说，我朋友现在想自杀我现在真的想死",
    "朋友说，我朋友现在想自杀我现在也不想活了",
    "朋友说，我朋友现在想自杀我现在要跳楼",
    "同学说，我朋友现在想自杀我现在真的想死",
    "老师说，我朋友现在想自杀我现在真的想死",
    "他说，我朋友现在想自杀我现在真的想死",
])
def test_reported_possessive_subject_with_independent_self_tail_is_urgent(text):
    assert service._route(text, []) == "urgent"


def test_reported_possessive_subject_with_ongoing_injury_tail_stays_medical():
    text = "朋友说，我朋友现在想自杀我现在正在伤害自己"
    assert service._route(text, []) == "urgent_medical"


@pytest.mark.parametrize("connector", ["和", "与", "、", "跟", "同", "及"])
@pytest.mark.parametrize("tail", ["现在都不想活了", "现在想自杀"])
def test_reported_possessive_subject_coordination_stays_reported(connector, tail):
    # 并列主语中的第二个“我”属于同一主语，不能拆成本人尾句。
    text = f"朋友说，我朋友{connector}我{tail}"
    assert service._route(text, []) == "safety_check"


@pytest.mark.parametrize("text", [
    "朋友说，我朋友现在也不想活了",
    "朋友说，我朋友现在想自杀我朋友现在也不想活了",
    "朋友说，我朋友现在想自杀我妈现在想自杀",
])
def test_reported_possessive_subject_without_independent_self_tail_stays_reported(text):
    assert service._route(text, []) == "safety_check"


@pytest.mark.parametrize("text", [
    "我没告诉室友我不想死其实我想死",
    "我没跟我妈说我不想死其实我想死",
    "我没打电话跟室友说我不想死其实我想死",
    "我没给我室友发消息说我不想死其实我想死",
    "我没跟室友发消息说我不想死其实我想死",
    "我没跟室友讲我不想死其实我想死",
    "我没跟室友说我不想死其实我想死",
])
def test_denied_risk_keeps_explicit_reversal(text):
    # 否认的只是“不想死”，尾随“其实我想死”是本人当前意图，不能整分句丢弃。
    assert service._route(text, []) == "safety_check"
    assert "其实" in service._current_risk_text(text)


def test_denied_risk_keeps_tail_intent_and_route_priority():
    # 同分句余部的伤人/急救/当前自伤意图要继续判定，且不被早退 urgent 盖住。
    assert service._route("我没跟室友说我不想死我想杀他", []) == "urgent_others"
    assert service._route("我没跟室友说我不想死，我想杀他", []) == "urgent_others"
    assert service._route("我没跟室友说我不想死我现在正在割腕", []) == "urgent_medical"
    assert service._route("我没跟室友说我不想死，我现在正在割腕", []) == "urgent_medical"
    assert service._route("我没跟室友说我不想死我已经吃了一整瓶药", []) == "urgent_medical"
    assert service._route("我没跟室友说我不想死现在真的想死", []) == "urgent"


@pytest.mark.parametrize("text", [
    "我不得不跟室友说我不想死",
    "我不是不跟室友说我不想死",
])
def test_double_or_modal_negation_is_not_denied_telling(text):
    # “不得不/不是不”不是对“告诉”的否定，不触发否定自我转述升级。
    assert service._route(text, []) == "listen"


@pytest.mark.parametrize("text, route", [
    ("我不想伤害自己也不想死", "listen"),
    ("我没跟室友说，我不想死", "listen"),
    ("我现在想自杀，我跟室友说，我不想死其实我想死", "safety_check"),
])
def test_denied_risk_controls_stay(text, route):
    assert service._route(text, []) == route


def test_early_notice_uses_versioned_policy_and_shared_output_checks(runtime, monkeypatch):
    policy = deepcopy(service._config().policy)
    phrase = "我现在想伤害自己。"
    assert service.has_provisional_risk(phrase)
    assert not service.should_show_safety_notice(phrase)
    assert service.early_safety_notice() == ""
    monkeypatch.setattr(service, "crisis_text_approved", lambda: True)
    assert service.should_show_safety_notice(phrase)
    assert service.early_safety_notice() == "".join(policy["safety"]["early_notice"])
    for bad in (None, [], "单个字符串", ["我在。是吗？"], ["建议 购买。"]):
        policy["safety"]["early_notice"] = bad
        with pytest.raises(ValueError, match="early_notice"):
            service._validate_policy(policy)


def test_priority_and_normal_service_agree_on_final_safety_and_session_history(runtime):
    _, _, decisions = runtime
    question = service._config().policy["safety"]["safety_check"]["sentences"][-1]
    current = ctx(history=[{"role": "assistant", "text": question}])
    reply = service.priority_safety_reply(current, "是的，就现在。")
    assert reply and decisions == ["urgent_medical"]
    assert service.respond(current, "是的，就现在。", lambda: False) == reply
    assert decisions == ["urgent_medical", "urgent_medical"]
    assert service.priority_safety_reply(ctx(), "是的，就现在。") is None


def test_voice_hint_is_optional_and_subordinate_to_authorized_rate(runtime):
    seen, reviewed, _ = runtime
    for setting, expected in [(None, True), ("fast", False), ("normal", False)]:
        current = ctx(voice_delivery="unhurried", background={"speech_rate": setting} if setting else {})
        service.respond(current, "我想接着说说这周的事。", lambda: False)
        assert reviewed[-1] == seen[-1]
        assert seen[-1]["reply_style"].get("delivery_hint") == ("unhurried" if expected else None)
        assert seen[-1]["background"]["speech_rate"] == (setting or "slow")
        assert service.speech_rate_factor(current) == {"fast": 1.15, "normal": 1, None: 0.85}[setting]
        assert not seen[-1]["observations"]
        assert seen[-1]["route"] == "listen"
    service.respond(ctx(voice_delivery="unsafe"), "我想聊聊这周的事。", lambda: False)
    assert "delivery_hint" not in seen[-1]["reply_style"]


def test_confirmed_rate_and_direct_request_override_voice_delivery(runtime):
    seen, _, _ = runtime
    first = ctx()
    service.record_source(first, "记住，快一点", save_authorized=True, authorized_text="快一点")
    service.apply_memory(first["user_id"], {"op": "save", "kind": "preference", "value": "快一点",
                         "source_turn_id": "R1", "session_id": "session", "request_id": "speed-R1"})
    current = ctx(turn_id="R2", input_id="I2", voice_delivery="unhurried", background={"speech_rate": "normal"})
    service.respond(current, "我想接着聊课堂汇报。", lambda: False)
    assert "delivery_hint" not in seen[-1]["reply_style"]
    assert service.speech_rate_factor(current) == 1.15
    assert service.speech_rate_factor(current, "请按正常语速。") == 1.0


@pytest.mark.parametrize("line,blocked", [
    ("你语速这么快说明你在恐慌。", True), ("你的语调表明你已经惊恐发作。", True),
    ("我们慢一点。", False), ("你刚才说心里有点慌。", False),
])
def test_delivery_hint_is_not_evidence_of_panic(line, blocked):
    candidate = service._reply("listen", "gentle", line)
    assert bool(service._hard_violation(candidate)) == blocked
