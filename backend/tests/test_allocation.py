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
