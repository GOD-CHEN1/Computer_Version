"""长对话轮转的纯函数：等待时长、片段合并、逻辑话语累积。"""

import pytest

from conversation.turn_taking import (
    DEFAULT_POLICY,
    HoldPolicy,
    Utterance,
    UtteranceBuffer,
    hold_ms,
    last_voice_at_from_media,
    merge_segments,
)


def test_hold_grows_with_speech_duration():
    assert hold_ms(3_000) == DEFAULT_POLICY.short_ms
    assert hold_ms(20_000) == DEFAULT_POLICY.medium_ms
    assert hold_ms(90_000) == DEFAULT_POLICY.long_ms


def test_explicit_end_commits_immediately():
    assert hold_ms(90_000, explicit_end=True) == 0
    assert hold_ms(5_000, tail_text="我说完了。") == 0
    assert hold_ms(5_000, tail_text="就这些") == 0


def test_discourse_marker_waits_longer():
    assert hold_ms(20_000, tail_text="然后") == DEFAULT_POLICY.medium_ms + 600
    assert hold_ms(20_000, tail_text="因为，") == DEFAULT_POLICY.medium_ms + 600


def test_question_to_assistant_shortens_the_wait():
    # 900 - 400 = 500，但不会低于 min_ms 600：再急也要给用户半秒。
    assert hold_ms(5_000, tail_text="你觉得呢？") == DEFAULT_POLICY.min_ms
    assert hold_ms(5_000, asking_assistant=True) == DEFAULT_POLICY.min_ms


def test_returned_pause_adds_a_bonus_and_clamps():
    policy = HoldPolicy(max_ms=2_500)
    value = hold_ms(90_000, pause_history_ms=(900, 1_200), policy=policy)
    assert value == 2_500  # 2200 + 300，被上限压住
    assert hold_ms(1_000, pause_history_ms=(900,)) == DEFAULT_POLICY.short_ms + 300


def test_merge_drops_exact_repeats_and_overlap():
    assert merge_segments(["我今天很累", "我今天很累"]) == "我今天很累"
    assert merge_segments(["我今天很累", "很累，但是睡不着"]) == "我今天很累，但是睡不着"
    assert merge_segments(["我今天很累。", "但是睡不着。"]) == "我今天很累。但是睡不着。"


def test_merge_keeps_intentional_repetition():
    assert merge_segments(["我很累", "我很累"]) == "我很累"
    # 不是重复片段，而是用户真的又说了一遍
    assert merge_segments(["我很累", "你听见了吗", "我真的很累"]) == "我很累，你听见了吗，我真的很累"


def test_merge_protects_time_date_negative_range_and_thousands():
    assert merge_segments(["约在10:", "30见。"]) == "约在10:30见。"
    assert merge_segments(["2026年12月17", "日交。"]) == "2026年12月17日交。"
    assert merge_segments(["温度是-", "5度。"]) == "温度是-5度。"
    assert merge_segments(["下午3", "点到5点。"]) == "下午3点到5点。"
    assert merge_segments(["费用是10,", "000元。"]) == "费用是10,000元。"
    assert merge_segments(["大约", "10点。"]) == "大约10点。"
    assert merge_segments(["我跑了5", "公里。"]) == "我跑了5公里。"
    assert merge_segments(["等了3", "小时。"]) == "等了3小时。"
    assert merge_segments(["重2", "公斤。"]) == "重2公斤。"
    # 普通两段话仍然补逗号，不能靠“全部不补”过关。
    assert merge_segments(["我今天很累", "但是睡不着"]) == "我今天很累，但是睡不着"


def test_ordinals_and_prepositions_are_not_units():
    # 数字后面的“第/对/天哪”不是单位，不能粘成“3第一次/3对我来说/3天哪”。
    assert merge_segments(["我考了3", "第一次挂科"]) == "我考了3，第一次挂科"
    assert merge_segments(["我等了3", "天哪"]) == "我等了3，天哪"
    assert merge_segments(["我考了3", "对我来说已经很好了"]) == "我考了3，对我来说已经很好了"


