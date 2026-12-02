"""선점된 Job을 5단계 AI 파이프라인 핸들러로 디스패치 (A3 + B 연계 지점)"""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.enums import JobStatus, PipelineStep
from app.models.job import Job
from app.pipeline.base import StepInput, StepOutput
from app.pipeline.step1_script import run_script_step
from app.pipeline.step2_tts import run_tts_step
from app.pipeline.step3_clips import run_clips_step
from app.pipeline.step4_subtitle import run_subtitle_step
from app.pipeline.step5_compose import run_compose_step

logger = logging.getLogger("shorts.dispatcher")

STEP_HANDLERS = {
    PipelineStep.SCRIPT: run_script_step,
    PipelineStep.TTS: run_tts_step,
    PipelineStep.CLIPS: run_clips_step,
    PipelineStep.SUBTITLE: run_subtitle_step,
    PipelineStep.COMPOSE: run_compose_step,
}


def execute_job(db: Session, job: Job) -> None:
    handler = STEP_HANDLERS[job.step]
    step_input = StepInput(
        request_id=job.request_id,
        version=job.version,
        step=job.step,
        payload=job.payload,
        previous_result=job.result,
    )
    try:
        output: StepOutput = handler(step_input)
        job.status = JobStatus.DONE
        job.result = output.result
        job.cost_usd = output.cost_usd
        job.logs = output.logs
        job.finished_at = datetime.now(UTC)
        # TODO(A3): 다음 단계 Job 생성 또는 최종 완료 시 content_requests.status = REVIEW_PENDING 전환
        db.commit()
    except Exception as exc:  # noqa: BLE001
        logger.exception("Job %s (step=%s) failed: %s", job.id, job.step, exc)
        job.error = str(exc)
        if job.attempts <= settings.worker_max_auto_retries:
            job.status = JobStatus.PENDING
            job.run_after = datetime.now(UTC) + timedelta(seconds=15)
        else:
            job.status = JobStatus.FAILED
            job.finished_at = datetime.now(UTC)
            # TODO(A3): content_requests.status = FAILED 전환 및 관리자 알림 생성
        db.commit()
