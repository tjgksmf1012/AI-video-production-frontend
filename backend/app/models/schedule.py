from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class AdmissionSchedule(TimestampMixin, Base):
    __tablename__ = "admission_schedules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    base_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)


class AutoTrigger(TimestampMixin, Base):
    __tablename__ = "auto_triggers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    schedule_id: Mapped[int] = mapped_column(ForeignKey("admission_schedules.id"), index=True, nullable=False)
    offset_days: Mapped[int] = mapped_column(Integer, nullable=False)  # D-n (예: 7 -> 기준일 7일 전)
    template: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