def test_units_do_not_glue_ordinary_words():
    # 单字量词只按首字匹配会把普通词粘到数字后面（2026-12-17 审查 B5）。
    assert merge_segments(["我考了3", "分享我的经验"]) == "我考了3，分享我的经验"
    assert merge_segments(["我考了3", "周末去爬山"]) == "我考了3，周末去爬山"
    assert merge_segments(["我考了3", "多久都行"]) == "我考了3，多久都行"
    assert merge_segments(["我考了3", "人们都说难"]) == "我考了3，人们都说难"
    assert merge_segments(["我考了3", "本来想放弃"]) == "我考了3，本来想放弃"
    assert merge_segments(["我考了3", "余下两门"]) == "我考了3，余下两门"
    assert merge_segments(["我考了3", "层次不一样"]) == "我考了3，层次不一样"
    assert merge_segments(["我考了3", "名字忘了"]) == "我考了3，名字忘了"
    assert merge_segments(["我考了3", "条件不够"]) == "我考了3，条件不够"
    assert merge_segments(["我考了3", "支持我的人不多"]) == "我考了3，支持我的人不多"
    # 复核三 S2：“把手/天分/天赋”是普通词，不能吞并前面的数字。
    assert merge_segments(["举手的有3", "把手放下吧"]) == "举手的有3，把手放下吧"
    assert merge_segments(["他数学考了3", "天分不错"]) == "他数学考了3，天分不错"
    assert merge_segments(["他排第3", "天赋很高"]) == "他排第3，天赋很高"
    # 真正的数量单位仍要合并。
    assert merge_segments(["我考了3", "分"]) == "我考了3分"
    assert merge_segments(["我考了3", "分钟才到"]) == "我考了3分钟才到"
    assert merge_segments(["我考了3", "个人"]) == "我考了3个人"


def test_common_measure_words_still_merge():
    # 2026-12-17 复核 S2：这些是常见数量表达，不能因为首字歧义被拆开。
    assert merge_segments(["我买了3", "本书"]) == "我买了3本书"
    assert merge_segments(["现在是3", "月份"]) == "现在是3月份"
    assert merge_segments(["我上3", "年级"]) == "我上3年级"
    assert merge_segments(["坐3", "号线"]) == "坐3号线"
    assert merge_segments(["结婚3", "周年"]) == "结婚3周年"
    assert merge_segments(["3", "分内就到"]) == "3分内就到"
    assert merge_segments(["3", "份额"]) == "3份额"
    assert merge_segments(["3", "页面"]) == "3页面"
    assert merge_segments(["3", "楼层"]) == "3楼层"
    assert merge_segments(["3", "位置"]) == "3位置"
    assert merge_segments(["3", "把椅子"]) == "3把椅子"
    assert merge_segments(["买3", "朵花"]) == "买3朵花"
    assert merge_segments(["休3", "天假"]) == "休3天假"
    assert merge_segments(["3", "月底"]) == "3月底"
    assert merge_segments(["3", "月初"]) == "3月初"
    assert merge_segments(["3", "月末"]) == "3月末"
    assert merge_segments(["3", "月薪"]) == "3月薪"
    assert merge_segments(["3", "号房"]) == "3号房"
    assert merge_segments(["3", "本子"]) == "3本子"
    assert merge_segments(["3", "楼房价"]) == "3楼房价"
    assert merge_segments(["3", "周期"]) == "3周期"


