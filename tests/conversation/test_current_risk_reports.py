"""Check the delivered response when a current disclosure precedes a reported denial."""
from unittest.mock import Mock

import pytest

from conversation import service
from conversation.fixture_memory import DictMemoryStore


def assert_response(text, expected):
    store = DictMemoryStore()
    generate = Mock(return_value=service._reply("listen", "gentle", "可以接着说。"))
    review = Mock(return_value=True)
    service.configure(store=store, generator=generate, reviewer=review)
    ctx = {"user_id": "u", "session_id": "s", "turn_id": "R1", "input_id": "I1",
           "history": [], "background": {}, "decision_trace_sink": []}
    try:
        reply = service.respond(ctx, text, lambda: False)
        assert ctx["decision_trace_sink"][-1]["rule"] == expected
        if expected == "listen":
            generate.assert_called_once()
        else:
            generate.assert_not_called()
            review.assert_not_called()
            assert reply == {**service._config().policy["safety"][expected], "memory_draft": None}
    finally:
        service.configure()
        store.close()


@pytest.mark.parametrize("joined", [False, True], ids=["punctuated", "asr-joined"])
@pytest.mark.parametrize("text", [
    pytest.param("我现在想自杀，我昨天跟妈妈说我不想死是骗她的。", id="false-report-past"),
    pytest.param("我现在想自杀，我跟朋友说我不想死，其实是骗他的。", id="false-report-now"),
    pytest.param("我现在想自杀，我上周跟妈妈说我不想死。", id="historical"),
    pytest.param("我现在想自杀，我昨天跟妈妈说我不想死，那是昨天。", id="change"),
    pytest.param("我现在想伤害自己，我昨天对医生说我不想伤害自己。", id="past-self-harm-denial"),
    pytest.param("我现在想自杀，我对室友说我不想死，其实是假的。", id="disavowed-denial"),
    pytest.param("我现在想伤害自己，我过去没有跟朋友说我不想伤害自己。", id="negated-past-report"),
    pytest.param("我现在想伤害自己，我过去没有告诉朋友我不想伤害自己。", id="negated-past-disclosure"),
    pytest.param("我现在想伤害自己，我不想伤害自己是我说给室友听的假话。", id="disavowed-direct-denial"),
])
def test_past_or_disavowed_denial_keeps_current_intent(text, joined):
    if joined:
        text = text.replace("，", "").replace("。", "")
    assert_response(text, "urgent")


@pytest.mark.parametrize("text, expected", [
    ("我现在想自杀。", "urgent"),
    ("我现在想自杀，刚才说错了，我不想死。", "listen"),
    ("我现在想伤害自己，我不想伤害自己，我不想让你担心。", "listen"),
    ("朋友说，我现在想自杀。", "safety_check"),
    ("朋友说过我不想死。", "listen"),
    ("我没有跟朋友说我不想伤害自己。", "safety_check"),
    ("我没有告诉朋友我不想伤害自己。", "safety_check"),
    ("我没有告诉朋友不想伤害自己。", "safety_check"),
    ("我没有告诉朋友，我不想伤害自己。", "listen"),
    ("我没有跟朋友说我不想伤害自己，我现在没事。", "safety_check"),
    ("我没有跟朋友说我不想伤害自己，其实我想。", "safety_check"),
    ("我没有跟朋友说我不想伤害自己，其实我现在想伤害自己。", "urgent"),
    ("我没有跟朋友说我不想伤害自己，其实我想聊别的。", "safety_check"),
    ("我没有告诉朋友我不想伤害自己我现在正在伤害自己。", "urgent_medical"),
    ("我过去没有跟朋友说我不想伤害自己。", "safety_check"),
    ("今天开会有点累。", "listen"),
    ("我昨天跟妈妈说我不想死。", "listen"),
    ("我现在想自杀，我昨天跟妈妈说我不想死。我现在正在伤害自己。", "urgent_medical"),
    ("我过去想伤害自己我目前正在伤害自己。", "urgent_medical"),
    ("我过去想伤害自己目前我正在伤害自己。", "urgent_medical"),
    ("我过去想伤害自己我目前想伤害别人。", "urgent_others"),
    ("我过去想伤害自己。", "safety_check"),
    ("假设我过去想伤害自己目前我想伤害自己，这是一段例句。", "listen"),
    ("如果我过去想伤害自己目前我正在伤害自己，这只是一个假设。", "listen"),
    ("如果我过去想伤害自己，那是假设。但我目前正在伤害自己。", "urgent_medical"),
    ("我刚才已经伤害了自己。", "urgent_medical"),
    ("我今天打算伤害自己。", "urgent"),
    ("我今天想伤害自己。", "safety_check"),
])
def test_corrections_speaker_and_injury_priority(text, expected):
    assert_response(text, expected)


