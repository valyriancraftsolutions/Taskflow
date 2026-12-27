import logging
import time
from datetime import date, timedelta

from sqlalchemy import select

from app.db.models import Notification, Task, TaskStatus
from app.db.session import SessionLocal
from app.services.activity import notify_user

logger = logging.getLogger("taskflow.deadlines")


def send_deadline_notifications(today: date | None = None) -> int:
    current_day = today or date.today()
    notifications_created = 0
    with SessionLocal() as db:
        tasks = db.scalars(
            select(Task).where(
                Task.assigned_user_id.is_not(None),
                Task.due_date.is_not(None),
                Task.due_date <= current_day + timedelta(days=1),
                Task.status != TaskStatus.DONE.value,
            )
        ).all()
        for task in tasks:
            kind = "task_overdue" if task.due_date < current_day else "deadline_approaching"
            dedupe_key = f"{kind}:{task.id}:{task.due_date.isoformat()}"
            if db.scalar(
                select(Notification.id).where(Notification.dedupe_key == dedupe_key)
            ) is not None:
                continue
            notify_user(
                db,
                organization_id=task.organization_id,
                user_id=task.assigned_user_id,
                actor_id=None,
                kind=kind,
                title="Task is overdue" if kind == "task_overdue" else "Task deadline is approaching",
                message=task.title,
                entity_type="task",
                entity_id=task.id,
                dedupe_key=dedupe_key,
            )
            notifications_created += 1
        if notifications_created:
            db.commit()
    if notifications_created:
        logger.info("deadline_notifications_created", extra={"count": notifications_created})
    return notifications_created


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    while True:
        send_deadline_notifications()
        time.sleep(3600)


if __name__ == "__main__":
    main()
