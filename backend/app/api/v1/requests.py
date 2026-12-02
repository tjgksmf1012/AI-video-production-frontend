from typing import Any

from fastapi import APIRouter, HTTPException, Query, status

from app.models.enums import RequestStatus
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.request import (
    ContentRequestCreate,
    ContentRequestItem,
    RegenerateRequest,
    RequestPreviewResponse,
    RequestProgressResponse,
    ReviewSubmitRequest,
    SubtitlePatchRequest,
)

router = APIRouter(prefix="/requests", tags=["S03~S06 Requests, Progress & Review"])


@router.post("", response_model=ContentRequestItem, status_code=status.HTTP_201_CREATED)
def create_request(payload: ContentRequestCreate) -> ContentRequestItem:
    """S03 콘텐츠 요청 등록 (submit=False: DRAFT, submit=True: QUEUED)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.get("", response_model=PaginatedResponse[ContentRequestItem])
def list_requests(
    status_filter: RequestStatus | None = Query(default=None, alias="status"),
    q: str | None = None,
    mine_only: bool = False,
    page: int = Query(default=1, ge=1),
    size: int = Query(default=20, ge=1, le=100),
) -> PaginatedResponse[ContentRequestItem]:
    """S04 요청 목록 (9개 상태 필터, 검색, 페이지네이션)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.get("/{request_id}", response_model=ContentRequestItem)
def get_request(request_id: int) -> ContentRequestItem:
    """S03/S04 요청 단건 상세 (임시저장/반려 수정 불러오기)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.put("/{request_id}", response_model=ContentRequestItem)
def update_request(request_id: int, payload: ContentRequestCreate) -> ContentRequestItem:
    """S03 임시저장/반려건 수정 및 재제출"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.delete("/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_draft_request(request_id: int) -> None:
    """S04 임시저장(DRAFT) 삭제"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/{request_id}/cancel", response_model=MessageResponse)
def cancel_request(request_id: int) -> MessageResponse:
    """S04 대기 요청(QUEUED) 취소"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.get("/{request_id}/progress", response_model=RequestProgressResponse)
def get_request_progress(request_id: int) -> RequestProgressResponse:
    """S05 AI 5단계 생성 진행상태 폴링 (5초 주기)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A3 구현")


@router.get("/{request_id}/preview", response_model=RequestPreviewResponse)
def get_request_preview(request_id: int, version: int | None = None) -> RequestPreviewResponse:
    """S06 검수/미리보기 데이터 (영상 URL, VTT, 씬 대본, 비용, 이전 검수이력)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.post("/{request_id}/review", response_model=MessageResponse)
def submit_review(request_id: int, payload: ReviewSubmitRequest) -> MessageResponse:
    """S06 승인(PUBLISH_PENDING) 또는 반려(REJECTED, 자동 큐 X)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.post("/{request_id}/regenerate", response_model=MessageResponse)
def request_regenerate(request_id: int, payload: RegenerateRequest) -> MessageResponse:
    """S06 부분/전체 재생성 요청 (요소별 연쇄 재실행)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.patch("/{request_id}/subtitles", response_model=MessageResponse)
def patch_subtitles(request_id: int, payload: SubtitlePatchRequest) -> MessageResponse:
    """S06 자막 텍스트 수동 교정 후 FFmpeg 경량 재합성 ($0)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")


@router.get("/{request_id}/download")
def get_download_url(request_id: int) -> dict[str, Any]:
    """S06/S07 최종 MP4 Presigned 다운로드 URL 발급"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A4 구현")
