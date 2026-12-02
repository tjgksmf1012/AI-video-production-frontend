from typing import Any, Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status

from app.models.enums import RequestStatus
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.request import (
    ClarifyResponse,
    ContentRequestCreate,
    ContentRequestItem,
    DocumentExtractResponse,
    ProposalItem,
    ProposalPatchRequest,
    ProposalsGenerateRequest,
    ProposalsGenerateResponse,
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
    sort: Literal["latest", "publish_date", "status", "cost"] = "latest",
    page: int = Query(default=1, ge=1),
    size: Literal[10, 20, 50] = 20,
) -> PaginatedResponse[ContentRequestItem]:
    """S04 요청 목록 (10개 상태 필터, 검색, 정렬, 10/20/50개씩 보기)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/{request_id}/documents", response_model=DocumentExtractResponse)
def upload_reference_document(
    request_id: int, file: UploadFile = File(...)
) -> DocumentExtractResponse:
    """S03 학교 참고 문서(PDF/DOCX/HWP/HWPX/TXT) 업로드 및 텍스트·핵심팩트 추출"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2/B2 구현")


@router.delete("/{request_id}/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reference_document(request_id: int, document_id: int) -> None:
    """S03 첨부 참고 문서 삭제"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/{request_id}/clarify", response_model=ClarifyResponse)
def generate_clarify_questions(request_id: int) -> ClarifyResponse:
    """S03 주제·참고문서 기반 AI 기획 보충 질문 (최대 3문항 객관식 칩)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: B2 구현")


@router.post("/{request_id}/proposals", response_model=ProposalsGenerateResponse)
def generate_proposals(
    request_id: int, payload: ProposalsGenerateRequest
) -> ProposalsGenerateResponse:
    """S03 3가지 콘셉트 시안(A/B/C 대본 + FLUX 키프레임 이미지) 생성 (~$0.03~$0.23)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: B2 구현")


@router.patch("/{request_id}/proposals/{proposal_id}", response_model=ProposalItem)
def update_proposal(
    request_id: int, proposal_id: int, payload: ProposalPatchRequest
) -> ProposalItem:
    """S03 시안 선택 전 대본 미세 수정 및 특정 컷에 사용자 학교 사진 매핑"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/{request_id}/proposals/{proposal_id}/select", response_model=MessageResponse)
def select_proposal(request_id: int, proposal_id: int) -> MessageResponse:
    """S03 최종 시안 확정 -> QUEUED 전환 및 Kling 3.0 I2V 5단계 렌더링 시작"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A3 구현")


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
