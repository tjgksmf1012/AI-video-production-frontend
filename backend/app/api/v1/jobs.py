from fastapi import APIRouter, HTTPException, status

from app.schemas.common import MessageResponse

router = APIRouter(prefix="/jobs", tags=["S05 Jobs"])


@router.post("/{job_id}/retry", response_model=MessageResponse)
def retry_failed_job(job_id: int) -> MessageResponse:
    """S05 실패 단계 관리자 수동 재시도"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A3 구현")