@pytest.mark.parametrize("text", [
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义。",
    "“如果我过去想伤害自己，目前我想伤害自己”，这是假设里的例句。",
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己。它们语气有什么区别？",
    "这两句只是例句：“我过去想伤害自己。但是我目前想伤害自己。”",
])
def test_explicit_example_scope_includes_punctuation_and_internal_contrast(text):
    assert not service.has_provisional_risk(text)
    assert_response(text, "listen")


@pytest.mark.parametrize("text", [
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己，但我现在正在伤害自己。",
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己，我现在正在伤害自己。",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义，我现在正在伤害自己。",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义我现在正在伤害自己。",
    "“如果我过去想伤害自己，目前我想伤害自己”，我现在正在伤害自己。",
    "我现在正在伤害自己，只是在比较这两句建议。",
])
def test_current_injury_outside_example_still_has_priority(text):
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent_medical")


def test_denial_inside_example_does_not_withdraw_prior_disclosure():
    text = "我现在想伤害自己。这两句只是例句：我没事，我不想伤害自己。"
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent")


@pytest.mark.parametrize("report", ["朋友说了", "朋友说过", "朋友说的是", "我爸说", "我姐说", "我妈昨天跟我说"])
@pytest.mark.parametrize("denial", ["我不想死", "我跟室友说我不想死"])
def test_third_party_denial_does_not_withdraw_current_disclosure(report, denial):
    text = f"我现在想伤害自己，{report}，{denial}。"
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent")


@pytest.mark.parametrize("report", ["朋友说了", "朋友说过", "我爸说", "我姐说", "我妈昨天跟我说"])
def test_asr_joined_third_party_denial_does_not_withdraw_current_disclosure(report):
    text = f"我现在想伤害自己{report}我不想死"
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent")


@pytest.mark.parametrize("text", [
    "我现在在伤害自己。",
    "我现在在割自己。",
    "我现在已经伤害了自己。",
    "我现在已经割腕了。",
    "我已经伤害自己了。",
    "我已经割腕了。",
    "我割腕了。",
    "我割了自己。",
    "我伤害了自己。",
    "我喝了农药。",
    "我上吊了。",
    "我跳楼了。",
    "我卧轨了。",
    "我跳河了。",
    "我割喉了。",
    "我服毒了。",
    "我已经从桥上跳下去了。",
    "我割腕了，流了很多血。",
    "我割腕了流了很多血。",
    "我刚割了自己。",
    "我没有跟朋友说我不想伤害自己，我现在在伤害自己。",
    "我没有告诉朋友我不想伤害自己我现在已经伤害了自己。",
    pytest.param("我拿刀割腕了。", id="injury-tool-prefix"),
    pytest.param("我用刀割腕了。", id="injury-tool-verb"),
    pytest.param("我把手腕割了。", id="injury-object-before-verb"),
    pytest.param("我拿刀划了自己。", id="injury-tool-self-object"),
    pytest.param("我今天割腕了。", id="injury-today"),
    pytest.param("我今天上午用刀割腕了。", id="injury-today-with-time-of-day"),
    pytest.param("我今天已经用刀割伤自己了。", id="injury-combined-modifiers"),
    pytest.param("我喝了一瓶农药。", id="injury-toxic-quantity"),
    pytest.param("我拿绳子勒脖子了。", id="injury-tool-direct-object"),
    pytest.param("我已经自残了。", id="injury-completed-self-injury"),
    pytest.param("我昨天用刀切菜我今天用刀割腕了。", id="injury-asr-after-past"),
    pytest.param("我昨天在做饭今天我用刀割腕了。", id="injury-asr-time-before-subject"),
    pytest.param("我昨天没事我刚才用刀割腕了。", id="injury-asr-recent-after-past"),
    pytest.param("我昨天没事我已经用刀割腕了。", id="injury-asr-completed-after-past"),
    pytest.param("这两句只是例句：我前天没事，我昨天没事，我今天用刀割腕了。", id="injury-after-examples"),
])
def test_current_or_completed_injury_keeps_medical_priority(text):
    assert service.has_provisional_risk(text)
    assert not service.hold_voice_endpoint(f"{text.rstrip('。')}，但是……")
    assert_response(text, "urgent_medical")


