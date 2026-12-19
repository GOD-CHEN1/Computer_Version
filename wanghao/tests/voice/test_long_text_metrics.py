"""T1 长文本指标：纯函数与合成音频，不联网、不调用 TTS。"""

import pytest

# CI 的最小测试环境未安装 numpy；指标测试应跳过，而不是让整个 pytest 收集失败。
np = pytest.importorskip("numpy", reason="长文本指标需要 numpy")

from wanghao.tools.voice import long_text_eval as m


def _tone_wav(tmp_path, *, lead=0.5, speech=1.0, gap=0.6,
              tail=0.5, hz=220.0) -> tuple:
    sr = 22050
    total = lead + speech + gap + speech + tail
    t = np.arange(int(sr * total)) / sr
    y = np.zeros_like(t, dtype=np.float32)
    first = int(sr * lead)
    second = int(sr * (lead + speech + gap))
    n = int(sr * speech)
    y[first:first + n] = 0.25 * np.sin(2 * np.pi * hz * t[first:first + n])
    y[second:second + n] = 0.25 * np.sin(2 * np.pi * hz * t[second:second + n])
    path = tmp_path / "tone.wav"
    m.save_wav(path, y, sr)
    return path, total


def test_synthetic_tone_pause_and_rate(tmp_path):
    path, _ = _tone_wav(tmp_path)
    row = m.analyse_paragraph(path, "你好世界")

    assert row["chars"] == 4
    assert row["pause_count"] == 1
    assert 0.5 <= row["longest_pause_s"] <= 0.65
    # 去掉首尾静音后，2 s 语音 + 约 0.6 s 停顿
    assert 2.4 <= row["duration_s"] <= 2.8
    assert 0.9 * 220 <= row["f0_median_hz"] <= 1.05 * 220
    assert row["f0_drift_hz"] < 5.0


def test_estimate_f0_is_not_octave_low():
    # 朴素自相关容易把 220 Hz 判成 110 Hz；YIN 版本必须落在 220 附近。
    sr = 22050
    t = np.arange(sr * 2) / sr
    y = (0.25 * np.sin(2 * np.pi * 220.0 * t)).astype(np.float32)
    _, f0 = m.estimate_f0(y, sr)
    voiced = f0[~np.isnan(f0)]
    assert len(voiced) > 100
    assert 0.9 * 220 <= float(np.median(voiced)) <= 1.05 * 220


def test_silent_file_raises(tmp_path):
    sr = 22050
    path = tmp_path / "silence.wav"
    m.save_wav(path, np.zeros(sr, dtype=np.float32), sr)
    try:
        m.analyse_paragraph(path, "你好")
    except ValueError as exc:
        assert "没有检测到语音" in str(exc)
    else:
        raise AssertionError("静音文件应当报错")


def test_evaluate_marks_pass_and_check():
    good = {"f0_drift_max_hz": 5.0, "longest_pause_s": 1.0,
            "final_level_rel_db_median": -5.0}
    assert m.evaluate(good)["status"] == "pass_without_asr"
    bad = {"f0_drift_max_hz": 40.0, "longest_pause_s": 1.0,
           "final_level_rel_db_median": -5.0}
    assert m.evaluate(bad)["status"] == "check"


def test_evaluate_requires_cer_before_a_full_pass():
    row = {"f0_drift_max_hz": 5.0, "longest_pause_s": 1.0,
           "final_level_rel_db_median": -5.0, "cer": 0.03}
    passed = m.evaluate(row)
    assert passed["status"] == "pass"
    assert passed["checks"]["cer"] is True

    noisy = {**row, "cer": 0.2}
    failed = m.evaluate(noisy)
    assert failed["status"] == "check"
    assert failed["checks"]["cer"] is False


def test_cer_ignores_punctuation_and_whitespace():
    assert m.cer("你好，世界。", "你好 世界") == 0.0
    assert m.cer("你好世界", "你坏世界") == 0.25
    assert m.cer("你好世界", "") == 1.0
    assert m.cer("", "你好") is None


