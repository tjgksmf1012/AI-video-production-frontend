"""① SCRIPT 단계: 입력 정보 → 3~6씬 대본(한국어) + 영문 비주얼 프롬프트 JSON 생성 (B2 담당)"""

from app.pipeline.base import StepInput, StepOutput


def run_script_step(step_input: StepInput) -> StepOutput:
    # TODO(B2): script_mode == MANUAL이면 사용자 대본을 씬 단위로 분할, AI면 LLM Structured Output 호출
    raise NotImplementedError("TODO(B2): LLM script & scene JSON generator")
