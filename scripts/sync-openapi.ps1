# Spring Boot (Springdoc OpenAPI) 스키마 -> Frontend TypeScript 타입 동기화
param(
  [string]$OpenApiUrl = "http://localhost:8080/v3/api-docs"
)

$ErrorActionPreference = "Stop"
npx openapi-typescript $OpenApiUrl -o ./src/lib/api/schema.d.ts
Write-Host "Synced OpenAPI types from $OpenApiUrl -> ./src/lib/api/schema.d.ts"
