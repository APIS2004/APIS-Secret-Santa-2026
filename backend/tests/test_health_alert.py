"""OBS-01: the health alert tells HR once when the site goes down, once when it is back, and when emails fail."""

import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location("health_alert", Path(__file__).resolve().parents[1] / "scripts" / "health_alert.py")
health_alert = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(health_alert)


def test_alerts_once_when_down_and_once_when_back(tmp_path):
    state, mails = tmp_path / "s.json", []
    send = lambda subject, body: mails.append(subject)  # noqa: E731
    for _ in range(2):
        assert health_alert.run_once(state, False, 0, send) == []  # one or two blips: no alarm
    assert health_alert.run_once(state, False, 0, send) == ["Secret Santa is not responding"]
    assert health_alert.run_once(state, False, None, send) == []  # still down: not repeated
    assert health_alert.run_once(state, True, 0, send) == ["Secret Santa is back up"]
    assert health_alert.run_once(state, True, 0, send) == []
    assert mails == ["Secret Santa is not responding", "Secret Santa is back up"]


def test_alerts_when_failed_emails_go_up(tmp_path):
    state, bodies = tmp_path / "s.json", []
    send = lambda subject, body: bodies.append((subject, body))  # noqa: E731
    assert health_alert.run_once(state, True, 2, send) == ["Secret Santa: 2 email(s) failed"]
    assert health_alert.run_once(state, True, 2, send) == []  # same failures: quiet
    assert health_alert.run_once(state, True, 0, send) == []  # HR retried them
    assert health_alert.run_once(state, True, 1, send) == ["Secret Santa: 1 email(s) failed"]
    assert all("@" not in body for _, body in bodies)  # counts only, never who


def test_real_check_and_email_through_the_outbox(client, tmp_path):
    from tests.conftest import outbox_messages

    assert health_alert.count_failed_emails() == 0
    send = health_alert.email_sender(["hr.alerts@apistest.in"])
    for _ in range(3):
        health_alert.run_once(tmp_path / "s.json", False, health_alert.count_failed_emails(), send)
    msgs = outbox_messages()
    assert len(msgs) == 1 and "Secret Santa is not responding" in msgs[0] and "hr.alerts@apistest.in" in msgs[0]
