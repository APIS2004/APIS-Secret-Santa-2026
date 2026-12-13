"""Secret Santa allocation engine.

Randomised selection, deterministic validation. Works on plain participant records so it
can be tested without a database.
"""

from dataclasses import dataclass
import secrets

_rng = secrets.SystemRandom()


@dataclass(frozen=True)
class Participant:
    id: int
    department: str | None = None


class AllocationError(ValueError):
    pass


def _dept(p: Participant) -> str:
    return (p.department or "").strip().lower()


def _allowed(santa: Participant, recipient: Participant, avoid_same_department: bool) -> bool:
    if santa.id == recipient.id:
        return False
    if avoid_same_department and _dept(santa) and _dept(santa) == _dept(recipient):
        return False
    return True


def minimum_participants(allow_mutual_pairs: bool) -> int:
    return 2 if allow_mutual_pairs else 3


def _single_cycle(people: list[Participant]) -> dict[int, int]:
    """Sattolo's algorithm: a uniformly random permutation that is one cycle through everyone."""
    order = list(people)
    _rng.shuffle(order)
    return {order[i].id: order[(i + 1) % len(order)].id for i in range(len(order))}


def _random_derangement(people: list[Participant]) -> dict[int, int]:
    ids = [p.id for p in people]
    recipients = list(ids)
    while True:  # expected ~e attempts
        _rng.shuffle(recipients)
        if all(a != b for a, b in zip(ids, recipients)):
            return dict(zip(ids, recipients))


def _random_matching(people: list[Participant], avoid_same_department: bool) -> dict[int, int] | None:
    """Kuhn's augmenting-path matching with shuffled edge order. Finds a perfect matching if one exists."""
    by_id = {p.id: p for p in people}
    adj: dict[int, list[int]] = {}
    for s in people:
        options = [r.id for r in people if _allowed(s, r, avoid_same_department)]
        _rng.shuffle(options)
        adj[s.id] = options
    match_of_recipient: dict[int, int] = {}

    def try_assign(santa_id: int, seen: set[int]) -> bool:
        for r in adj[santa_id]:
            if r in seen:
                continue
            seen.add(r)
            if r not in match_of_recipient or try_assign(match_of_recipient[r], seen):
                match_of_recipient[r] = santa_id
                return True
        return False

    santas = list(by_id)
    _rng.shuffle(santas)
    for s in santas:
        if not try_assign(s, set()):
            return None
    return {santa: recipient for recipient, santa in match_of_recipient.items()}


def _has_mutual_pair(mapping: dict[int, int]) -> bool:
    return any(mapping.get(r) == s for s, r in mapping.items())


def generate_assignments(
    participants: list[Participant],
    *,
    allow_mutual_pairs: bool = False,
    avoid_same_department: bool = False,
    max_attempts: int = 5000,
) -> dict[int, int]:
    """Return {santa_id: recipient_id}. Raises AllocationError when no valid mapping exists."""
    ids = [p.id for p in participants]
    if len(ids) != len(set(ids)):
        raise AllocationError("Duplicate participants supplied.")
    need = minimum_participants(allow_mutual_pairs)
    if len(participants) < need:
        raise AllocationError(f"At least {need} approved participants are required.")

    if not avoid_same_department:
        mapping = _random_derangement(participants) if allow_mutual_pairs else _single_cycle(participants)
    else:
        mapping = None
        # Fast path: random single cycles respecting departments (no mutual pairs by construction).
        for _ in range(max_attempts):
            candidate = _single_cycle(participants)
            by_id = {p.id: p for p in participants}
            if all(_allowed(by_id[s], by_id[r], True) for s, r in candidate.items()):
                mapping = candidate
                break
        if mapping is None:
            # Fallback: perfect matching on the allowed graph, rejecting mutual pairs if required.
            for _ in range(max_attempts):
                candidate = _random_matching(participants, True)
                if candidate is None:
                    break  # no perfect matching exists at all
                if allow_mutual_pairs or not _has_mutual_pair(candidate):
                    mapping = candidate
                    break
        if mapping is None:
            raise AllocationError(
                "No valid assignment exists with the same-department restriction. "
                "One department is too large relative to the rest; turn the restriction off or review participants."
            )

    problems = validate_assignments(
        participants, mapping, allow_mutual_pairs=allow_mutual_pairs, avoid_same_department=avoid_same_department
    )
    if problems:
        raise AllocationError("Generated mapping failed validation: " + "; ".join(problems))
    return mapping


def validate_assignments(
    participants: list[Participant],
    mapping: dict[int, int],
    *,
    allow_mutual_pairs: bool = False,
    avoid_same_department: bool = False,
) -> list[str]:
    """Return a list of human-readable problems; empty means valid."""
    problems: list[str] = []
    ids = {p.id for p in participants}
    by_id = {p.id: p for p in participants}
    santas = list(mapping.keys())
    recipients = list(mapping.values())

    if set(santas) != ids:
        problems.append("Not every participant is a Santa exactly once.")
    if len(recipients) != len(set(recipients)):
        problems.append("A recipient is assigned more than once.")
    if set(recipients) != ids:
        problems.append("Not every participant receives exactly one gift.")
    if any(s == r for s, r in mapping.items()):
        problems.append("Self-assignment found.")
    if not allow_mutual_pairs and _has_mutual_pair(mapping):
        problems.append("Mutual pair found (A gives to B and B gives to A).")
    if avoid_same_department:
        for s, r in mapping.items():
            if s in by_id and r in by_id and not _allowed(by_id[s], by_id[r], True):
                problems.append("Same-department assignment found.")
                break
    return problems
