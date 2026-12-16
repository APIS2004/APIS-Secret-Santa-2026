import pytest

from app.services.allocation import AllocationError, Participant, generate_assignments, validate_assignments

SIZES = [2, 3, 5, 10, 50, 100, 175]


def people(n, depts=None):
    return [Participant(id=i + 1, department=(depts[i % len(depts)] if depts else None)) for i in range(n)]


def check(ps, mapping, **kw):
    assert validate_assignments(ps, mapping, **kw) == []
    ids = {p.id for p in ps}
    assert set(mapping) == ids
    assert set(mapping.values()) == ids
    assert all(s != r for s, r in mapping.items())


@pytest.mark.parametrize("n", SIZES)
def test_mutual_pairs_allowed(n):
    ps = people(n)
    for _ in range(20):
        check(ps, generate_assignments(ps, allow_mutual_pairs=True), allow_mutual_pairs=True)


@pytest.mark.parametrize("n", [s for s in SIZES if s >= 3])
def test_no_mutual_pairs(n):
    ps = people(n)
    for _ in range(20):
        m = generate_assignments(ps, allow_mutual_pairs=False)
        check(ps, m, allow_mutual_pairs=False)
        assert not any(m[r] == s for s, r in m.items())


@pytest.mark.parametrize("n", [0, 1])
def test_too_few_blocked(n):
    with pytest.raises(AllocationError):
        generate_assignments(people(n), allow_mutual_pairs=True)


def test_two_people_need_mutual_pairs():
    with pytest.raises(AllocationError):
        generate_assignments(people(2), allow_mutual_pairs=False)


@pytest.mark.parametrize("n", [6, 30, 175])
def test_department_restriction(n):
    ps = people(n, depts=["Finance", "Sales", "IT", "HR"])
    for _ in range(10):
        m = generate_assignments(ps, avoid_same_department=True)
        check(ps, m, avoid_same_department=True)
        by = {p.id: p for p in ps}
        assert all(by[s].department != by[r].department for s, r in m.items())


def test_department_restriction_impossible():
    # Majority department: 6 of 8 in Sales cannot all give outside Sales.
    ps = people(8, depts=["Sales", "Sales", "Sales", "IT"])
    with pytest.raises(AllocationError):
        generate_assignments(ps, avoid_same_department=True)


def test_department_restriction_tight_but_possible():
    # Exactly half in one department: possible only with careful matching.
    ps = [Participant(i, "Sales" if i <= 4 else f"D{i}") for i in range(1, 9)]
    m = generate_assignments(ps, avoid_same_department=True)
    check(ps, m, avoid_same_department=True)


def test_validator_catches_problems():
    ps = people(3)
    assert validate_assignments(ps, {1: 1, 2: 3, 3: 2}, allow_mutual_pairs=True)  # self
    assert validate_assignments(ps, {1: 2, 2: 2, 3: 1}, allow_mutual_pairs=True)  # duplicate recipient
    assert validate_assignments(ps, {1: 2, 2: 1}, allow_mutual_pairs=True)  # missing participant
    assert validate_assignments(people(4), {1: 2, 2: 1, 3: 4, 4: 3}, allow_mutual_pairs=False)  # mutual


def test_duplicate_participants_rejected():
    with pytest.raises(AllocationError):
        generate_assignments([Participant(1), Participant(1), Participant(2)], allow_mutual_pairs=True)


def test_gmail_provider_sends_raw_message(monkeypatch):
    import base64
    import json

    from app.core.config import Settings
    from app.services.email import providers

    calls = []

    class Resp:
        def __init__(self, body):
            self.body = body

        def read(self):
            return json.dumps(self.body).encode()

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake_urlopen(req, timeout, context):
        calls.append(req)
        if req.full_url.endswith("/token"):
            return Resp({"access_token": "at", "expires_in": 3600})
        return Resp({"id": "gmail-123"})

    monkeypatch.setattr(providers.urllib.request, "urlopen", fake_urlopen)
    providers.GmailApiProvider._token.clear()
    s = Settings(email_provider="gmail", gmail_client_id="c", gmail_client_secret="s", gmail_refresh_token="r",
                 email_from_address="hr@apistest.in")
    mid = providers.get_provider(s).send(providers.OutgoingEmail("a@apistest.in", "Hi", "<p>x</p>", "x", "k1"))
    assert mid == "gmail-123" and len(calls) == 2
    raw = base64.urlsafe_b64decode(json.loads(calls[1].data)["raw"]).decode()
    assert "To: a@apistest.in" in raw and "hr@apistest.in" in raw
    assert calls[1].headers["Authorization"] == "Bearer at"


