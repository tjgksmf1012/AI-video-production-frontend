from datetime import date
from decimal import Decimal

from sqlalchemy import Boolean, Date, Enum, ForeignKey, Integer, Numeric, String, Text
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
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=20)  # 15 / 20 / 30
    aspect_ratio: Mapped[str] = mapped_column(String(10), nullable=False, default="16:9")

    script_mode: Mapped[ScriptMode] = mapped_column(Enum(ScriptMode), default=ScriptMode.AI, nullable=False)
    script_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    tts_voice: Mapped[str] = mapped_column(String(64), nullable=False)
    subtitle_style: Mapped[str] = mapped_column(String(64), nullable=False)
    show_ai_watermark: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    desired_publish_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    status: Mapped[RequestStatus] = mapped_column(
        Enum(RequestStatus), default=RequestStatus.DRAFT, index=True, nullable=False
    )
    current_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    total_cost_usd: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal("0"), nullable=False)

    assets: Mapped[list["RequestAsset"]] = relationship(back_populates="request", cascade="all, delete-orphan")


class RequestAsset(TimestampMixin, Base):
    __tablename__ = "request_assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("content_requests.id", ondelete="CASCADE"), index=True)
    file_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    asset_role: Mapped[AssetRole] = mapped_column(Enum(AssetRole), default=AssetRole.I2V_REF, nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    request: Mapped[ContentRequest] = relationship(back_populates="assets")
