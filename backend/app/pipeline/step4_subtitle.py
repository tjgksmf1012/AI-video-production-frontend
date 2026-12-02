"""④ SUBTITLE 단계: 씬/문장 TTS 길이 기반 SRT 및 WebVTT 자막 생성 (B5 담당)"""

from app.pipeline.base import StepInput, StepOutput


def run_subtitle_step(step_input: StepInput) -> StepOutput:
    # TODO(B5): 문장별 오디오 길이 기반으로 SRT(FFmpeg 번인용) + WebVTT(웹 플레이어 싱크용) 생성 및 S3 업로드
    raise NotImplementedError("TODO(B5): SRT/WebVTT subtitle synchronization")