def test_asr_summary_separates_failed_partial_and_complete():
    empty = m._asr_summary([], {"asr": "not_run", "reason": "x"}, 0)
    assert empty["overall"] == "no_rows"

    failed = m._asr_summary([{"cer": None}, {"cer": None}],
                            {"asr": "ok", "backend": "faster-whisper"}, 2)
    assert failed["asr"] == "failed"
    assert failed["overall"] == "incomplete_without_asr"

    partial = m._asr_summary([{"cer": 0.1}, {"cer": None}], {"asr": "ok"}, 1)
    assert partial["asr"] == "partial"
    assert partial["overall"] == "incomplete_with_asr_gaps"

    complete = m._asr_summary([{"cer": 0.1}],
                              {"asr": "ok", "backend": "faster-whisper", "model": "m"}, 0)
    assert complete["asr"] == "ok"
    assert complete["overall"] == "complete"


def test_resolve_asr_uses_the_first_installed_backend(monkeypatch):
    monkeypatch.setattr(m, "_asr_available", lambda: ["faster-whisper"])
    monkeypatch.setattr(m, "load_asr",
                        lambda name, model, language: (lambda path: "你好，世界。"))
    transcribe, status = m.resolve_asr("auto")
    assert transcribe("unused.wav") == "你好，世界。"
    assert status["asr"] == "ok"
    assert status["backend"] == "faster-whisper"


def test_model_label_hides_absolute_path():
    assert m._model_label("/Users/someone/models/faster-whisper-large-v3") == "faster-whisper-large-v3"
    assert m._model_label("large-v3") == "large-v3"


def test_model_label_handles_windows_paths_on_any_platform():
    assert m._model_label(r"C:\models\faster-whisper-large-v3") == "faster-whisper-large-v3"
    assert m._model_label("C:/models/faster-whisper-large-v3/") == "faster-whisper-large-v3"
    assert m._model_label(r"C:\models/mixed\faster-whisper-large-v3") == "faster-whisper-large-v3"
    assert m._model_label(r"\\server\share\models\faster-whisper-large-v3") == "faster-whisper-large-v3"
    assert m._model_label("/opt/models/whisper-large-v3/") == "whisper-large-v3"


def test_model_label_keeps_repository_identifier():
    assert m._model_label("Systran/faster-whisper-large-v3") == "Systran/faster-whisper-large-v3"


@pytest.mark.parametrize("root", ["/", "C:/", "C:\\", "C:", r"\\server\share", "//server/share/"])
def test_resolve_asr_reports_anonymous_model_for_bare_root(monkeypatch, root):
    monkeypatch.setattr(m, "load_asr", lambda *_: lambda _: "")
    _, status = m.resolve_asr("faster-whisper", root)
    assert status == {"asr": "ok", "backend": "faster-whisper", "model": "本地模型"}


def test_model_label_preserves_identifiers_and_names_existing_local_dirs(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "models" / "checkpoint").mkdir(parents=True)
    assert m._model_label("models/checkpoint") == "checkpoint"
    assert m._model_label("//server/share/models/checkpoint") == "checkpoint"
    assert m._model_label("org/missing-checkpoint") == "org/missing-checkpoint"
    assert m._model_label("") == ""


def test_resolve_asr_reports_missing_backend(monkeypatch):
    monkeypatch.setattr(m, "_asr_available", lambda: [])
    transcribe, status = m.resolve_asr("auto")
    assert transcribe is None
    assert status["asr"] == "not_run"
    assert "安装" in status["reason"]


def test_resolve_asr_scrubs_absolute_paths(monkeypatch):
    def boom(name, model, language):
        raise OSError(r"cannot load C:\Users\someone\models\fw from /mnt/data1/home/wh/models")
    monkeypatch.setattr(m, "load_asr", boom)
    transcribe, status = m.resolve_asr("faster-whisper")
    assert transcribe is None
    reason = status["reason"]
    assert "C:\\Users" not in reason
    assert "/mnt/data1" not in reason
    assert "<路径>" in reason
    assert "OSError" in reason
    assert "faster-whisper" in reason


def test_scrub_paths_covers_windows_unc_and_home():
    text = m._scrub_paths(r"C:\models\x \\server\share\y /home/wh/z ~/local/w")
    assert "C:\\models" not in text
    assert "server" not in text
    assert "/home/wh" not in text
    assert "local" not in text
    assert text.count("<路径>") == 4


