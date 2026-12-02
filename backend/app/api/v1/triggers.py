from fastapi import APIRouter, HTTPException, status

from app.schemas.admin import TriggerCreate, TriggerItem
from app.schemas.common import MessageResponse

router = APIRouter(prefix="/triggers", tags=["S04 Auto Triggers"])


@router.get("", response_model=list[TriggerItem])
def list_triggers() -> list[TriggerItem]:
    """S04 자동트리거 규칙 목록 (관리자)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.post("", response_model=TriggerItem, status_code=status.HTTP_201_CREATED)
def create_trigger(payload: TriggerCreate) -> TriggerItem:
    """S04 자동트리거 규칙 등록 (관리자)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.put("/{trigger_id}", response_model=TriggerItem)
def update_trigger(trigger_id: int, payload: TriggerCreate) -> TriggerItem:
    """S04 자동트리거 규칙 수정 (관리자)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.patch("/{trigger_id}/toggle", response_model=MessageResponse)
def toggle_trigger(trigger_id: int) -> MessageResponse:
    """S04 자동트리거 활성/비활성 토글 (관리자)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.delete("/{trigger_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_trigger(trigger_id: int) -> None:
    """S04 자동트리거 삭제 (관리자)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")
