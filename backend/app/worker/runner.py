"""PostgreSQL SKIP LOCKED 기반 경량 큐 워커 실행 루프 (A3 담당)"""

import logging
import os
import socket
import time
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.enums import JobStatus
from app.models.job import Job
from app.worker.dispatcher import execute_job

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("shorts.worker")

WORKER_ID = f"{socket.gethostname()}-{os.getpid()}"


def claim_next_job(db: Session) -> Job | None:
    """SELECT ... FOR UPDATE SKIP LOCKED로 대기 중인 작업 1건을 안전하게 선점"""
    stmt = (
        select(Job)
        .where(Job.status == JobStatus.PENDING, Job.run_after <= datetime.now(UTC))
        .order_by(Job.created_at.asc())
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    job = db.scalar(stmt)
    if job is None:
        return None

    now = datetime.now(UTC)
    job.status = JobStatus.RUNNING
    job.locked_by = WORKER_ID
    job.locked_at = now
    job.started_at = now
    job.attempts += 1
    db.commit()
    db.refresh(job)
    return job


def run_forever() -> None:
    logger.info("Starting DB queue worker (%s), poll=%ss", WORKER_ID, settings.worker_poll_interval_sec)
    while True:
        with SessionLocal() as db:
            job = claim_next_job(db)
            if job is not None:
                execute_job(db, job)
                continue
        time.sleep(settings.worker_poll_interval_sec)


if __name__ == "__main__":
    run_forever()
