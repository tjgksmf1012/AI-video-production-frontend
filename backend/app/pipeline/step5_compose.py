"""⑤ COMPOSE 단계: FFmpeg 클립 연결 + 음성 믹스 + 자막 번인 + AI 표기 워터마크 + 16:9 MP4 (B6 담당)"""

from app.pipeline.base import StepInput, StepOutput


def run_compose_step(step_input: StepInput) -> StepOutput:
    # TODO(B6): FFmpeg 합성 (16:9, H.264/AAC, -movflags +faststart, 자막 스타일 3종,
    #           AI 기본법 대응 워터마크/엔딩 고지 삽입) 후 최종 MP4를 S3 저장
    raise NotImplementedError("TODO(B6): FFmpeg final video composition")
