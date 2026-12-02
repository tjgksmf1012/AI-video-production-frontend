"""③ CLIPS 단계: fal.ai Kling 3.0 Standard (audio off, 3~15초) 클립 생성 + S3 즉시 이관 (B4 담당)"""

from app.pipeline.base import StepInput, StepOutput


def run_clips_step(step_input: StepInput) -> StepOutput:
    # TODO(B4): TTS 측정 길이에 맞춰 3~15초 정수 duration 산출,
    #           fal.ai queue request_id를 result에 저장해 재시작 복구 지원,
    #           임시 CDN URL(약 1시간 만료)을 완료 즉시 S3/MinIO로 이관
    raise NotImplementedError("TODO(B4): fal.ai Kling 3.0 Standard clip generation & S3 migration")
