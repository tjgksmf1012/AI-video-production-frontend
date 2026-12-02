from decimal import Decimal

from app.models.enums import PipelineStep, RequestStatus
from app.services.cost_guard import check_cost_limit, estimate_kling_cost_usd
from app.services.state_machine import PARTIAL_REGEN_STEPS, can_transition, get_next_step


def test_review_rejection_does_not_auto_queue() -> None:
    assert can_transition(RequestStatus.REVIEW_PENDING, RequestStatus.REJECTED)
    assert can_transition(RequestStatus.REJECTED, RequestStatus.QUEUED)
    assert not can_transition(RequestStatus.REJECTED, RequestStatus.GENERATING)


def test_pipeline_sequence() -> None:
    assert get_next_step(PipelineStep.SCRIPT) == PipelineStep.TTS
    assert get_next_step(PipelineStep.TTS) == PipelineStep.CLIPS
    assert get_next_step(PipelineStep.CLIPS) == PipelineStep.SUBTITLE
    assert get_next_step(PipelineStep.SUBTITLE) == PipelineStep.COMPOSE
    assert get_next_step(PipelineStep.COMPOSE) is None


def test_partial_regen_cascade() -> None:
    assert PARTIAL_REGEN_STEPS["SUBTITLE"] == [PipelineStep.SUBTITLE, PipelineStep.COMPOSE]
    assert PARTIAL_REGEN_STEPS["CLIPS"] == [PipelineStep.CLIPS, PipelineStep.COMPOSE]


def test_kling_cost_estimation_and_limit() -> None:
    assert estimate_kling_cost_usd(30) == Decimal("2.5200")
    assert check_cost_limit(Decimal("7.00"), Decimal("2.52"), Decimal("10.00"))
    assert not check_cost_limit(Decimal("8.00"), Decimal("2.52"), Decimal("10.00"))
