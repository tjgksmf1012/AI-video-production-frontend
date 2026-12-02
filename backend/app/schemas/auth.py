from pydantic import BaseModel, EmailStr

from app.models.enums import UserRole, UserStatus


class UserSummary(BaseModel):
    id: int
    name: str
    dept: str
    email: EmailStr
    role: UserRole
    status: UserStatus


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = False


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class PasswordResetRequest(BaseModel):
    email: EmailStr
