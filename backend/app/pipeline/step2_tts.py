"""② TTS 단계: 씬별 한국어 음성 합성 + 밀리초 길이 측정 + S3 저장 (B3 담당)"""

from app.pipeline.base import StepInput, StepOutput


def run_tts_step(step_input: StepInput) -> StepOutput:
    # TODO(B3): Google Cloud Chirp 3 HD 또는 Naver Clova Voice 호출 후 씬별 mp3/wav 및 duration_ms 반환
    raise NotImplementedError("TODO(B3): Korean TTS synthesis & duration measurement")
