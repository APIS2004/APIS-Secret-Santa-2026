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


Exclusions = frozenset[frozenset[int]]
NO_EXCLUSIONS: Exclusions = frozenset()


def exclusion_set(pairs) -> Exclusions:
    """Pairs HR has said must not be matched, in either direction."""
    return frozenset(frozenset((a, b)) for a, b in pairs if a != b)


def _allowed(santa: Participant, recipient: Participant, avoid_same_department: bool, excluded: Exclusions = NO_EXCLUSIONS) -> bool:
    if santa.id == recipient.id:
        return False
    if avoid_same_department and _dept(santa) and _dept(santa) == _dept(recipient):
        return False
    if excluded and frozenset((santa.id, recipient.id)) in excluded:
        return False
    return True


def minimum_participants(allow_mutual_pairs: bool) -> int:
    return 2 if allow_mutual_pairs else 3


def _single_cycle(people: list[Participant]) -> dict[int, int]:
    """A uniformly random permutation that is one cycle through everyone.

    Shuffle everyone, then each person gives to the next in line and the last gives to the first.
    Every one of the (n-1)! cycles is equally likely (checked in tests for n=4).
    """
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


def _random_matching(people: list[Participant], avoid_same_department: bool, excluded: Exclusions = NO_EXCLUSIONS) -> dict[int, int] | None:
    """Kuhn's augmenting-path matching with shuffled edge order. Finds a perfect matching if one exists.

    The path search uses an explicit stack, not recursion: a recursive search can go one level deep
    per participant and hit Python's recursion limit around 1,000 people (audit finding ALG-01).
    """
    by_id = {p.id: p for p in people}
    adj: dict[int, list[int]] = {}
    for s in people:
        options = [r.id for r in people if _allowed(s, r, avoid_same_department, excluded)]
        _rng.shuffle(options)
        adj[s.id] = options
    match_of_recipient: dict[int, int] = {}

    def try_assign(start: int) -> bool:
        """Depth-first search for an augmenting path from `start`; on success, flip the path."""
        seen: set[int] = set()
        stack: list[list[int]] = [[start, 0]]  # [santa, index of the next option to try]
        via: list[int] = []  # via[k]: the recipient that led from stack[k] to stack[k + 1]
        while stack:
            frame = stack[-1]
            santa, i = frame
            options = adj[santa]
            pushed = False
            while i < len(options):
                r = options[i]
                i += 1
                if r in seen:
                    continue
                seen.add(r)
                frame[1] = i
                via.append(r)
                if r not in match_of_recipient:
                    # Free recipient: every santa on the path takes the recipient after it.
                    for (s, _), rec in zip(stack, via):
                        match_of_recipient[rec] = s
                    return True
                stack.append([match_of_recipient[r], 0])
                pushed = True
                break
            if not pushed:
                stack.pop()
                if via:
                    via.pop()
        return False

    santas = list(by_id)
    _rng.shuffle(santas)
    for s in santas:
        if not try_assign(s):
            return None
    return {santa: recipient for recipient, santa in match_of_recipient.items()}


def _has_mutual_pair(mapping: dict[int, int]) -> bool:
    return any(mapping.get(r) == s for s, r in mapping.items())