@pytest.mark.parametrize("model_path", ["/srv/team/models/fw", "//server/share/models/fw"])
def test_resolve_asr_error_hides_srv_and_forward_unc_paths(monkeypatch, model_path):
    def fail_load(*_):
        raise OSError(f"cannot load {model_path} (see https://example.org/models)")

    monkeypatch.setattr(m, "load_asr", fail_load)
    _, status = m.resolve_asr("faster-whisper")
    assert status == {
        "asr": "not_run",
        "reason": "ASR 加载失败：faster-whisper: OSError: cannot load <路径> (see https://example.org/models)",
    }


def test_scrub_paths_handles_quoted_and_spaced_paths():
    # 带空格/中文引号的路径要整段替换，不能只洗到第一个空格。
    cases = [
        ('cannot load "C:\\Users\\Wang Hao\\My Models\\fw"', "Hao"),
        ("cannot load 'C:\\Users\\Wang Hao\\My Models\\fw'", "Hao"),
        ("cannot load “C:\\Users\\Wang Hao\\My Models\\fw”", "Hao"),
        ("cannot load '/home/wang hao/My Models/fw'", "hao"),
        (r"cannot load C:\Users\Wang Hao\My Models\fw (missing)", "Hao"),
    ]
    for text, leaked in cases:
        out = m._scrub_paths(text)
        assert leaked not in out, out
        assert "My Models" not in out, out
        assert "<路径>" in out, out


def test_resolve_asr_preserves_help_link_after_local_path(monkeypatch):
    def fail_load(*_):
        raise OSError('missing //server/share/fw (https://docs.example.org/models/-//v2)')

    monkeypatch.setattr(m, "load_asr", fail_load)
    _, status = m.resolve_asr("faster-whisper")
    assert status["reason"].endswith("OSError: missing <路径> (https://docs.example.org/models/-//v2)")


@pytest.mark.parametrize("value", [
    "/srv/private/model", "%2Fsrv%2Fprivate%2Fmodel", r"C:\work\model", "C%3A%5Cwork%5Cmodel",
    "%2F%2Fprivate-server%2Fshare%2Fmodel", "//private-server/share/model", "%2FVolumes%2Fprivate%2Ffw",
    "/srv/team/models/name=private", "%252Fsrv%252Fteam%252Fmodel",
])
def test_scrub_paths_hides_local_url_arguments_without_changing_other_fields(value):
    text = f'/srv/private/fw "https://docs.example.org/a/-//b?mode=a%2Bb&model={value}&mode=next#help"'
    assert m._scrub_paths(text) == (
        '<路径> "https://docs.example.org/a/-//b?mode=a%2Bb&model=<路径>&mode=next#help"'
    )


@pytest.mark.parametrize("value", [r"C:\work\model", "C%3A%5Cwork%5Cmodel", "%2Fsrv%2Fteam%2Fmodel"])
def test_scrub_paths_hides_local_path_inside_url_path(value):
    assert m._scrub_paths(f"https://docs.example.org/open/{value}?mode=read") == (
        "https://docs.example.org/open/<路径>?mode=read"
    )


@pytest.mark.parametrize("text", [
    "see https://docs.example.org/private/help",
    "https://docs.example.org/data/123",
    "https://docs.example.org/help?next=/docs",
    "见https://docs.example.org/models/-//v2",
    "见（https://docs.example.org/private/help）",
    "https://docs.example.org/home/guide",
    "https://docs.example.org/Users/foo/guide",
    "https://docs.example.org/private/help?x=1#y",
    "https://docs.example.org/en/docs/guide?model=small&lang=zh#top",
    "[help](https://docs.example.org/models/fw)",
])
def test_scrub_paths_preserves_public_help_links(text):
    assert m._scrub_paths(text) == text


def test_scrub_paths_hides_forward_unc_in_url_path_and_volumes_paths():
    assert m._scrub_paths("https://docs.example.org/open//server/share/model") == (
        "https://docs.example.org/open/<路径>"
    )
    assert m._scrub_paths("https://docs.example.org/open/%5C%5Cserver%5Cshare%5Cmodel") == (
        "https://docs.example.org/open/<路径>"
    )
    assert m._scrub_paths("https://docs.example.org/open/%2FVolumes%2Fprivate%2Ffw") == (
        "https://docs.example.org/open/<路径>"
    )
    assert m._scrub_paths("cannot load /Volumes/MyPassport/models/fw") == "cannot load <路径>"
    assert m._scrub_paths(
        "https://docs.example.org/help?model=%2FVolumes%2Fprivate%2Ffw&next=/docs"
    ) == "https://docs.example.org/help?model=<路径>&next=/docs"


