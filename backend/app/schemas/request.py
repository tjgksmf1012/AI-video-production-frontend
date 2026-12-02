from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.models.enums import AssetRole, PipelineStep, RejectReasonCode, RequestStatus, ReviewDecision, ScriptMode


class PresignUploadRequest(BaseModel):
    file_name: str
    content_type: Literal["image/jpeg", "image/png", "image/webp"]
    file_size: int = Field(gt=0, le=10 * 1024 * 1024)


class PresignUploadResponse(BaseModel):
    upload_url: str
    file_url: str
    asset_key: str
    expires_in: int = 600


class RequestAssetInput(BaseModel):
    file_url: str
    asset_role: AssetRole = AssetRole.I2V_REF
    display_order: int = 0
    mapped_scene_no: int | None = None
    mime_type: str
    size_bytes: int


class DocumentExtractResponse(BaseModel):
    id: int
    file_name: str
    extracted_char_count: int
    facts: dict[str, list[str]] = Field(default_factory=dict)


class ClarifyQuestion(BaseModel):
    id: str
    question: str
    chips: list[str]
    allow_custom: bool = True


class ClarifyResponse(BaseModel):
    extracted_summary: str
    questions: list[ClarifyQuestion]


class ClarifyAnswer(BaseModel):
    question_id: str
    selected: list[str] = Field(default_factory=list)
    custom_text: str | None = None


class ProposalScene(BaseModel):
    scene_no: int
    target_sec: int
    narration_ko: str
    visual_prompt_en: str
    keyframe_url: str
    override_asset_id: int | None = None


class ProposalItem(BaseModel):
    id: int
    variant_code: Literal["A", "B", "C"]
    concept_name: str
    tone: str
    scenes: list[ProposalScene]
    is_selected: bool = False
    cost_usd: Decimal = Decimal("0")


class ProposalsGenerateRequest(BaseModel):
    clarify_answers: list[ClarifyAnswer] = Field(default_factory=list)
    high_quality_keyframes: bool = False


class ProposalsGenerateResponse(BaseModel):
    request_status: RequestStatus = RequestStatus.PROPOSAL_READY
    proposals: list[ProposalItem]
    generation_cost_usd: Decimal


class ProposalPatchRequest(BaseModel):
    scenes: list[ProposalScene]


class ContentRequestCreate(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    purpose: str = Field(default="", max_length=500)
    duration_sec: Literal[15, 20, 30] = 20
    script_mode: ScriptMode = ScriptMode.AI
    script_text: str | None = Field(default=None, max_length=250)
    tts_voice: str = "ko_female_bright"
    subtitle_style: str = "clean_white"
    show_ai_watermark: bool = True
    desired_publish_date: date | None = None
    assets: list[RequestAssetInput] = Field(default_factory=list, max_length=6)
    submit: bool = False


class ContentRequestItem(BaseModel):
    id: int
    title: str
    purpose: str
    duration_sec: int
    aspect_ratio: str
    script_mode: ScriptMode
    script_text: str | None = None
    tts_voice: str
    subtitle_style: str
    show_ai_watermark: bool
    desired_publish_date: date | None = None
    status: RequestStatus
    current_version: int
    total_cost_usd: Decimal
    requester_name: str
    created_at: datetime
    updated_at: datetime


class StepProgressItem(BaseModel):
    job_id: int
    step: PipelineStep
    status: str
    attempts: int
    started_at: datetime | None = None
    finished_at: datetime | None = None
    cost_usd: Decimal = Decimal("0")
    logs: str | None = None
    error: str | None = None


class RequestProgressResponse(BaseModel):
    request_id: int
    request_status: RequestStatus
    version: int
    current_step: PipelineStep | None = None
    estimated_remaining_sec: int | None = None
    total_cost_usd: Decimal
    cost_limit_usd: Decimal
    steps: list[StepProgressItem]


class SubtitleCue(BaseModel):
    index: int
    start_sec: float
    end_sec: float
    text: str


class ReviewRecord(BaseModel):
    id: int
    version: int
    reviewer_name: str
    decision: ReviewDecision
    reason_code: RejectReasonCode | None = None
    comment: str | None = None
    created_at: datetime


class RequestPreviewResponse(BaseModel):
    request: ContentRequestItem
    version: int
    available_versions: list[int]
    video_url: str | None = None
    subtitle_vtt_url: str | None = None
    script_scenes: list[SubtitleCue] = Field(default_factory=list)
    total_cost_usd: Decimal
    cost_limit_usd: Decimal
    reviews: list[ReviewRecord] = Field(default_factory=list)


class ReviewSubmitRequest(BaseModel):
    decision: Literal[ReviewDecision.APPROVED, ReviewDecision.REJECTED]
    reason_code: RejectReasonCode | None = None
    comment: str | None = Field(default=None, max_length=1000)


class RegenerateRequest(BaseModel):
    target: Literal["SCRIPT", "TTS", "CLIPS", "SUBTITLE"]
    comment: str | None = Field(default=None, max_length=500)
    edited_script: str | None = None


class SubtitlePatchRequest(BaseModel):
    cues: list[SubtitleCue]
