from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import JSON, Boolean, Date, Enum, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin
from app.models.enums import AssetRole, RequestStatus, ScriptMode


class ContentRequest(TimestampMixin, Base):
    __tablename__ = "content_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    requester_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True, nullable=False)
    trigger_id: Mapped[int | None] = mapped_column(ForeignKey("auto_triggers.id"), nullable=True)

    title: Mapped[str] = mapped_column(String(120), nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False, default="")
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    aspect_ratio: Mapped[str] = mapped_column(String(10), nullable=False, default="16:9")

    script_mode: Mapped[ScriptMode] = mapped_column(Enum(ScriptMode), default=ScriptMode.AI, nullable=False)
    script_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    tts_voice: Mapped[str] = mapped_column(String(64), nullable=False)
    subtitle_style: Mapped[str] = mapped_column(String(64), nullable=False)
    show_ai_watermark: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    desired_publish_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    # v2.0: AI 기획 질문·답변 및 선택된 스토리보드 시안
    clarify_qa_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    selected_proposal_id: Mapped[int | None] = mapped_column(Integer, nullable=True)

    status: Mapped[RequestStatus] = mapped_column(
        Enum(RequestStatus), default=RequestStatus.DRAFT, index=True, nullable=False
    )
    current_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    total_cost_usd: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal("0"), nullable=False)

    assets: Mapped[list["RequestAsset"]] = relationship(back_populates="request", cascade="all, delete-orphan")
    documents: Mapped[list["RequestDocument"]] = relationship(back_populates="request", cascade="all, delete-orphan")
    proposals: Mapped[list["RequestProposal"]] = relationship(back_populates="request", cascade="all, delete-orphan")


class RequestAsset(TimestampMixin, Base):
    """참고 학교 사진 (최대 6장, 순서 변경 및 특정 컷 매핑 지원)"""

    __tablename__ = "request_assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("content_requests.id", ondelete="CASCADE"), index=True)
    file_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    asset_role: Mapped[AssetRole] = mapped_column(Enum(AssetRole), default=AssetRole.I2V_REF, nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    mapped_scene_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    request: Mapped[ContentRequest] = relationship(back_populates="assets")


class RequestDocument(TimestampMixin, Base):
    """참고 학교 자료 문서 (PDF / DOCX / HWP / HWPX / TXT)"""

    __tablename__ = "request_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("content_requests.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    parse_status: Mapped[str] = mapped_column(String(32), default="DONE", nullable=False)
    extracted_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)

    request: Mapped[ContentRequest] = relationship(back_populates="documents")


class RequestProposal(TimestampMixin, Base):
    """3가지 콘셉트 스토리보드 시안 (A/B/C — 대본 + FLUX 키프레임 이미지)"""

    __tablename__ = "request_proposals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("content_requests.id", ondelete="CASCADE"), index=True)
    variant_code: Mapped[str] = mapped_column(String(8), nullable=False)  # A / B / C
    concept_name: Mapped[str] = mapped_column(String(120), nullable=False)
    tone: Mapped[str] = mapped_column(String(64), nullable=False)
    scenes_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    is_selected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal("0"), nullable=False)

    request: Mapped[ContentRequest] = relationship(back_populates="proposals")