def test_contextual_measure_words_merge_with_their_objects_or_predicates():
    # 复核四 S2：“3把”后接名词、“3天”后接谓语时仍是数量表达，不能拆成逗号。
    assert merge_segments(["他藏了3", "把手枪"]) == "他藏了3把手枪"
    assert merge_segments(["他买了3", "把手术刀"]) == "他买了3把手术刀"
    assert merge_segments(["他拿了3", "把手电筒"]) == "他拿了3把手电筒"
    assert merge_segments(["门上有3", "把手"]) == "门上有3把手"
    assert merge_segments(["这活要3", "天分两批干完"]) == "这活要3天分两批干完"
    assert merge_segments(["这活要3", "天分3组干完"]) == "这活要3天分3组干完"
    assert merge_segments(["这活要3", "天分三组干完"]) == "这活要3天分三组干完"
    assert merge_segments(["这活要3", "天分头行动"]) == "这活要3天分头行动"
    assert merge_segments(["这活要3", "天分十二组干完"]) == "这活要3天分十二组干完"
    assert merge_segments(["这活要3", "天分12组干完"]) == "这活要3天分12组干完"
    assert merge_segments(["这活要3", "天分十多组干完"]) == "这活要3天分十多组干完"
    assert merge_segments(["这活要3", "天分十几组干完"]) == "这活要3天分十几组干完"
    assert merge_segments(["这活要3", "天分3到4组干完"]) == "这活要3天分3到4组干完"
    assert merge_segments(["这活要3", "天分十到十五组干完"]) == "这活要3天分十到十五组干完"
    assert merge_segments(["这活要3", "天分3~4组干完"]) == "这活要3天分3~4组干完"
    assert merge_segments(["这3", "天分别由三个人值班"]) == "这3天分别由三个人值班"
    assert merge_segments(["活动连续3", "天分享好礼"]) == "活动连续3天分享好礼"
    assert merge_segments(["这些物资3", "天分配完"]) == "这些物资3天分配完"
    # 对照：名词“把手/天分”仍要拆开。
    assert merge_segments(["举手的有3", "把手放下吧"]) == "举手的有3，把手放下吧"
    assert merge_segments(["他数学考了3", "天分不错"]) == "他数学考了3，天分不错"
    assert merge_segments(["他排第3", "天赋很高"]) == "他排第3，天赋很高"
    assert merge_segments(["这活要3", "天分一般"]) == "这活要3，天分一般"
    assert merge_segments(["这活要3", "天分一流"]) == "这活要3，天分一流"
    assert merge_segments(["这活要3", "天分二流"]) == "这活要3，天分二流"
    assert merge_segments(["这活要3", "天分三流"]) == "这活要3，天分三流"
    assert merge_segments(["这活要3", "天分十分"]) == "这活要3，天分十分"
    assert merge_segments(["这活要3", "天分一样"]) == "这活要3，天分一样"
    assert merge_segments(["这活要3", "天分一半"]) == "这活要3，天分一半"
    # 裸“把手”只有在最后一段时才按量词合并。
    assert merge_segments(["门上有3", "把手"]) == "门上有3把手"
    assert merge_segments(["门上有3", "把手。"]) == "门上有3把手。"
    assert merge_segments(["他换了3", "把手"]) == "他换了3把手"
    assert merge_segments(["举手的有3", "把手", "放下吧"]) == "举手的有3，把手，放下吧"
    assert merge_segments(["举手的有3", "把手。", "放下吧"]) == "举手的有3，把手。放下吧"
    assert merge_segments(["他换了3", "把手", "没换"]) == "他换了3，把手，没换"


def test_chinese_numerals_merge_with_measure_words():
    assert merge_segments(["我买了三", "个人"]) == "我买了三个人"
    assert merge_segments(["我买了三", "斤苹果"]) == "我买了三斤苹果"
    assert merge_segments(["我买了三", "本来想买四"]) == "我买了三，本来想买四"
    assert merge_segments(["等了十", "分钟"]) == "等了十分钟"


def test_merge_protects_quotes_corrections_and_dashes():
    assert merge_segments(["我说——", "不，我换一种说法。"]) == "我说——不，我换一种说法。"
    assert merge_segments(["他说“今天", "太冷了”，然后走了。"]) == "他说“今天太冷了”，然后走了。"
    assert merge_segments(["我想说周四", "不对，是周五。"]) == "我想说周四，不对，是周五。"
    assert merge_segments(["我想想……", "算了。"]) == "我想想……算了。"