# ---------------------------------------------------------------- "do not pair" rules and repair

from app.services.allocation import exclusion_set, repair_after_withdrawal  # noqa: E402


@pytest.mark.parametrize("n", [5, 10, 94])
def test_exclusions_respected_both_ways(n):
    ps = people(n)
    rules = exclusion_set([(1, 2), (3, 1)])
    for _ in range(30):
        m = generate_assignments(ps, excluded=rules)
        check(ps, m, excluded=rules)
        assert all(frozenset((s, r)) not in rules for s, r in m.items())


def test_exclusions_impossible_reported():
    ps = people(3)
    # Person 1 may give to nobody.
    with pytest.raises(AllocationError, match="do not pair"):
        generate_assignments(ps, excluded=exclusion_set([(1, 2), (1, 3)]))


def test_validator_catches_broken_exclusion():
    ps = people(3)
    assert 'A "do not pair" rule is broken.' in validate_assignments(ps, {1: 2, 2: 3, 3: 1}, excluded=exclusion_set([(1, 2)]))


@pytest.mark.parametrize("n", [4, 5, 10, 94])
def test_repair_changes_only_the_leavers_santa(n):
    ps = people(n)
    for _ in range(20):
        m = generate_assignments(ps)
        leaver = 2
        new = repair_after_withdrawal(ps, m, leaver)
        rest = [p for p in ps if p.id != leaver]
        check(rest, new)
        changed = [s for s in new if m[s] != new[s]]
        santa_of_leaver = next(s for s, r in m.items() if r == leaver)
        assert changed == [santa_of_leaver] and new[santa_of_leaver] == m[leaver]


def test_repair_swaps_when_the_simple_fix_breaks_a_rule():
    ps = people(7)
    m = {1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 1}
    rules = exclusion_set([(1, 3)])  # 1 cannot take over 2's recipient (3)
    new = repair_after_withdrawal(ps, m, 2, excluded=rules)
    check([p for p in ps if p.id != 2], new, excluded=rules)
    assert sum(1 for s in new if m[s] != new[s]) == 2


def test_repair_refuses_when_too_few_remain():
    ps = people(3)
    with pytest.raises(AllocationError, match="Too few"):
        repair_after_withdrawal(ps, {1: 2, 2: 3, 3: 1}, 2)


def test_large_group_matching_does_not_use_recursion():
    """ALG-01: the fallback matcher once recursed per participant and failed at about 1,000 people.

    Run it under a recursion limit only a little above the current stack depth: any recursive
    path search fails at once, the iterative one does not care.
    """
    import inspect
    import sys

    from app.services.allocation import _random_matching

    ps = people(1200, depts=["Finance", "Sales", "IT", "HR"])
    old = sys.getrecursionlimit()
    sys.setrecursionlimit(len(inspect.stack()) + 60)
    try:
        m = _random_matching(ps, avoid_same_department=True)
    finally:
        sys.setrecursionlimit(old)
    assert m is not None
    check(ps, m, avoid_same_department=True, allow_mutual_pairs=True)  # the caller filters mutual pairs


def test_matching_still_finds_the_tight_solution():
    # Exactly half in one department: every Sales person must give outside and receive from outside.
    from app.services.allocation import _random_matching

    ps = [Participant(i, "Sales" if i <= 300 else f"D{i}") for i in range(1, 601)]
    for _ in range(3):
        m = _random_matching(ps, avoid_same_department=True)
        assert m is not None
        check(ps, m, avoid_same_department=True, allow_mutual_pairs=True)  # the caller filters mutual pairs
