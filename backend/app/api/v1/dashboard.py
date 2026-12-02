from typing import Any

from fastapi import APIRouter, HTTPException, status

router = APIRouter(tags=["S02 Dashboard & Meta"])


@router.get("/dashboard/summary")
def get_dashboard_summary() -> dict[str, Any]:
    """S02 상태별 건수, 최근 요청 10건, 예정 자동트리거"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.get("/notifications")
def list_notifications() -> dict[str, Any]:
    """S02 알림 목록 및 미읽음 건수"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/notifications/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
def mark_notification_read(notification_id: int) -> None:
    return None


@router.post("/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
def mark_all_notifications_read() -> None:
    return None


@router.get("/meta/options")
def get_meta_options() -> dict[str, Any]:
    """S03/S06 드롭다운 및 프리뷰 메타 옵션 (TTS 음성, 자막 스타일 3종, 반려사유)"""
    return {
        "tts_voices": [
            {
                "code": "ko_female_bright",
                "name": "서연 (여성 · 밝은 홍보 톤)",
                "gender": "FEMALE",
                "tone": "bright",
                "sample_url": "/samples/tts/ko_female_bright.mp3",
            },
            {
                "code": "ko_male_trust",
                "name": "민준 (남성 · 차분한 신뢰 톤)",
                "gender": "MALE",
                "tone": "calm",
                "sample_url": "/samples/tts/ko_male_trust.mp3",
            },
            {
                "code": "ko_female_anchor",
                "name": "지우 (여성 · 아나운서 톤)",
                "gender": "FEMALE",
                "tone": "anchor",
                "sample_url": "/samples/tts/ko_female_anchor.mp3",
            },
        ],
        "subtitle_styles": [
            {"code": "clean_white", "name": "기본 화이트 + 그림자", "accent": "#FFFFFF"},
            {"code": "highlight_yellow", "name": "노란 강조 박스", "accent": "#FACC15"},
            {"code": "navy_bar", "name": "네이비 하단 자막 바", "accent": "#1E3A8A"},
        ],
        "reject_reasons": [
            {"code": "SCRIPT_ERROR", "label": "대본/정보 오류"},
            {"code": "VOICE_UNNATURAL", "label": "음성 어색/발음 오류"},
            {"code": "SUBTITLE_SYNC", "label": "자막 오타/싱크 불일치"},
            {"code": "VIDEO_QUALITY", "label": "영상 품질/일관성 미흡"},
            {"code": "OTHER", "label": "기타"},
        ],
    }
