from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.schemas.admin import AdminUserCreate, AdminUserUpdate, PolicyUpdate, ScheduleCreate, ScheduleItem
from app.schemas.auth import UserSummary
from app.schemas.common import MessageResponse

router = APIRouter(prefix="/admin", tags=["S08 Admin Settings"])


@router.get("/users", response_model=list[UserSummary])
def list_users() -> list[UserSummary]:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.post("/users", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user(payload: AdminUserCreate) -> UserSummary:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.put("/users/{user_id}", response_model=UserSummary)
def update_user(user_id: int, payload: AdminUserUpdate) -> UserSummary:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.post("/users/{user_id}/unlock", response_model=MessageResponse)
def unlock_user(user_id: int) -> MessageResponse:
    """S01 5회 실패로 잠긴 계정 관리자 해제"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.post("/users/{user_id}/reset-password", response_model=MessageResponse)
def reset_user_password(user_id: int) -> MessageResponse:
    """관리자 임시 비밀번호 초기화"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.get("/admission-schedules", response_model=list[ScheduleItem])
def list_schedules() -> list[ScheduleItem]:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.post("/admission-schedules", response_model=ScheduleItem, status_code=status.HTTP_201_CREATED)
def create_schedule(payload: ScheduleCreate) -> ScheduleItem:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.put("/admission-schedules/{schedule_id}", response_model=ScheduleItem)
def update_schedule(schedule_id: int, payload: ScheduleCreate) -> ScheduleItem:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.delete("/admission-schedules/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(schedule_id: int) -> None:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A5 구현")


@router.get("/permissions")
def get_permissions_matrix() -> dict[str, Any]:
    """S08 역할별 권한 매트릭스 조회"""
    return {
        "roles": ["REQUESTER", "REVIEWER", "ADMIN"],
        "matrix": [
            {"feature": "콘텐츠 요청 등록·임시저장 (S03)", "REQUESTER": True, "REVIEWER": False, "ADMIN": True},
            {"feature": "자동트리거 규칙 관리 (S04)", "REQUESTER": False, "REVIEWER": False, "ADMIN": True},
            {"feature": "실패 단계 수동 재시도 (S05)", "REQUESTER": False, "REVIEWER": False, "ADMIN": True},
            {"feature": "검수 승인·반려·부분재생성 (S06)", "REQUESTER": False, "REVIEWER": True, "ADMIN": True},
            {"feature": "배포 실행·예약·취소 (S07)", "REQUESTER": False, "REVIEWER": False, "ADMIN": True},
            {"feature": "시스템 설정·계정·비용 관리 (S08)", "REQUESTER": False, "REVIEWER": False, "ADMIN": True},
        ],
    }


@router.get("/policies", response_model=PolicyUpdate)
def get_policies() -> PolicyUpdate:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.put("/policies", response_model=PolicyUpdate)
def update_policies(payload: PolicyUpdate) -> PolicyUpdate:
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.get("/costs/summary")
def get_cost_summary() -> dict[str, Any]:
    """월간·요청별 AI 생성 비용 요약"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")


@router.get("/audit-logs")
def list_audit_logs() -> dict[str, Any]:
    """시스템 설정 변경 이력"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A6 구현")
