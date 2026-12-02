from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

from app.models.enums import PublishChannel, PublishStatus, UserRole, UserStatus


class TriggerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    schedule_id: int
    offset_days: int = Field(ge=0, le=90)
    template: dict[str, Any] = Field(default_factory=dict)
    active: bool = True


class TriggerItem(TriggerCreate):
    id: int
    schedule_name: str
    schedule_base_date: date
    last_triggered_at: datetime | None = None


class PublishCreateRequest(BaseModel):
    channels: list[PublishChannel] = Field(default=[PublishChannel.HOMEPAGE], min_length=1)
    mode: Literal["IMMEDIATE", "SCHEDULED"] = "IMMEDIATE"
    scheduled_at: datetime | None = None


class PublicationItem(BaseModel):
    id: int
    request_id: int
    request_title: str
    channel: PublishChannel
    scheduled_at: datetime | None = None
    published_at: datetime | None = None
    status: PublishStatus
    external_url: str | None = None
    error: str | None = None


class AdminUserCreate(BaseModel):
    name: str
    dept: str
    email: EmailStr
    role: UserRole = UserRole.REQUESTER
    password: str = Field(min_length=8)


class AdminUserUpdate(BaseModel):
    name: str | None = None
    dept: str | None = None
    role: UserRole | None = None
    status: UserStatus | None = None


class ScheduleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    base_date: date


class ScheduleItem(ScheduleCreate):
    id: int
    linked_trigger_count: int = 0


class PolicyUpdate(BaseModel):
    cost_limit_usd: Decimal = Field(gt=0, le=100)
    ai_watermark_enabled: bool = True
    ai_watermark_text: str = Field(min_length=2, max_length=200)
