from fastapi import APIRouter, HTTPException, status

from app.schemas.auth import LoginRequest, LoginResponse, PasswordResetRequest, UserSummary
from app.schemas.common import MessageResponse

router = APIRouter(prefix="/auth", tags=["S01 Auth"])


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest) -> LoginResponse:
    """S01 로그인 (5회 연속 실패 시 423 Locked)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/refresh", response_model=MessageResponse)
def refresh_token() -> MessageResponse:
    """Access Token 재발급 (HttpOnly Refresh Cookie)"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout() -> None:
    """로그아웃 및 Refresh 쿠키 삭제"""
    return None


@router.get("/me", response_model=UserSummary)
def get_me() -> UserSummary:
    """현재 로그인 사용자 정보 및 역할 조회"""
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: A2 구현")


@router.post("/password-reset", response_model=MessageResponse)
def request_password_reset(payload: PasswordResetRequest) -> MessageResponse:
    """비밀번호 재설정 요청"""
    return MessageResponse(message=f"{payload.email} 계정의 비밀번호 재설정 요청이 접수되었습니다.")
