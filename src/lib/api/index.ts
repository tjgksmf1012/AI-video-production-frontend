/**
 * API 레이어 통합 진입점(Barrel Export)
 *
 * 역할:
 * - 프론트엔드 전역 스토어(`AppStoreProvider`)와 각 화면(S01~S08, 공개 `/shorts`)이
 *   개별 API 파일 경로를 알지 못해도 `@/lib/api` 단일 경로로 필요한 함수와 타입을 임포트할 수 있게 합니다.
 *
 * 연결 구성:
 * - `client`: 공통 HTTP 클라이언트(`apiFetch`), 토큰/세션 에포크 관리, Presigned 업로드
 * - `types`: 백엔드 요청/응답 DTO 및 목록 언래핑 유틸
 * - `auth` / `requests` / `publications` / `admin`: 도메인별 REST API 호출 함수
 */

/** 알림 및 S08 관리자 설정(사용자·입시일정·시나리오 프리셋·정책·감사로그·시스템 상태) API */
export * from "@/lib/api/admin";
/** S01 인증(로그인·로그아웃·내 정보·비밀번호 변경/초기화 요청) API */
export * from "@/lib/api/auth";
/** 공통 fetch 래퍼, 세션/토큰 상태 관리, ApiError 및 Presigned URL 직접 업로드 유틸 */
export * from "@/lib/api/client";
/** 충남도립대학교 공식 사진함 (`www.cnsu.ac.kr` 동기화) API */
export * from "@/lib/api/campus-photos";
/** S02 대시보드 · S03 스마트 제작 · S04 요청/자동규칙 · S05 진행 · S06 검수 API */
export * from "@/lib/api/requests";
/** 프론트-백엔드 간 요청/응답 DTO 인터페이스 및 페이징 응답 정규화 유틸 */
export * from "@/lib/api/types";