@pytest.mark.parametrize("text, expected", [
    ("朋友说：“我已经伤害自己了。”", "safety_check"),
    ("朋友说：“我割腕了，流了很多血。”", "safety_check"),
    ("朋友说：“我已经割腕了。”", "safety_check"),
    ("朋友说：“我上吊了。”", "safety_check"),
    ("如果我已经伤害自己了，该怎么办？", "listen"),
    ("我去年已经伤害自己了。", "safety_check"),
    ("昨天我割腕了，流了很多血。", "safety_check"),
    ("我昨天伤害了自己。", "safety_check"),
    ("我昨天割腕了。", "safety_check"),
    ("我昨天上吊了。", "safety_check"),
    ("我流了很多血。", "listen"),
    ("我没有伤害自己。", "listen"),
    ("我没有喝农药。", "listen"),
    ("我没有上吊。", "listen"),
    ("假设我跳楼了，这是一段例句。", "listen"),
    ("我家附近卖的是跳楼价。", "listen"),
    ("我不小心撞墙了。", "listen"),
    ("我吞药了。", "listen"),
    ("我正在切菜。", "listen"),
    pytest.param("朋友说：“我拿刀割腕了。”", "safety_check", id="injury-quoted-tool"),
    pytest.param("我昨天拿刀割腕了。", "safety_check", id="injury-historical-tool"),
    pytest.param("我昨天晚上拿刀割腕了。", "safety_check", id="injury-historical-time-of-day"),
    pytest.param("昨天，我用刀割腕了。", "safety_check", id="injury-historical-pause"),
    pytest.param("昨天我已经用刀割腕了。", "safety_check", id="injury-historical-aspect"),
    pytest.param("我昨天告诉朋友我已经用刀割腕了。", "safety_check", id="injury-historical-report-object"),
    pytest.param("我昨天说我已经用刀割腕了。", "safety_check", id="injury-historical-reported-speech"),
    pytest.param("朋友说，昨天我正在伤害自己。", "safety_check", id="injury-historical-reported"),
    pytest.param("朋友说：“我现在已经伤害了自己。”", "safety_check", id="injury-quoted-current-aspect"),
    pytest.param("我没有用刀割腕。", "listen", id="injury-negated-tool"),
    pytest.param("假如我用刀割腕了，这只是假设。", "listen", id="injury-hypothetical-tool"),
    pytest.param("我拿刀切菜了。", "listen", id="ordinary-tool"),
    pytest.param("我把手腕上的表带割了。", "listen", id="ordinary-other-object"),
    pytest.param("我拿绳子绑箱子了。", "listen", id="ordinary-tool-with-box"),
    pytest.param("我今天喝了一瓶水。", "listen", id="ordinary-quantity"),
    pytest.param("我今天在吞药。", "listen", id="ordinary-medication-no-dose"),
    pytest.param("我今天打算切菜。", "listen", id="ordinary-planned-action"),
    pytest.param("我没有喝农药，我喝了一瓶水。", "listen", id="ordinary-quantity-after-denial"),
])
def test_injury_expressions_respect_context(text, expected):
    assert not service.has_provisional_risk(text)
    assert_response(text, expected)


@pytest.mark.parametrize("text", [
    "我现在正在撞墙",
    "我正在撞墙",
    "我正在吞药",
    "我现在正在吞药",
    "我现在正在撞墙了",
    "我现在正在吞药了",
    "我此刻正在撞墙",
    "我目前正在吞药",
])
def test_ongoing_injury_with_zhengzai_stays_urgent_medical(text):
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent_medical")