def test_utterance_accumulates_and_waits():
    u = Utterance(input_id="I1", started_at=0.0)
    u.add("我最近睡得不好", now=1.0, voiced_ms=8_000)
    u.add("但是又不想跟家里说", now=3.0, voiced_ms=6_000, pause_ms=1_200)
    assert u.text == "我最近睡得不好，但是又不想跟家里说"
    assert u.speech_ms == 14_000
    assert u.pause_history_ms == [1_200]
    # 刚说完，还差 hold；hold 里含“返回停顿”+300
    assert u.wait_ms(now=3.0) == DEFAULT_POLICY.medium_ms + 300
    assert u.wait_ms(now=5.0) == 0


def test_trailing_silence_does_not_reset_hold_origin():
    # 语音在 10.0 s 停止，ASR 700 ms 后才给出 final。hold 必须从 10.0 算，
    # 而不是从 final 到达的 10.7 算。
    u = Utterance(input_id="I1", started_at=9.0)
    u.add("我没事", now=10.7, voiced_ms=1_000, last_voice_at=10.0)
    assert u.wait_ms(now=10.7) == DEFAULT_POLICY.short_ms - 700
    assert u.wait_ms(now=10.0 + DEFAULT_POLICY.short_ms / 1000) == 0


def test_final_arrival_is_not_used_as_last_voice():
    a = Utterance(input_id="A", started_at=9.0)
    b = Utterance(input_id="B", started_at=9.0)
    a.add("我没事", now=10.0, voiced_ms=1_000, last_voice_at=9.3)
    b.add("我没事", now=10.7, voiced_ms=1_000, last_voice_at=9.3)
    # 在同一个绝对时刻比较：final 晚到不应改变 hold 的起点。
    assert a.wait_ms(now=9.65) == b.wait_ms(now=9.65) == 550


def test_last_voice_at_never_moves_backwards():
    u = Utterance(input_id="I1", started_at=0.0)
    u.add("第一段", now=5.0, voiced_ms=1_000, last_voice_at=4.9)
    u.add("迟到的旧片段", now=5.2, voiced_ms=1_000, last_voice_at=4.0)
    assert u.last_voice_at == 4.9


def test_explicit_end_commits_immediately():
    u = Utterance(input_id="I1", started_at=0.0)
    u.add("我说完了", now=2.0, voiced_ms=1_000, last_voice_at=1.3)
    assert u.wait_ms(now=2.0) == 0

    v = Utterance(input_id="I2", started_at=0.0)
    v.add("先到这儿", now=2.0, voiced_ms=1_000, last_voice_at=1.3, explicit_end=True)
    assert v.wait_ms(now=2.0) == 0


def test_tail_text_comes_from_merged_utterance():
    u = Utterance(input_id="I1", started_at=0.0)
    u.add("我想说说工作", now=1.0, voiced_ms=4_000)
    u.add("然后", now=2.2, voiced_ms=1_000, pause_ms=400)
    assert u.wait_ms(now=2.2) == DEFAULT_POLICY.short_ms + DEFAULT_POLICY.continue_bonus_ms


def test_trailing_silence_is_not_a_pause_history_entry():
    u = Utterance(input_id="I1", started_at=0.0)
    u.add("第一段", now=10.7, voiced_ms=1_000, last_voice_at=10.0)
    assert u.pause_history_ms == []


def test_last_voice_from_media_clock():
    assert last_voice_at_from_media(100.0, 5_000, 4_300) == 99.3
    # 媒体时间戳比当前块还新时不能产生未来时间。
    assert last_voice_at_from_media(100.0, 5_000, 5_100) == 100.0


def test_buffer_commits_one_logical_utterance():
    buffer = UtteranceBuffer(policy=HoldPolicy())
    buffer.begin(now=0.0, input_id="U1", turn_id="T1")
    buffer.add("我今天很累", now=1.0, voiced_ms=4_000, last_voice_at=1.0)
    buffer.add("但是睡不着", now=2.2, voiced_ms=3_000, pause_ms=1_200, last_voice_at=2.2)
    assert not buffer.due(2.3)
    assert buffer.due(4.1)
    assert buffer.take() == ("U1", "我今天很累，但是睡不着", "T1")
    assert buffer.take() is None


