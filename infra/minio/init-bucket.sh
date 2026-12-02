#!/bin/sh
set -e

echo "Configuring local MinIO bucket and CORS..."
mc alias set local http://minio:9000 "${S3_ACCESS_KEY}" "${S3_SECRET_KEY}"
mc mb --ignore-existing "local/${S3_BUCKET_NAME}"
mc anonymous set download "local/${S3_BUCKET_NAME}" || true
echo "MinIO bucket '${S3_BUCKET_NAME}' ready."
