from enum import StrEnum


class UserRole(StrEnum):
    REQUESTER = "REQUESTER"
    REVIEWER = "REVIEWER"
    ADMIN = "ADMIN"


class UserStatus(StrEnum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    LOCKED = "LOCKED"


class RequestStatus(StrEnum):
    DRAFT = "DRAFT"
    PROPOSAL_READY = "PROPOSAL_READY"
    QUEUED = "QUEUED"
    GENERATING = "GENERATING"
    REVIEW_PENDING = "REVIEW_PENDING"
    REJECTED = "REJECTED"
    FAILED = "FAILED"
    PUBLISH_PENDING = "PUBLISH_PENDING"
    PUBLISHED = "PUBLISHED"
    CANCELED = "CANCELED"


class ScriptMode(StrEnum):
    AI = "AI"
    MANUAL = "MANUAL"


class AssetRole(StrEnum):
    I2V_REF = "I2V_REF"
    ENDING_CARD = "ENDING_CARD"


class PipelineStep(StrEnum):
    SCRIPT = "SCRIPT"
    TTS = "TTS"
    CLIPS = "CLIPS"
    SUBTITLE = "SUBTITLE"
    COMPOSE = "COMPOSE"


class JobStatus(StrEnum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    DONE = "DONE"
    FAILED = "FAILED"


class GeneratedAssetKind(StrEnum):
    SCRIPT = "SCRIPT"
    AUDIO = "AUDIO"
    SRT = "SRT"
    VTT = "VTT"
    CLIP = "CLIP"
    FINAL = "FINAL"


class ReviewDecision(StrEnum):
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PARTIAL_REGEN = "PARTIAL_REGEN"


class RejectReasonCode(StrEnum):
    SCRIPT_ERROR = "SCRIPT_ERROR"
    VOICE_UNNATURAL = "VOICE_UNNATURAL"
    SUBTITLE_SYNC = "SUBTITLE_SYNC"
    VIDEO_QUALITY = "VIDEO_QUALITY"
    OTHER = "OTHER"


class PublishChannel(StrEnum):
    HOMEPAGE = "HOMEPAGE"
    YOUTUBE = "YOUTUBE"
    INSTAGRAM = "INSTAGRAM"


class PublishStatus(StrEnum):
    SCHEDULED = "SCHEDULED"
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"
    CANCELED = "CANCELED"
