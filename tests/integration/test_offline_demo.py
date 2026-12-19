import os
import sys
from unittest.mock import Mock

import pytest

import app
from tools import run_local_demo as demo


def test_offline_bypasses_credentials_and_media(monkeypatch):
    monkeypatch.delenv("VOICE_ASR_BACKEND", raising=False)
    discover = Mock(side_effect=AssertionError("must not inspect credentials"))
    create = Mock()
    monkeypatch.setattr(demo, "discover_creds", discover)
    monkeypatch.setattr(demo, "choose_port", lambda *args: 8475)
    monkeypatch.setattr(app, "create_app", create)
    monkeypatch.setattr(sys, "argv", ["start-psyche.py", "--offline", "--no-open"])
    demo.main()
    discover.assert_not_called()
    assert "VOICE_ASR_BACKEND" not in os.environ
    config, = create.call_args.args
    assert config["DIALOGUE_PROVIDER"] is config["VISION_ENABLED"] is False
    assert config["MEDIA"].open_asr is config["MEDIA"].synthesize is None
    create.return_value.run.assert_called_once_with(
        host="127.0.0.1", port=8475, debug=False, use_reloader=False
    )


def test_offline_rejects_explicit_credentials(monkeypatch):
    monkeypatch.setattr(sys, "argv", ["start-psyche.py", "--offline", "--creds", "example.csv"])
    with pytest.raises(SystemExit) as error:
        demo.main()
    assert error.value.code == 2
