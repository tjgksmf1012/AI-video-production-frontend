from decimal import Decimal

# fal.ai Kling 3.0 Standard (Audio OFF, 2026.12 검증)
KLING_3_STD_AUDIO_OFF_PER_SEC = Decimal("0.084")


def estimate_kling_cost_usd(duration_sec: int) -> Decimal:
    return (KLING_3_STD_AUDIO_OFF_PER_SEC * Decimal(duration_sec)).quantize(Decimal("0.0001"))


def check_cost_limit(current_cost_usd: Decimal, additional_cost_usd: Decimal, limit_usd: Decimal) -> bool:
    """추가 작업 실행 시 요청당 비용 상한 초과 여부 반환 (True = 허용)"""
    return (current_cost_usd + additional_cost_usd) <= limit_usd
