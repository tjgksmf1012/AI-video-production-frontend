"""5단계 AI 파이프라인 핸들러 공통 입출력 계약 (12/4 A·B 확정 기준)"""

from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.models.enums import PipelineStep


class StepInput(BaseModel):
    request_id: int
    version: int
    step: PipelineStep
    payload: dict[str, Any] = Field(default_factory=dict)
    previous_result: dict[str, Any] = Field(default_factory=dict)


class StepOutput(BaseModel):
    result: dict[str, Any] = Field(default_factory=dict)
    storage_urls: list[str] = Field(default_factory=list)
    cost_usd: Decimal = Decimal("0")
    logs: str = ""