def generate_assignments(
    participants: list[Participant],
    *,
    allow_mutual_pairs: bool = False,
    avoid_same_department: bool = False,
    excluded: Exclusions = NO_EXCLUSIONS,
    max_attempts: int = 5000,
) -> dict[int, int]:
    """Return {santa_id: recipient_id}. Raises AllocationError when no valid mapping exists."""
    ids = [p.id for p in participants]
    if len(ids) != len(set(ids)):
        raise AllocationError("Duplicate participants supplied.")
    need = minimum_participants(allow_mutual_pairs)
    if len(participants) < need:
        raise AllocationError(f"At least {need} approved participants are required.")

    if not avoid_same_department and not excluded:
        mapping = _random_derangement(participants) if allow_mutual_pairs else _single_cycle(participants)
    else:
        mapping = None
        # Fast path: random single cycles respecting departments (no mutual pairs by construction).
        for _ in range(max_attempts):
            candidate = _single_cycle(participants)
            by_id = {p.id: p for p in participants}
            if all(_allowed(by_id[s], by_id[r], avoid_same_department, excluded) for s, r in candidate.items()):
                mapping = candidate
                break
        if mapping is None:
            # Fallback: perfect matching on the allowed graph, rejecting mutual pairs if required.
            for _ in range(max_attempts):
                candidate = _random_matching(participants, avoid_same_department, excluded)
                if candidate is None:
                    break  # no perfect matching exists at all
                if allow_mutual_pairs or not _has_mutual_pair(candidate):
                    mapping = candidate
                    break
        if mapping is None:
            raise AllocationError(
                "No valid draw exists with the current rules. "
                + ("One department may be too large relative to the rest. " if avoid_same_department else "")
                + ("Too many \"do not pair\" rules may involve the same people. " if excluded else "")
                + "Relax a rule or review the participants."
            )

    problems = validate_assignments(
        participants, mapping, allow_mutual_pairs=allow_mutual_pairs, avoid_same_department=avoid_same_department, excluded=excluded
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
    excluded: Exclusions = NO_EXCLUSIONS,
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
    if excluded and any(frozenset((s, r)) in excluded for s, r in mapping.items()):
        problems.append("A \"do not pair\" rule is broken.")
    return problems


def repair_after_withdrawal(
    participants: list[Participant],
    mapping: dict[int, int],
    leaver: int,
    *,
    allow_mutual_pairs: bool = False,
    avoid_same_department: bool = False,
    excluded: Exclusions = NO_EXCLUSIONS,
) -> dict[int, int]:
    """Take one person out of a finished draw, changing as few matches as possible.

    The leaver's Santa (P) takes over the leaver's recipient (R): only P's match changes. If that
    pairing breaks a rule, P is swapped with one other Santa (X): two matches change. Failing that,
    three Santas rotate. Only in very small groups, where none of these works, is the valid draw
    closest to the old one used. Raises AllocationError if no valid draw exists at all.
    """
    if leaver not in mapping:
        raise AllocationError("This person is not in the draw.")
    rest = [p for p in participants if p.id != leaver]
    if len(rest) < minimum_participants(allow_mutual_pairs):
        raise AllocationError("Too few participants would remain for a draw.")
    by_id = {p.id: p for p in rest}
    santa_of = {r: s for s, r in mapping.items()}
    p_id, r_id = santa_of[leaver], mapping[leaver]
    base = {s: r for s, r in mapping.items() if s != leaver}

    def ok(m: dict[int, int]) -> bool:
        return not validate_assignments(rest, m, allow_mutual_pairs=allow_mutual_pairs,
                                        avoid_same_department=avoid_same_department, excluded=excluded)

    if p_id != r_id:
        candidate = {**base, p_id: r_id}
        if ok(candidate):
            return candidate
    others = [s for s in base if s != p_id]
    _rng.shuffle(others)
    for x in others:
        candidate = {**base, p_id: base[x], x: r_id}
        if candidate[p_id] != p_id and candidate[x] != x and ok(candidate):
            return candidate
    # Three Santas rotate: P takes X's recipient, X takes Y's, Y takes R.
    for x in others:
        for y in others:
            if y == x:
                continue
            candidate = {**base, p_id: base[x], x: base[y], y: r_id}
            if all(candidate[k] != k for k in (p_id, x, y)) and ok(candidate):
                return candidate
    # Last resort (only reachable in very small groups): of many valid draws, keep the one closest to the old one.
    best = None
    for _ in range(300):
        try:
            candidate = generate_assignments(rest, allow_mutual_pairs=allow_mutual_pairs,
                                             avoid_same_department=avoid_same_department, excluded=excluded)
        except AllocationError:
            break
        moved = sum(1 for k, v in candidate.items() if base.get(k) != v)
        if best is None or moved < best[0]:
            best = (moved, candidate)
    if best is None:
        raise AllocationError("No valid draw exists for the people who remain. Review the \"do not pair\" rules.")
    return best[1]
