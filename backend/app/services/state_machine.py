from app.models.enums import PipelineStep, RequestStatus

# 허용되는 요청 상태 전이 매트릭스 (v1.2)
ALLOWED_TRANSITIONS: dict[RequestStatus, set[RequestStatus]] = {
    RequestStatus.DRAFT: {RequestStatus.PROPOSAL_READY, RequestStatus.QUEUED, RequestStatus.CANCELED},
    RequestStatus.PROPOSAL_READY: {RequestStatus.QUEUED, RequestStatus.DRAFT, RequestStatus.CANCELED},
    RequestStatus.QUEUED: {RequestStatus.GENERATING, RequestStatus.CANCELED},
    RequestStatus.GENERATING: {RequestStatus.REVIEW_PENDING, RequestStatus.FAILED},
    RequestStatus.FAILED: {RequestStatus.GENERATING},
    RequestStatus.REVIEW_PENDING: {
        RequestStatus.PUBLISH_PENDING,
        RequestStatus.REJECTED,
        RequestStatus.GENERATING,  # 부분 재생성
    },
    RequestStatus.REJECTED: {RequestStatus.QUEUED},  # 요청자 수정 후 재제출
    RequestStatus.PUBLISH_PENDING: {RequestStatus.PUBLISHED},
    RequestStatus.PUBLISHED: set(),
    RequestStatus.CANCELED: set(),
}

# 전체 5단계 파이프라인 순서
PIPELINE_SEQUENCE: list[PipelineStep] = [
    PipelineStep.SCRIPT,
    PipelineStep.TTS,
    PipelineStep.CLIPS,
    PipelineStep.SUBTITLE,
    PipelineStep.COMPOSE,
]

# 부분 재생성 시 연쇄 재실행할 단계 매핑
PARTIAL_REGEN_STEPS: dict[str, list[PipelineStep]] = {
    "SCRIPT": [
        PipelineStep.SCRIPT,
        PipelineStep.TTS,
        PipelineStep.CLIPS,
        PipelineStep.SUBTITLE,
        PipelineStep.COMPOSE,
    ],
    "TTS": [PipelineStep.TTS, PipelineStep.SUBTITLE, PipelineStep.COMPOSE],
    "CLIPS": [PipelineStep.CLIPS, PipelineStep.COMPOSE],
    "SUBTITLE": [PipelineStep.SUBTITLE, PipelineStep.COMPOSE],
}


def can_transition(current: RequestStatus, target: RequestStatus) -> bool:
    return target in ALLOWED_TRANSITIONS.get(current, set())


def get_next_step(current_step: PipelineStep) -> PipelineStep | None:
    idx = PIPELINE_SEQUENCE.index(current_step)
    if idx + 1 < len(PIPELINE_SEQUENCE):
        return PIPELINE_SEQUENCE[idx + 1]
    return None