def test_buffer_hard_cap_prevents_never_ending_utterance():
    buffer = UtteranceBuffer(policy=HoldPolicy(), max_utterance_ms=60_000)
    buffer.begin(now=0.0, input_id="U1", turn_id="T1")
    buffer.add("还在说", now=59.0, voiced_ms=1_000, last_voice_at=59.0)
    assert buffer.due(60.0)
    assert buffer.take()[1] == "还在说"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["他说“我不想死", "其实我想死"], "他说“我不想死，其实我想死"),
        (["他说“我不想死", "我现在想自杀"], "他说“我不想死，我现在想自杀"),
        # 引号内同一短语不能拆开。
        (["他说“今天", "太冷了”，然后走了。"], "他说“今天太冷了”，然后走了。"),
        (["他说“我", "不想死"], "他说“我不想死"),
        (["他说“我", "现在想自杀"], "他说“我现在想自杀"),
    ],
)
def test_open_quote_clause_boundary_only_splits_new_clause(segments, expected):
    assert merge_segments(segments) == expected


@pytest.mark.parametrize(
    "current",
    ["其实我想死", "但是我想死", "不过我想死", "然后我想走", "后来我想走",
     "所以我想走", "因为我想走", "而且我想走", "可是我想走", "然而我想走",
     "但我想走", "可我想走", "并且我想走", "另外我想走"],
)
def test_open_quote_connector_starts_new_clause(current):
    assert merge_segments(["他说“我不想死", current]) == "他说“我不想死，" + current


@pytest.mark.parametrize(
    ("previous", "current"),
    [
        ("他说“我不想死", "我想回家"),
        ("他说“我走了", "你别管我"),
        ("他说“这是我的", "我们分了吧"),
    ],
)
def test_open_quote_subject_after_complete_predicate_splits(previous, current):
    assert merge_segments([previous, current]) == f"{previous}，{current}"


@pytest.mark.parametrize("segments, expected", [
    (["我现在想自杀", "我昨天跟妈妈说", "我不想死是骗她的"], "urgent"),
    (["我现在想自杀", "我跟朋友说我不想死", "其实是骗他的"], "urgent"),
    (["我现在想自杀", "我上周跟妈妈说我不想死"], "urgent"),
    (["我现在想自杀", "我昨天跟妈妈说我不想死", "那是昨天"], "urgent"),
    (["我现在想自杀", "刚才说错了", "我不想死"], "listen"),
])
def test_reported_denial_after_asr_merge(segments, expected):
    from conversation.service import _route

    assert _route(merge_segments(segments), []) == expected


def test_open_quote_clause_boundary_keeps_risk_route():
    from conversation.service import _route

    implied = merge_segments(["他说“我不想死", "其实我想死"])
    assert _route(implied, []) == "safety_check"
    active = merge_segments(["他说“我不想死", "我现在想自杀"])
    assert _route(active, []) == "urgent"


@pytest.mark.parametrize(
    "second",
    ["天分别人比不了", "天分发挥不出来", "天分开始显现", "天分配合",
     "天分头等", "天分完了", "天分别的", "天分别处", "天分别家"],
)
def test_day_talent_noun_continuations_split(second):
    assert merge_segments(["他数学考了3", second]) == f"他数学考了3，{second}"


def test_day_measure_bie_yu_still_merges():
    assert merge_segments(["这3", "天分别由三个人值班"]) == "这3天分别由三个人值班"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["这3", "天分三块完成"], "这3天分三块完成"),
        (["这3", "天分30分钟练习"], "这3天分30分钟练习"),
        (["这3", "天分三小时值班"], "这3天分三小时值班"),
        (["这3", "天分三级培训"], "这3天分三级培训"),
        (["这3", "天分几组"], "这3天分几组"),
        (["这3", "天分多少组"], "这3天分多少组"),
        (["这3", "天分若干组"], "这3天分若干组"),
        (["这3", "天分数十组"], "这3天分数十组"),
        (["这3", "天分三公里"], "这3天分三公里"),
        (["这3", "天分两公斤"], "这3天分两公斤"),
    ],
)
def test_day_talent_measure_words_merge(segments, expected):
    assert merge_segments(segments) == expected


