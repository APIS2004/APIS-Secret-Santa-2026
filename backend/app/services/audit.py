from sqlalchemy.orm import Session

from app.models import AuditLog


def audit(
    db: Session,
    action: str,
    *,
    actor_type: str = "system",
    actor_id: int | None = None,
    actor_label: str | None = None,
    entity: str | None = None,
    entity_id: int | None = None,
    details: dict | None = None,
    ip: str | None = None,
) -> None:
    """Record an audit entry in the caller's transaction. Never put assignment mappings in details."""
    db.add(
        AuditLog(
            actor_type=actor_type,
            actor_id=actor_id,
            actor_label=actor_label,
            action=action,
            entity=entity,
            entity_id=entity_id,
            details=details,
            ip=ip,
        )
    )