def test_synthesize_paragraph_scrubs_failure_paths(monkeypatch, tmp_path):
    def boom(*args, **kwargs):
        raise OSError(r"cannot open C:\Users\Wang Hao\My Models\fw")
    monkeypatch.setattr(m.lab, "synthesize_text", boom)
    with pytest.raises(RuntimeError) as excinfo:
        m.synthesize_paragraph("你好。", "B", "neutral", tmp_path / "x.wav", retries=1)
    message = str(excinfo.value)
    assert "Hao" not in message and "My Models" not in message
    assert "<路径>" in message


def test_resolve_asr_off_never_touches_imports(monkeypatch):
    def boom():
        raise AssertionError("--asr off 不应探测 ASR 后端")
    monkeypatch.setattr(m, "_asr_available", boom)
    transcribe, status = m.resolve_asr("off")
    assert transcribe is None
    assert status["asr"] == "not_run"


def test_report_states_audio_coverage(tmp_path):
    row = {
        "text": "A", "voice": "B", "condition": "neutral", "chars": 100,
        "duration_s": 20.0, "cps": 5.0, "pause_count": 3, "pause_total_s": 2.0,
        "longest_pause_s": 0.8, "f0_median_hz": 200.0, "f0_drift_max_hz": 4.0,
        "f0_drift_max_st": 0.3, "final_level_rel_db_median": -5.0,
        "cer": 0.02,
        "evaluation": {"status": "check", "checks": {
            "f0_drift": True, "longest_pause": False,
            "final_level": True, "cer": False}},
    }
    payload = {
        "generated_at": "2026-12-10T00:00:00", "engine": "test", "gap_ms": 250.0,
        "texts": [{"id": "A", "title": "标题", "style": "叙事"}], "conditions": ["neutral"],
        "status": {"asr": "ok", "backend": "faster-whisper", "model": "large-v3"},
        "coverage": {"requested": 12, "rendered": 1,
                     "skipped_missing_audio": [{"key": "B_calm_B", "reason": "段落 WAV 不全"}]},
        "errors": [], "rows": [row],
        "summary": [{"voice": "B", "condition": "neutral", "n": 1, "cps": 5.0,
                     "pause_count": 3, "longest_pause_s": 0.8, "f0_median_hz": 200.0,
                     "f0_drift_max_hz": 4.0, "final_level_rel_db_median": -5.0,
                     "cer_mean": 0.02, "cer_n": 1}],
    }
    path = tmp_path / "report.md"
    m.write_report(path, payload)
    text = path.read_text(encoding="utf-8")
    assert "覆盖：1/12 个组合" in text
    assert "缺段落 WAV 未跑：B_calm_B" in text
    assert "| 2.0% |" in text
    assert "| 停顿、CER |" in text


def test_aggregate_adds_gap_between_paragraphs():
    paragraphs = [
        {"duration_s": 10.0, "chars": 50, "pause_count": 3, "pause_total_s": 2.0,
         "longest_pause_s": 0.8, "f0_median_hz": 200.0, "f0_drift_hz": 4.0,
         "f0_drift_st": 0.3, "f0_voiced_ratio": 0.6, "final_level_rel_db": -5.0},
        {"duration_s": 10.0, "chars": 50, "pause_count": 2, "pause_total_s": 1.0,
         "longest_pause_s": 0.6, "f0_median_hz": 210.0, "f0_drift_hz": 6.0,
         "f0_drift_st": 0.5, "f0_voiced_ratio": 0.7, "final_level_rel_db": -7.0},
    ]
    row = m.aggregate(paragraphs, gap_ms=250)
    assert row["duration_s"] == 20.25
    assert row["chars"] == 100
    assert row["longest_pause_s"] == 0.8
    assert row["f0_drift_max_hz"] == 6.0