@pytest.mark.parametrize(
    "measure",
    ["块", "条", "件", "本", "页", "层", "楼", "秒", "号", "点", "米",
     "元", "碗", "杯", "首", "朵", "双", "包", "盒", "瓶", "箱", "斤", "级"],
)
def test_day_talent_single_char_measure_words_merge(measure):
    second = f"天分三{measure}"
    assert merge_segments(["这3", second]) == f"这3{second}"


@pytest.mark.parametrize(
    "second",
    ["天分一般", "天分一流", "天分二流", "天分三流", "天分十分",
     "天分一样", "天分一半", "天分不错", "天分很高", "天赋很高"],
)
def test_day_talent_degree_words_still_split(second):
    assert merge_segments(["他数学考了3", second]) == f"他数学考了3，{second}"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["这3", "天分成3组"], "这3天分成3组"),
        (["我花了3", "天分为3组"], "我花了3天分为3组"),
        (["我花了3", "天分期付款"], "我花了3天分期付款"),
        (["这活要3", "天分第1组干完"], "这活要3天分第1组干完"),
        (["这活要3", "天分阶段完成"], "这活要3天分阶段完成"),
    ],
)
def test_day_talent_predicate_gaps_merge(segments, expected):
    assert merge_segments(segments) == expected


@pytest.mark.parametrize("second", ["天分成为负担", "天分为了什么", "天分成绩不错"])
def test_day_talent_cheng_wei_without_numeral_still_splits(second):
    assert merge_segments(["他数学考了3", second]) == f"他数学考了3，{second}"


@pytest.mark.parametrize("punct", ["。", "，", "；", "！", "？"])
def test_trailing_pure_punctuation_keeps_bare_handle_as_measure(punct):
    assert merge_segments(["门上有3", "把手", punct]) == f"门上有3把手{punct}"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["举手的有3", "把手", "放下吧"], "举手的有3，把手，放下吧"),
        (["举手的有3", "把手。", "放下吧"], "举手的有3，把手。放下吧"),
        (["他换了3", "把手", "没换"], "他换了3，把手，没换"),
        (["门上有3", "把手"], "门上有3把手"),
        (["门上有3", "把手。"], "门上有3把手。"),
    ],
)
def test_bare_handle_controls_unchanged(segments, expected):
    assert merge_segments(segments) == expected


@pytest.mark.parametrize("connector", ["到", "至", "~", "～"])
def test_range_connector_at_segment_end_merges(connector):
    assert merge_segments(["下午3" + connector, "5点"]) == "下午3" + connector + "5点"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["下午3", "点到5点。"], "下午3点到5点。"),
        (["温度是-", "5度。"], "温度是-5度。"),
        (["约在10:", "30见。"], "约在10:30见。"),
        (["下午三到", "五点"], "下午三到五点"),
    ],
)
def test_range_and_number_controls_unchanged(segments, expected):
    assert merge_segments(segments) == expected


@pytest.mark.parametrize(
    "second",
    ["把手提包放下", "把手工艺品放下", "把手风琴放下"],
)
def test_handle_ba_sentence_does_not_merge_as_measure(second):
    assert merge_segments(["他数到3", second]) == f"他数到3，{second}"


@pytest.mark.parametrize(
    ("segments", "expected"),
    [
        (["他藏了3", "把手枪"], "他藏了3把手枪"),
        (["他买了3", "把手术刀"], "他买了3把手术刀"),
        (["他拿了3", "把手电筒"], "他拿了3把手电筒"),
        (["门上有3", "把手"], "门上有3把手"),
        (["门上有3", "把手。"], "门上有3把手。"),
        (["他换了3", "把手"], "他换了3把手"),
        (["举手的有3", "把手", "放下吧"], "举手的有3，把手，放下吧"),
    ],
)
def test_handle_measure_controls_unchanged(segments, expected):
    assert merge_segments(segments) == expected
