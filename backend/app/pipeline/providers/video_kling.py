"""외부 영상 생성 프로바이더 어댑터 — 기본값: fal.ai Kling 3.0 Standard (Audio OFF, $0.084/초)"""

from typing import Protocol

KLING_3_T2V_MODEL = "fal-ai/kling-video/v3/standard/text-to-video"
KLING_3_I2V_MODEL = "fal-ai/kling-video/v3/standard/image-to-video"


class VideoProvider(Protocol):
    def submit_clip(
        self,
        prompt_en: str,
        duration_sec: int,
        aspect_ratio: str = "16:9",
        image_url: str | None = None,
    ) -> str:
        """비동기 큐 제출 후 request_id 반환"""
        ...

    def fetch_clip_url(self, request_id: str) -> str:
        """완료된 임시 CDN URL 반환 (호출측에서 즉시 S3 이관 필수)"""
        ...