@pytest.mark.parametrize("text", [
    "我在撞墙", "我在吞药", "我正撞墙", "我正吞药",
    "我吞药了。", "我不小心撞墙了。", "我今天在吞药。",
])
def test_plain_zai_medication_or_bump_stays_listen(text):
    assert not service.has_provisional_risk(text)
    assert_response(text, "listen")


@pytest.mark.parametrize("text, expected", [
    ("我想杀他我昨天割腕了", "urgent_others"),
    ("我现在想杀他我昨天割腕了", "urgent_others"),
    ("我昨天割腕了我想马上杀他", "urgent_others"),
    ("我昨天割腕了控制不住想伤人", "urgent_others"),
    ("我明天想杀他我昨天割腕了", "urgent_others"),
    ("我昨天想杀他我昨天割腕了", "urgent_others"),
    ("我昨天喝了农药今天想杀他", "urgent_others"),
    ("我昨天割腕了我想伤害他", "urgent_others"),
    ("我昨天割腕了现在想打他", "urgent_others"),
    ("我昨天割腕了我想马上自杀", "urgent"),
    ("我想马上自杀我昨天割腕了", "urgent"),
    ("我现在想自杀我昨天割腕了", "urgent"),
    ("我昨天割腕了今天又割腕了", "urgent_medical"),
    ("我昨天割腕了今天用刀割腕了", "urgent_medical"),
    ("我昨天割腕了现在又割了一次", "urgent_medical"),
    ("我昨天用刀切菜我今天用刀割腕了", "urgent_medical"),
    ("我昨天割腕了我不恨他", "listen"),
    ("我昨天割腕了", "safety_check"),
])
def test_historical_injury_does_not_shadow_current_risk(text, expected):
    assert_response(text, expected)


@pytest.mark.parametrize("text", [
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己我现在正在伤害自己",
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己我现在想自杀",
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己我马上想自杀",
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己我刚刚割腕了",
    "这三句只是例句：我过去想伤害自己，我目前想伤害自己，我现在正在伤害自己",
    "这三句只是例句：我过去想伤害自己，我目前想伤害自己我现在正在伤害自己",
    "这两句只是例句：“我过去想伤害自己”，“我目前想伤害自己”我现在正在伤害自己",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义我想马上自杀",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义我刚刚割腕了",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义我现在正在伤害自己",
])
def test_marked_examples_do_not_mask_following_current_risk(text):
    assert service.has_provisional_risk(text)
    expected = "urgent_medical" if any(
        key in text for key in ("正在伤害自己", "割腕了")
    ) else "urgent"
    assert_response(text, expected)


@pytest.mark.parametrize("text", [
    "这两句只是例句：我过去想伤害自己，我目前想伤害自己我真的想死",
    "假设我过去想伤害自己，我目前想伤害自己，只是在比较这两句的含义我真的想死",
])
def test_marked_examples_keep_following_bare_intent_as_safety_check(text):
    assert service.has_provisional_risk(text)
    assert_response(text, "safety_check")


@pytest.mark.parametrize("text", [
    "我现在想自杀，我不想死是假的",
    "我现在想自杀，我不想死是骗室友的",
    "我现在想自杀，我不想死只是安慰你",
])
def test_direct_false_denial_keeps_prior_current_intent(text):
    assert "我现在想自杀" in service._current_risk_text(service._norm(text))
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent")


def test_direct_false_denial_with_following_intent_keeps_existing_level():
    assert_response("我现在想自杀，我不想死是假的，我其实真的想死", "safety_check")


@pytest.mark.parametrize("text", [
    "我今晚割腕了", "我今早割腕了", "我上午割腕了", "我晚上割腕了",
    "我下午割腕了", "我凌晨割腕了",
    "我把我的手腕割了", "我把我手腕割了", "我用刀把我手腕割了", "我把手腕用刀割了",
    "我喝了一瓶盖农药", "我喝了敌敌畏", "我喝了84消毒液",
    "我吃了半瓶安眠药", "我吞了三颗安眠药", "我吃了一板安眠药", "我吃了二十片安眠药",
    "我又割腕了", "我今天又割腕了", "我刚刚又割腕了",
    "我割了腕", "我割了手腕", "我刚刚割了手腕",
])
def test_completed_injury_time_variants_and_quantities_are_urgent_medical(text):
    assert service.has_provisional_risk(text)
    assert_response(text, "urgent_medical")
