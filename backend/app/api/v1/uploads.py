from uuid import uuid4

from fastapi import APIRouter

from app.core.config import settings
from app.core.storage import create_presigned_upload_url
from app.schemas.request import PresignUploadRequest, PresignUploadResponse

router = APIRouter(prefix="/uploads", tags=["S03 Uploads"])


@router.post("/presign", response_model=PresignUploadResponse)
def create_presigned_upload(payload: PresignUploadRequest) -> PresignUploadResponse:
    """S03 참고 이미지 직접 업로드용 Presigned PUT URL 발급"""
    ext = payload.file_name.rsplit(".", 1)[-1].lower() if "." in payload.file_name else "png"
    asset_key = f"uploads/reference/{uuid4().hex}.{ext}"
    upload_url = create_presigned_upload_url(asset_key, payload.content_type)
    file_url = f"{settings.s3_public_endpoint_url}/{settings.s3_bucket_name}/{asset_key}"
    return PresignUploadResponse(upload_url=upload_url, file_url=file_url, asset_key=asset_key)
