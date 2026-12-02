import boto3
from botocore.client import Config

from app.core.config import settings


def get_s3_client(public: bool = False):
    endpoint = settings.s3_public_endpoint_url if public else settings.s3_endpoint_url
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        region_name=settings.s3_region,
        config=Config(signature_version="s3v4"),
    )


def create_presigned_upload_url(object_key: str, content_type: str, expires_in: int = 600) -> str:
    client = get_s3_client(public=True)
    return client.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.s3_bucket_name,
            "Key": object_key,
            "ContentType": content_type,
        },
        ExpiresIn=expires_in,
    )


def create_presigned_download_url(object_key: str, filename: str | None = None, expires_in: int = 900) -> str:
    client = get_s3_client(public=True)
    params = {"Bucket": settings.s3_bucket_name, "Key": object_key}
    if filename:
        params["ResponseContentDisposition"] = f'attachment; filename="{filename}"'
    return client.generate_presigned_url("get_object", Params=params, ExpiresIn=expires_in)
