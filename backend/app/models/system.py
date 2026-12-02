from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class Notification(TimestampMixin, Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    type: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    target_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AuditLog(TimestampMixin, Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    target: Mapped[str] = mapped_column(String(120), nullable=False)
    detail: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)


class SystemPolicy(TimestampMixin, Base):
    """요청당 AI 생성 비용 상한 및 AI 기본법 워터마크 기본 정책"""

    __tablename__ = "system_policies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    cost_limit_usd: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal("10.0000"), nullable=False)
    ai_watermark_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    ai_watermark_text: Mapped[str] = mapped_column(
        String(200), default="본 영상은 AI 기술을 활용하여 제작되었습니다", nullable=False
    )
