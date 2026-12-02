from fastapi import APIRouter, HTTPException, Query, status

from app.schemas.admin import PublicationItem, PublishCreateRequest
from app.schemas.common import MessageResponse, PaginatedResponse

router = APIRouter(tags=["S07 Publications"])


@router.post("/requests/{request_id}/publish", response_model=list[PublicationItem])
def publish_request(request_id: int, payload: PublishCreateRequest) -> list[PublicationItem]:
    """S07 즉시 또는 예약 배포 실행 (MVP: HOMEPAGE URL 발행)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.get("/publications", response_model=PaginatedResponse[PublicationItem])
def list_publications(
    page: int = Query(default=1, ge=1),
    size: int = Query(default=20, ge=1, le=100),
) -> PaginatedResponse[PublicationItem]:
    """S07 배포 이력 조회"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.post("/publications/{publication_id}/cancel", response_model=MessageResponse)
def cancel_publication(publication_id: int) -> MessageResponse:
    """S07 예약 배포 취소"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")
