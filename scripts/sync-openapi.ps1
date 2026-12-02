# FastAPI OpenAPI 스펙을 프론트엔드 TypeScript 타입으로 자동 동기화
param(
    [string]$OpenApiUrl = "http://localhost:8000/openapi.json"
)

$outFile = Join-Path $PSScriptRoot "..\frontend\src\lib\api\schema.d.ts"
Write-Host "Fetching OpenAPI schema from $OpenApiUrl ..."
npx --prefix (Join-Path $PSScriptRoot "..\frontend") openapi-typescript $OpenApiUrl -o $outFile
Write-Host "Updated $outFile"
