"""3가지 시안 스토리보드용 초고속 키프레임 이미지 생성 어댑터 (fal.ai FLUX.1)"""

from decimal import Decimal
from typing import Protocol

# 2026.12 fal.ai 검증 단가 (1MP 기준)
FLUX_SCHNELL_MODEL = "fal-ai/flux/schnell"  # $0.003/장, < 1초
FLUX_DEV_MODEL = "fal-ai/flux/dev"  # $0.025/장, 1~3초

FLUX_SCHNELL_PER_IMAGE = Decimal("0.0030")
FLUX_DEV_PER_IMAGE = Decimal("0.0250")


def estimate_proposals_cost_usd(
    variant_count: int = 3, keyframes_per_variant: int = 3, high_quality: bool = False
) -> Decimal:
    unit = FLUX_DEV_PER_IMAGE if high_quality else FLUX_SCHNELL_PER_IMAGE
    return (unit * Decimal(variant_count * keyframes_per_variant)).quantize(Decimal("0.0001"))


class StoryboardImageProvider(Protocol):
    def generate_keyframe(self, prompt_en: str, aspect_ratio: str = "16:9", high_quality: bool = False) -> str:
        """16:9 키프레임 이미지 생성 후 자체 S3 저장 URL 반환"""
        ...
