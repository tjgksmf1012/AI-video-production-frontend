"use client";

/**
 * ============================================================================
 * 충남도립대학교 AI 홍보영상 제작 포털 — 프론트엔드 중앙 상태 스토어 (AppStore)
 * ============================================================================
 *
 * ■ 전체 시스템에서의 역할
 * - 앱 전역(`AppStoreProvider` / `useAppStore`)에서 인증 세션, 3단계 스마트 스튜디오,
 *   5단계 영상 제작 파이프라인, 검수·자막 재합성·부분 재생성, 홈페이지 배포, 알림,
 *   관리자 운영(사용자·입시 일정·자동 생성 규칙·시나리오 프리셋·운영 정책·감사 로그)까지
 *   모든 도메인 상태와 비동기 액션을 단일 React Context로 통합 관리합니다.
 * - 앞단 연결: 대시보드, 요청 목록, 3단계 스튜디오, 진행률 모니터, 검수실, 배포 관리,
 *   관리자 설정 등 포털의 모든 화면 컴포넌트가 `useAppStore()`를 통해 상태와 액션을 소비합니다.
 * - 뒷단 연결: `@/lib/api`(Spring Boot REST API 클라이언트), `@/lib/config`(`USE_MOCK_API` 플래그),
 *   `@/lib/utils/permissions`(RBAC 정책 매트릭스), `@/types/domain`(도메인 모델).
 *
 * ■ 이중 실행 모드 아키텍처 (Fail-Closed 실서버 연동 vs Mock 단독 시연)
 * 1) 실서버 연동 모드 (`USE_MOCK_API === false`, 기본 운영 모드):
 *    - 하드코딩된 시드 데이터를 초기 상태에 일절 주입하지 않습니다(`[]`).
 *    - 백엔드 REST API만을 단일 진실 공급원(SSOT)으로 사용하며, 통신 오류나 세션 만료 시
 *      임의로 Mock 데이터로 폴백하지 않고 안전하게 실패(Fail-Closed) 처리합니다.
 * 2) 단독 시연 모드 (`USE_MOCK_API === true`, 오프라인 데모/프로토타입용):
 *    - 백엔드 없이 브라우저만으로 전체 제작·검수·배포·관리자 시나리오를 시연합니다.
 *    - 시드 데이터 + 로컬 스마트 시안 생성기 + 300ms 디바운스 `localStorage` 영속화
 *      (5MB 쿼터 초과 시 감사 로그·완료 요청 시안 자동 슬림화 복구 포함)로 동작합니다.
 *
 * ■ 핵심 동시성·경쟁 조건(Race Condition) 방어 메커니즘
 * - `sessionGenRef`: 로그인 계정 전환·로그아웃마다 단조 증가하는 세션 세대 토큰.
 *   모든 비동기 API 요청 시작 시 `genAtStart`를 기록하고 응답 수신 시 대조하여,
 *   로그아웃이나 타 계정 전환 이후 도착한 지연 응답이 새 세션 상태를 오염시키는 것을 차단합니다.
 * - `hydrationGenRef` & `hydratingPromiseRef`: 동시 다발적인 전체 하이드레이션 호출을
 *   단일 Promise로 병합(dedupe)하고, 최신 세대 응답만 상태에 반영합니다.
 * - `notifMutationGenRef` & `notifInFlightRef`: 알림 낙관적 읽음 처리 중 백그라운드 목록 조회가
 *   도착해 방금 읽은 알림을 다시 미읽음으로 덮어쓰는 현상을 방지합니다.
 * - `lastHydratedRef`: 2.5초 신선도 캐시로 잦은 탭/페이지 이동 시 중복 조회를 억제하고,
 *   변경 작업 직후 `invalidateServerFreshness()`로 캐시를 즉시 무효화합니다.
 *
 * ■ 멀티탭 동기화 & 권한 가드
 * - `window.storage` 이벤트와 `cnsu:session-expired` 커스텀 이벤트를 구독해
 *   타 탭 로그아웃(`LOGOUT_MARKER_KEY`), 토큰 만료(편집 중 작업 보호용 재로그인 모달),
 *   타 탭 계정 전환(`getMeApi` 재조회)을 실시간 동기화합니다.
 * - `canViewRequest` / `canEditRequest` / `canDeleteRequest`로 역할·정책·상태별
 *   UI 가드를 제공하며, 실서버 모드에서는 백엔드가 최종 권한을 다시 검증합니다.
 *
 * ■ 파일 구성 목차
 *  1. 토스트 타입 · 스토리지 키 · 공통 유틸리티 (프롬프트 안전 가드, 로컬 해시, 단계 빌더)
 *  2. 스마트 시안 · 수동 대본 분할 · 자막 큐 생성기 (Mock 시연 전용)
 *  3. Mock 모드 시드 데이터 (사용자 · 일정 · 트리거 · 요청 · 배포 · 알림 · 정책 · 감사 로그)
 *  4. 역할 기반 접근 제어(RBAC) 권한 헬퍼 (`canViewRequest` / `canDeleteRequest` / `canEditRequest`)
 *  5. Mock 로컬 영속 저장소(`localStorage`) 정제 및 레거시 마이그레이션
 *  6. Store 공개 인터페이스(`RequestUpsertInput`, `AppStoreValue`) 및 Context 정의
 *  7. `AppStoreProvider` 상태 · 경쟁 조건 방어 Ref · 토스트
 *  8. 서버 하이드레이션 · 초기 세션 복원 · 멀티탭 동기화 · 로컬 영속화
 *  9. 인증 및 계정 관리 (로그인 · 빠른 역할 전환 · 비밀번호 초기화/변경 · 로그아웃)
 * 10. 요청 및 3단계 스마트 스튜디오 (CRUD · 문서/사진 · AI 코치 · 시안 · 복제/삭제/취소)
 * 11. 파이프라인 진행 폴링 · 실패 재시도 · 무료 자막 재합성 · 검수 · 부분 재생성 · 다운로드
 * 12. 자동 생성 트리거 관리 (관리자 전용)
 * 13. 홈페이지 배포 관리 (즉시/예약 배포 · 예약 취소 · 공개 게시 내리기)
 * 14. 알림 관리 (낙관적 읽음 처리 및 실패 롤백)
 * 15. 관리자 운영 기능 (사용자 · 입시 일정 · 시나리오 프리셋 · 운영 정책)
 * 16. 역할 기반 알림 스코핑 · Context 값 메모이제이션 · `useAppStore` 훅
 * ============================================================================
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

/** SSR 환경 경고 없이 클라이언트에서는 페인트·하위 useEffect 이전에 Ref를 동기화한다. */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
import { toast as sonnerToast } from "sonner";

import {
  ApiError,
  cancelPublicationApi,
  cancelRequestApi,
  changePasswordApi,
  clearStoredAccessToken,
  createPublicationApi,
  createRequestApi,
  createScheduleApi,
  createScenarioPresetApi,
  createTriggerApi,
  createUserApi,
  deleteRequestDocumentApi,
  deleteRequestsBulkApi,
  deleteScenarioPresetApi,
  deleteScheduleApi,
  deleteTriggerApi,
  duplicateRequestApi,
  extractErrorMessage,
  generateClarifyQuestionsApi,
  generateProposalsApi,
  getDashboardSummaryApi,
  getMeApi,
  getPolicyApi,
  getRequestApi,
  getRequestProgressApi,
  getVideoDownloadUrlApi,
  listAuditLogsApi,
  listNotificationsApi,
  listPublicationsApi,
  listRequestsApi,
  listScenarioPresetsApi,
  listSchedulesApi,
  listTriggersApi,
  listUsersApi,
  loginApi,
  LOGOUT_MARKER_KEY,
  logoutApi,
  markAllNotificationsReadApi,
  markIntentionalLogout,
  markNotificationReadApi,
  requestPartialRegenApi,
  requestPasswordResetApi,
  resetLocalSessionState,
  resetUserPasswordApi,
  retryFailedRequestApi,
  selectProposalApi,
  submitReviewApi,
  syncAccessTokenFromStorage,
  toggleTriggerApi,
  toggleUserStatusApi,
  TOKEN_LOCAL_KEY,
  unlockUserApi,
  unpublishPublicationApi,
  updatePolicyApi,
  updateProposalApi,
  updateRequestApi,
  updateScenarioPresetApi,
  updateScheduleApi,
  updateSubtitlesApi,
  updateTriggerApi,
  updateUserApi,
  uploadPhotoAssetApi,
  uploadRequestDocumentApi,
  type ClarifyRequestPayload,
  type ClarifyResponse,
  type DashboardSummaryResponse,
  type GenerateProposalsPayload,
  type ScenarioPresetPayload,
} from "@/lib/api";
import { buildPublicShareUrl, getNextPublicationId, sanitizeFileName, USE_MOCK_API } from "@/lib/config";
import {
  DEFAULT_ROLE_PERMISSIONS,
  hasRolePermission,
  sanitizeRolePermissions,
} from "@/lib/utils/permissions";
import { evaluateLocalPromptCoach } from "@/lib/utils/prompt-coach";
import {
  addDays,
  formatKstNow,
  getCurrentKstMonthStr,
  getNowKstDateTimeLocal,
  getTodayKstStr,
} from "@/lib/utils/date";
import {
  buildVideoCommonPromptSuffix,
  calcVideoClipsCostUsd,
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  DEFAULT_SCENARIO_PRESETS,
  getCutCountForDuration,
  PIPELINE_STEPS,
  VIDEO_CUT_SEC,
  type AdmissionSchedule,
  type AspectRatioCode,
  type AuditLogItem,
  type AutoTrigger,
  type BgmPresetCode,
  type ContentRequestItem,
  type NotificationItem,
  type PipelineStep,
  type ProposalScene,
  type ProposalVariant,
  type PublicationRecord,
  type RejectReasonCode,
  type RequestDocument,
  type RequestPhoto,
  type RequestStatus,
  type ScenarioPreset,
  type ScriptMode,
  type StepState,
  type SubtitleCue,
  type SubtitleStyleCode,
  type SystemPolicy,
  type UserRole,
  type UserSummary,
  type VideoDurationSec,
  type VideoResolution,
  type VideoVersion,
} from "@/types/domain";

// ============================================================================
// 1. 토스트 타입 · 스토리지 키 · 공통 유틸리티
// ============================================================================

/** 화면 하단 알림(Sonner 토스트)의 시각적 성격 */
export type ToastTone = "default" | "success" | "error" | "warning";

/** `showToast` 호출 시 전달하는 옵션 (톤 지정 또는 되돌리기 Undo 버튼 결합) */
export interface ShowToastOptions {
  type?: ToastTone;
  label?: string;
  onUndo?: () => void;
}

/** 단독 시연(Mock) 모드에서 포털 전체 상태 및 로그인 사용자 ID를 보관하는 브라우저 스토리지 키 */
const STORAGE_STATE_KEY = "cnsu_portal_state_v5";
const STORAGE_AUTH_LOCAL = "cnsu_auth_user_local_v5";
const STORAGE_AUTH_SESSION = "cnsu_auth_user_session_v5";

/** 대표 사진이 없는 요청 카드에 순환 배정할 기본 브랜드 썸네일 배경색과 캠퍼스 샘플 이미지 */
const THUMB_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#1F4252"];
const CAMPUS_IMAGES = CAMPUS_PHOTO_LIBRARY.map((p) => p.imageUrl);

/** 파이프라인 5단계 코드별 사용자 친화적 한국어 명칭 (Mock 진행 로그용) */
const STEP_KO_NAME: Record<PipelineStep, string> = {
  SCRIPT: "장면별 대본 나누기",
  TTS: "AI 한국어 음성 설정",
  CLIPS: "AI 장면 영상 만들기",
  SUBTITLE: "한글 자막 시간 맞추기",
  COMPOSE: "배경음악·자막 하나로 합치기",
};

/**
 * 단조 증가 고유 ID 생성기 (Mock 모드 전용).
 * 같은 밀리초(ms) 내에 연속 호출되거나 기존 시드 ID와 겹치는 문제를 막기 위해
 * `Date.now()`, 이전 카운터+1, 기존 목록 최대값+1 중 가장 큰 값을 반환합니다.
 */
let monotonicIdCounter = 0;
function nextUniqueId(existingIds: readonly number[] = []): number {
  const maxExisting = existingIds.length > 0 ? Math.max(...existingIds) : 0;
  monotonicIdCounter = Math.max(Date.now(), monotonicIdCounter + 1, maxExisting + 1);
  return monotonicIdCounter;
}

/**
 * AI 영상 생성용 영문 프롬프트 안전 가드 및 정규화 유틸리티.
 * - 사용자가 선택한 화면비율(`16:9` / `9:16`)과 충돌하는 잔존 비율 문구를 자동 치환합니다.
 * - 대학 홍보영상 품질 및 정책 위반을 막기 위해 3대 금지 가드
 *   (고교 교복 금지, 화면 내 왜곡 문자/로고 금지, 워터마크 금지)가 누락된 경우 자동으로 덧붙입니다.
 * - 백엔드/영상 엔진 입력 한도(2,000자)를 초과하지 않도록 안전하게 절단합니다.
 */
function enforcePromptSafety(
  prompt?: string,
  aspectRatio: AspectRatioCode = "16:9",
): string | undefined {
  if (prompt === undefined) return prompt;
  let normalized = prompt.trim();
  if (!normalized) return buildVideoCommonPromptSuffix(aspectRatio, false);

  // 선택된 화면비율과 충돌하는 하드코딩 비율 리터럴 자동 치환 (9:16 요청에 16:9 잔존 방지)
  if (aspectRatio === "9:16") {
    normalized = normalized
      .replace(/\bwidescreen\s+16:9\b/gi, "vertical 9:16")
      .replace(/\b16:9\b/g, "9:16");
  } else {
    normalized = normalized
      .replace(/\bvertical\s+9:16\b/gi, "widescreen 16:9")
      .replace(/\b9:16\b/g, "16:9");
  }

  const lower = normalized.toLowerCase();
  const hasUniformGuard =
    lower.includes("no high school uniforms") || lower.includes("no school uniforms");
  const hasTextGuard = lower.includes("no text on screen") || lower.includes("no text");
  const hasWatermarkGuard = lower.includes("no watermark");

  const missing: string[] = [];
  if (!hasUniformGuard) missing.push("no high school uniforms");
  if (!hasTextGuard) missing.push("no text on screen, no letters, no logos");
  if (!hasWatermarkGuard) missing.push("no watermark");

  if (missing.length === 0) {
    return normalized.length > 2000 ? normalized.slice(0, 2000).trimEnd() : normalized;
  }
  const suffix = `. ${missing.join(", ")}.`;
  const maxBaseLen = Math.max(0, 2000 - suffix.length);
  const cleanedBase = normalized.replace(/[.\s]+$/, "");
  const boundedBase =
    cleanedBase.length > maxBaseLen ? cleanedBase.slice(0, maxBaseLen).trimEnd() : cleanedBase;
  return `${boundedBase}${suffix}`;
}

/**
 * 로컬 스탠드얼론 모드 전용 단방향 다이제스트(평문 비밀번호 localStorage 저장 원천 차단)
 * 백엔드 실연동 시 서버 bcrypt/Argon2 + HttpOnly 쿠키 인증으로 대체됩니다.
 */
function hashLocalCredential(email: string, password: string): string {
  const input = `cnsu-v3::${email.trim().toLowerCase()}::${password}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `h3_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * 파이프라인 5단계(`SCRIPT` → `TTS` → `CLIPS` → `SUBTITLE` → `COMPOSE`) 상태 배열 생성기 (Mock 전용).
 * `activeIdx` 이전 단계는 DONE, 해당 인덱스는 RUNNING, 이후는 PENDING으로 채우며,
 * `failedAt`이 지정되면 해당 인덱스를 FAILED 상태와 복구 안내 메시지로 구성합니다.
 */
function makeSteps(
  activeIdx: number,
  durationSec: VideoDurationSec = 20,
  failedAt?: number,
  resolution: VideoResolution = "720p",
): StepState[] {
  const keys: PipelineStep[] = ["SCRIPT", "TTS", "CLIPS", "SUBTITLE", "COMPOSE"];
  const cutCount = getCutCountForDuration(durationSec);
  const clipCost = calcVideoClipsCostUsd(durationSec, resolution);
  const previews: Record<PipelineStep, string> = {
    SCRIPT: `5초 × ${cutCount}장면 대본과 화면 구성을 완료했습니다.`,
    TTS: `AI 한국어 음성 지시어 설정을 완료했습니다. (약 ${(durationSec - 0.6).toFixed(1)}초)`,
    CLIPS: `5초 × ${cutCount}장면(${resolution === "1080p" ? "고화질" : "일반 화질"}) AI 영상 제작을 완료했습니다.`,
    SUBTITLE: "장면별 한글 자막 시간 맞춤을 완료했습니다.",
    COMPOSE: `장면 전환 효과와 ${durationSec}초 배경음악, 선명한 한글 자막을 하나로 합쳤습니다.`,
  };
  return keys.map((step, i) => {
    const ko = STEP_KO_NAME[step];
    if (failedAt === i) {
      return {
        step,
        status: "FAILED",
        attempts: 2,
        costUsd: step === "CLIPS" ? +(clipCost / cutCount).toFixed(2) : 0,
        log: `${ko} 중 일부 장면 응답이 지연되었습니다.`,
        error:
          "영상 제작 서버 응답이 일시적으로 지연되었습니다. '다시 시도'를 누르면 멈춘 장면부터 이어서 제작합니다.",
      };
    }
    if (i < activeIdx) {
      return {
        step,
        status: "DONE",
        attempts: 1,
        costUsd: step === "CLIPS" ? clipCost : step === "SCRIPT" ? 0.01 : 0,
        durationSec: step === "CLIPS" ? 32 : 4,
        log: `${ko} 완료`,
        previewText: previews[step],
      };
    }
    if (i === activeIdx) {
      return {
        step,
        status: "RUNNING",
        attempts: 1,
        costUsd: 0,
        log: `${ko} 진행 중…`,
        previewText:
          step === "CLIPS"
            ? `${cutCount}개 장면을 순차 제작하고 있습니다.`
            : undefined,
      };
    }
    return { step, status: "PENDING", attempts: 0, costUsd: 0, log: "대기 중" };
  });
}

// ============================================================================
// 2. 스마트 시안 · 수동 대본 분할 · 자막 큐 생성기 (단독 시연 / Mock 전용)
// ============================================================================

/**
 * 사용자가 직접 작성한 한국어 대본을 N개 컷(`count`)에 균등 배분하는 분할기.
 * 1순위: 문장 종결부호(`.!?`) 기준으로 자연스럽게 묶어 배분
 * 2순위: 어절(공백) 기준 분할 — 단, `학생부 60%`, `9월 8일` 등 숫자/단위 어구가 두 컷으로 쪼개지지 않도록 앞 어절과 결합
 * 3순위: 공백 없는 장문 또는 어절 수 부족 시 유니코드 문자(grapheme) 단위로 균등 분할
 */
function splitManualScript(scriptText: string, count: number): string[] {
  const clean = scriptText.trim();
  if (!clean || count <= 0) return [];
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length >= count) {
    const res: string[] = [];
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const remainingSentences = sentences.length - cursor;
      const remainingSlots = count - i;
      const take = Math.ceil(remainingSentences / remainingSlots);
      const slice = sentences.slice(cursor, cursor + take).join(" ").trim();
      cursor += take;
      if (slice) res.push(slice);
    }
    return res;
  }

  // 어절(공백) 기준으로 분할하되, '학생부 60%'·'9월 8일' 등 숫자/단위 결합 어구는 한 덩어리로 묶어 절단을 방지
  const rawWords = clean.split(/\s+/).filter(Boolean);
  const words: string[] = [];
  for (const token of rawWords) {
    if (words.length > 0 && /^\d+(?:[.%월일차명건원초분]|학년도)/.test(token)) {
      words[words.length - 1] = `${words[words.length - 1]} ${token}`;
    } else {
      words.push(token);
    }
  }

  // 공백 없는 초장문(예: 100자 연속 입력) 또는 어절이 count보다 적은 경우 글자수 기준으로 균등 분배
  if (words.length < count) {
    const graphemes = Array.from(clean);
    if (graphemes.length <= count) return [clean];
    const parts: string[] = [];
    let gCursor = 0;
    for (let i = 0; i < count && gCursor < graphemes.length; i++) {
      const remChars = graphemes.length - gCursor;
      const remSlots = count - i;
      const take = Math.ceil(remChars / remSlots);
      const seg = graphemes.slice(gCursor, gCursor + take).join("").trim();
      gCursor += take;
      if (seg) parts.push(seg);
    }
    return parts;
  }

  const chunks: string[] = [];
  let cursor = 0;
  for (let i = 0; i < count && cursor < words.length; i++) {
    const remainingSlots = count - i;
    const remainingWords = words.slice(cursor);
    if (remainingSlots === 1) {
      chunks.push(remainingWords.join(" "));
      break;
    }
    const targetChars = remainingWords.join(" ").length / remainingSlots;
    let acc = words[cursor];
    let nextCursor = cursor + 1;
    while (
      nextCursor < words.length - (remainingSlots - 1) &&
      Math.abs((acc + " " + words[nextCursor]).length - targetChars) <=
        Math.abs(acc.length - targetChars)
    ) {
      acc += " " + words[nextCursor];
      nextCursor++;
    }
    chunks.push(acc);
    cursor = nextCursor;
  }
  return chunks.filter(Boolean);
}

/** 0-based 컷 인덱스를 `00:00~00:05` 형태의 5초 단위 타임코드 문자열로 포맷 */
function formatCutRange(idx: number): string {
  const start = String(idx * VIDEO_CUT_SEC).padStart(2, "0");
  const end = String((idx + 1) * VIDEO_CUT_SEC).padStart(2, "0");
  return `00:${start}~00:${end}`;
}

/**
 * 컷 순서와 장면 내용(라벨·한글 대본·영문 프롬프트)을 분석해 업로드된 사진 중 가장 어울리는 참고 사진을 자동 매핑합니다.
 * - 첫 컷(오프닝)·마지막 컷(엔딩)에는 캠퍼스 전경(`CAMPUS_AERIAL`)을 우선 배치
 * - 중간 컷은 실습실(`CLASSROOM_LAB`) · 기숙사/도서관(`FACILITY`) · 행사(`EVENT`) 키워드를 우선 매칭
 */
function inferAutoPhotoForCut(
  sceneNo: number,
  cutCount: number,
  label: string,
  narrationKo: string,
  visualPromptEn: string,
  photos?: RequestPhoto[],
): RequestPhoto | null {
  if (!photos || photos.length === 0) return null;
  const aerials = photos.filter((p) => p.sceneTag === "CAMPUS_AERIAL");
  const labs = photos.filter((p) => p.sceneTag === "CLASSROOM_LAB");
  const facilities = photos.filter((p) => p.sceneTag === "FACILITY");
  const characters = photos.filter((p) => p.sceneTag === "CHARACTER");
  const events = photos.filter((p) => p.sceneTag === "EVENT");

  if (sceneNo === 1) {
    return aerials[0] ?? photos[0];
  }
  if (sceneNo === cutCount) {
    return aerials[1] ?? aerials[0] ?? characters[0] ?? facilities[0] ?? photos[photos.length - 1];
  }

  const hay = `${label} ${narrationKo} ${visualPromptEn}`.toLowerCase();
  if (/실습|강의|랩|iot|아두이노|게임|3d|컴퓨터|코딩|lab|studio|equipment/.test(hay) && labs.length > 0) {
    return labs[(sceneNo - 2) % labs.length];
  }
  if (/기숙사|생활관|도서관|복지|dormitory|library/.test(hay) && facilities.length > 0) {
    return facilities[(sceneNo - 2) % facilities.length];
  }
  if (/특강|행사|설명회|축제|event/.test(hay) && events.length > 0) {
    return events[(sceneNo - 2) % events.length];
  }

  const nonAerials = [...labs, ...facilities, ...events, ...characters];
  if (nonAerials.length > 0) {
    return nonAerials[(sceneNo - 2) % nonAerials.length];
  }
  return photos[(sceneNo - 1) % photos.length];
}

/**
 * 기획 LLM(로컬 Ollama exaone3.5:7.8b) 장면 분할 결과를 시뮬레이션 (단독 시연 모드 전용):
 * 영상 총 길이(15s→3컷, 20s→4컷, 30s→6컷)에 맞춰 5초 단위 N컷(한글 대본 + 영문 Kling 프롬프트 + 자동 사진 매핑)을 생성합니다.
 */
export function buildSmartProposals(params: {
  title: string;
  dept?: string;
  purpose: string;
  durationSec?: VideoDurationSec;
  aspectRatio?: AspectRatioCode;
  scriptMode?: ScriptMode;
  scriptText?: string;
  selectedFacts?: string[];
  qaSelected?: Record<string, string[]>;
  photos?: RequestPhoto[];
}): ProposalVariant[] {
  const safeTitle = params.title.trim() || "입시 홍보영상";
  const dept = params.dept?.trim() || "충남도립대학교";
  const purpose = params.purpose.trim();
  const durationSec: VideoDurationSec = params.durationSec ?? 20;
  const aspectRatio: AspectRatioCode = params.aspectRatio ?? "16:9";
  const cutCount = getCutCountForDuration(durationSec);
  const facts = params.selectedFacts?.filter(Boolean) ?? [];
  const q1 = params.qaSelected?.keyStrengths ?? params.qaSelected?.q1 ?? [];
  const q2 = params.qaSelected?.lightingAndMood ?? params.qaSelected?.q2 ?? [];
  const q3 = params.qaSelected?.callToAction ?? params.qaSelected?.q3 ?? [];
  const q4 = params.qaSelected?.voiceAndDialogueStyle ?? params.qaSelected?.q4 ?? [];
  const q5 = params.qaSelected?.charactersAndOutfit ?? params.qaSelected?.q5 ?? [];

  const voiceCombined = q4.join(" ").trim();
  const isExplicitSilent =
    voiceCombined.startsWith("아니오") ||
    voiceCombined.includes("대사 최소화") ||
    voiceCombined.includes("자막 중심") ||
    voiceCombined.includes("자막만") ||
    voiceCombined.includes("BGM만");
  const isTalkingVideo = Boolean(
    voiceCombined &&
      !isExplicitSilent &&
      (voiceCombined.startsWith("예") ||
        voiceCombined.includes("직접 말") ||
        voiceCombined.includes("주인공") ||
        voiceCombined.includes("대화") ||
        voiceCombined.includes("인터뷰")),
  );
  const protagonistSpec = q5[0] ?? "AI 자동 추천";
  const isMaleProtagonist = protagonistSpec.includes("남");
  const isHighSchoolProtagonist = protagonistSpec.includes("고3");
  const speakerPronoun = isMaleProtagonist ? "He" : "She";
  const speakerVoiceProfile = isMaleProtagonist
    ? "young Korean male voice, warm and clear tenor, natural conversational pacing"
    : "young Korean female voice, bright and friendly tone, natural conversational pacing";

  const droneCommonSuffix = buildVideoCommonPromptSuffix(aspectRatio, false);
  const characterCommonSuffix = buildVideoCommonPromptSuffix(aspectRatio, true);

  const highlightPrimary =
    q1.length > 0 ? q1[0] : facts[0]?.slice(0, 14) || "전액장학금 혜택";
  const shortFact =
    (facts[0] || purpose || `${dept} 핵심 혜택`).slice(0, 13).trim();
  const ctaLine =
    q3[0] === "입시설명회 신청"
      ? "지금 입시설명회를 신청해 보세요."
      : q3[0] === "수시 원서접수 일정 강조"
        ? "2027 수시 원서접수, 지금 지원하세요."
        : "2027 모집요강, 입학처에서 확인하세요.";

  const shortTitle = safeTitle.slice(0, 13).trim();

  const manualParts =
    params.scriptMode === "MANUAL" && params.scriptText?.trim()
      ? splitManualScript(params.scriptText, cutCount)
      : [];

  const toneTag = q2[0] ? ` (${q2[0]})` : "";

  // 5초 1컷당 자연스러운 한국어 발화량(공백 제외 16~20자, 4.2자/초 기준 약 4.0~4.8초)으로 구성
  const baseCutBlueprints = [
    {
      labelA: `${dept} 드론 오프닝`,
      labelB: "핵심 혜택 시선 집중",
      labelC: "칠갑산 아침 캠퍼스",
      bg: "#1B365D",
      img: "/samples/campus/campus-autumn.jpg",
      hasCharacter: false,
      koA: `충남 공립대, ${dept} 안내입니다.`,
      koB: `${highlightPrimary}, 지금 시작해요!`,
      koC: `칠갑산 캠퍼스, ${dept}의 아침.`,
      en: `A slow ascending aerial drone shot at sunrise over a modern Korean university campus with red brick and glass buildings and distant green mountains. ${droneCommonSuffix}`,
    },
    {
      labelA: "전액장학금 · 핵심 강점",
      labelB: "전공 강의 · 멘토링",
      labelC: "캠퍼스 산책로 등교",
      bg: "#264653",
      img: "/samples/campus/lecture-hall.jpg",
      hasCharacter: true,
      koA: `${highlightPrimary}, 학비 걱정 없어요.`,
      koB: "교수님 밀착 멘토링으로 성장해요.",
      koC: "전액장학금 속에 등교하는 아침.",
      en: `Inside a bright modern Korean university lecture hall, a professor gestures warmly while students take notes on laptops; smooth forward gimbal glide. ${characterCommonSuffix}`,
    },
    {
      labelA: "첨단 실습 환경",
      labelB: "현장 실무 프로젝트",
      labelC: "도서관 · 자기주도 성장",
      bg: "#1E4337",
      img: "/samples/campus/ai-lab.jpg",
      hasCharacter: true,
      koA: `${shortFact}, 실습실에서 키워요.`,
      koB: `${shortFact}, 현장 장비로 배워요.`,
      koC: "도서관과 실습실에서 쌓는 내일.",
      en: `Medium close-up shot in a high-tech Korean university laboratory of students collaboratively operating modern equipment with focused expressions. ${characterCommonSuffix}`,
    },
    {
      labelA: "신축 기숙사 · 복지",
      labelB: "취업 · 공직 합격 로드맵",
      labelC: "동기들과 팀 프로젝트",
      bg: "#2B3A4A",
      img: "/samples/campus/dormitory.jpg",
      hasCharacter: true,
      koA: "신축 기숙사와 취업 지원도 든든해요.",
      koB: "높은 공직·취업 합격률에 도전해요!",
      koC: "동기들과 꿈을 현실로 만드는 시간.",
      en: `Smooth tracking shot of cheerful Korean university students walking together in front of a clean modern campus dormitory building in warm afternoon light. ${characterCommonSuffix}`,
    },
    {
      labelA: "전공 특화 실습 현장",
      labelB: "생생한 캠퍼스 에너지",
      labelC: "따뜻한 캠퍼스 오후",
      bg: "#4A3F35",
      img: "/samples/campus/culinary-lab.jpg",
      hasCharacter: true,
      koA: "면접 중심 선발로 잠재력을 봅니다.",
      koB: "성적 너머 나만의 강점으로 도전해요.",
      koC: "매일 새 가능성을 만나는 캠퍼스.",
      en: `Cinematic slow-motion shot of Korean university students smiling and collaborating in a sunlit creative studio space with shallow bokeh. ${characterCommonSuffix}`,
    },
    {
      labelA: "모집 일정 · 지원 엔딩",
      labelB: "원서접수 행동 유도",
      labelC: "캠퍼스 파노라마 엔딩",
      bg: "#0F3D75",
      img: "/samples/campus/library.jpg",
      hasCharacter: true,
      koA: ctaLine,
      koB: `${shortTitle}, 지금 지원하세요.`,
      koC: ctaLine,
      en: `Korean university students sitting on a sunlit green lawn; one ${isMaleProtagonist ? "male" : "female"} student smiles warmly toward the camera as it pulls back to reveal the wide campus panorama. ${characterCommonSuffix}`,
    },
  ];

  // cutCount(2, 3, 4, 5, 6)에 맞춰 오프닝·중간 핵심 컷·엔딩 컷이 항상 자연스럽게 포함되도록 선택 (v2.33)
  const selectedIndices =
    cutCount === 2
      ? [0, 5]
      : cutCount === 3
        ? [0, 2, 5]
        : cutCount === 4
          ? [0, 1, 2, 5]
          : cutCount === 5
            ? [0, 1, 2, 3, 5]
            : [0, 1, 2, 3, 4, 5];

  const buildScenes = (variant: "A" | "B" | "C"): ProposalScene[] =>
    selectedIndices.map((bpIdx, idx) => {
      const bp = baseCutBlueprints[bpIdx];
      const defaultKo = variant === "A" ? bp.koA : variant === "B" ? bp.koB : bp.koC;
      const label = variant === "A" ? bp.labelA : variant === "B" ? bp.labelB : bp.labelC;
      const isManualMode = params.scriptMode === "MANUAL" && manualParts.length > 0;
      const narration = isManualMode ? (manualParts[idx] ?? "") : (manualParts[idx] || defaultKo);
      let visualEn = bp.en;
      // 화자가 직접 말하는(Talking Video) 선택 시 영문 프롬프트에 한국어 발화 대사·목소리 톤·립싱크 지시어 주입
      if (isTalkingVideo && bp.hasCharacter && narration) {
        const personaDesc = isHighSchoolProtagonist
          ? `Korean high school senior (${isMaleProtagonist ? "male" : "female"})`
          : `Korean university student (${isMaleProtagonist ? "male" : "female"})`;
        visualEn = `${visualEn} ${speakerPronoun} (${personaDesc}) says in Korean, friendly tone: "${narration}" / ${speakerVoiceProfile} / clear Korean speech, precise lip sync, one speaker only, no subtitles, quiet room tone.`;
      }
      const matchedPhoto = inferAutoPhotoForCut(
        idx + 1,
        cutCount,
        label,
        narration,
        visualEn,
        params.photos,
      );
      // 강의실/실습실 사진 참고 시 배경 현수막·모니터 글자 깨짐 및 주변 인물 얼굴 복제 방지 지시어 보강
      if (
        matchedPhoto?.sceneTag === "CLASSROOM_LAB" &&
        !visualEn.toLowerCase().includes("blur background banners")
      ) {
        visualEn = `${visualEn} Use shallow depth of field to softly blur background banners and screen text so no warped text appears, without copying bystanders' faces.`;
      }
      return {
        sceneNo: idx + 1,
        durationSec: VIDEO_CUT_SEC,
        timeRangeLabel: formatCutRange(idx),
        label,
        bg: matchedPhoto?.color ?? bp.bg,
        imageUrl: matchedPhoto?.imageUrl ?? matchedPhoto?.dataUrl ?? bp.img,
        narrationKo: narration,
        visualPromptEn: visualEn,
        photoId: matchedPhoto?.id ?? null,
      };
    });

  return [
    {
      id: "prop-a",
      code: "A",
      name: manualParts.length > 0 ? "입력 대본 반영 · 공식형" : "공식 · 신뢰형",
      tone: `5초 × ${cutCount}컷 · 명확하고 차분한 안내${toneTag}`,
      scenes: buildScenes("A"),
    },
    {
      id: "prop-b",
      code: "B",
      name: "핵심 혜택 · 임팩트",
      tone: `5초 × ${cutCount}컷 · 첫 5초 시선 집중${toneTag}`,
      scenes: buildScenes("B"),
    },
    {
      id: "prop-c",
      code: "C",
      name: "캠퍼스 감성 · 스토리",
      tone: `5초 × ${cutCount}컷 · 따뜻한 대학 일상${toneTag}`,
      scenes: buildScenes("C"),
    },
  ];
}

/** 제목·목적·영상 길이만으로 기본 3안 시안을 생성하는 간편 래퍼 (Mock 시드 및 빠른 초기화용) */
export function buildDefaultProposals(
  title: string,
  purpose: string,
  durationSec: VideoDurationSec = 20,
): ProposalVariant[] {
  return buildSmartProposals({ title, purpose, durationSec });
}

/**
 * 요청 정보와 대본을 바탕으로 5초 단위 한글 자막 큐(`SubtitleCue[]`)를 생성합니다 (Mock 전용).
 * - 한글 종성(받침) 유무를 판별해 학과명 뒤 조사(`와/과`)를 자연스럽게 연결합니다.
 * - `withV1Typo=true` 지정 시 검수 반려 → 자막 수정 시연용 날짜 오타(`9월 9일`)를 의도적으로 삽입합니다.
 */
export function buildCuesForRequest(opts: {
  title: string;
  dept: string;
  purpose: string;
  durationSec: VideoDurationSec;
  scriptText?: string;
  withV1Typo?: boolean;
}): SubtitleCue[] {
  const { title, dept, purpose, durationSec, scriptText, withV1Typo } = opts;
  const count = getCutCountForDuration(durationSec);

  const manualParts = scriptText?.trim() ? splitManualScript(scriptText, count) : [];

  const sceneLabels = [
    `CUT 01 · ${dept} 오프닝`,
    "CUT 02 · 핵심 장학·혜택",
    "CUT 03 · 첨단 실습 현장",
    "CUT 04 · 기숙사·진로 지원",
    "CUT 05 · 면접·전형 포인트",
    "CUT 06 · 충남도립대 엔딩",
  ];

  const withWaGwa = (word: string): string => {
    const trimmed = word.trim();
    if (!trimmed) return "과";
    const lastCode = trimmed.charCodeAt(trimmed.length - 1);
    if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
      const jong = (lastCode - 0xac00) % 28;
      return `${trimmed}${jong === 0 ? "와" : "과"}`;
    }
    return `${trimmed}와`;
  };

  const fallbackTexts = [
    `${withWaGwa(dept)} 함께하는 미래! ${title}`,
    purpose.slice(0, 46) || "전국 최초 전액장학금과 실무 중심 교육으로 꿈을 키웁니다.",
    withV1Typo
      ? `${title} — 9월 9일부터 원서접수가 시작됩니다.`
      : `${title} — 9월 8일부터 원서접수가 시작됩니다.`,
    "쾌적한 신축 기숙사와 체계적인 취업·공직 지원 프로그램을 만나보세요.",
    "내신보다 열정과 가능성으로 평가받는 면접 중심 전형에 도전하세요.",
    "등록금 걱정 없이 충남도립대학교에서 빛나는 내일을 시작하세요.",
  ];

  return Array.from({ length: count }, (_, idx) => {
    const startSec = idx * VIDEO_CUT_SEC;
    const endSec = (idx + 1) * VIDEO_CUT_SEC;
    const isLast = idx === count - 1;
    let text =
      manualParts[idx] ||
      (isLast ? fallbackTexts[fallbackTexts.length - 1] : fallbackTexts[idx]) ||
      fallbackTexts[fallbackTexts.length - 1];
    if (withV1Typo && idx === Math.min(2, count - 1)) {
      text = text.includes("9월 8일")
        ? text.replace("9월 8일", "9월 9일")
        : `${title} — 9월 9일부터 원서접수가 시작됩니다.`;
    }
    return {
      index: idx + 1,
      startSec,
      endSec,
      sceneLabel: isLast ? `CUT 0${count} · 지원 안내 엔딩` : (sceneLabels[idx] ?? `CUT 0${idx + 1}`),
      text,
    };
  });
}

// ============================================================================
// 3. Mock 모드 시드 데이터 (USE_MOCK_API === true 에서만 초기 상태로 주입됨)
// ============================================================================

/** 단독 시연용 기본 계정 4종 (관리자, 요청자, 검수자, 5회 실패 잠금 체험용 계정) */
const INITIAL_USERS: UserSummary[] = [
  {
    id: 1,
    name: "김진욱",
    dept: "입학홍보처",
    email: "admin@cnsu.ac.kr",
    role: "ADMIN",
    status: "ACTIVE",
    failedLoginCount: 0,
    lastLoginAt: "2026-12-03 00:15",
    mustChangePassword: false,
  },
  {
    id: 2,
    name: "박서윤",
    dept: "컴퓨터공학과",
    email: "requester@cnsu.ac.kr",
    role: "REQUESTER",
    status: "ACTIVE",
    failedLoginCount: 0,
    lastLoginAt: "2026-12-02 17:42",
    mustChangePassword: false,
  },
  {
    id: 3,
    name: "이민호",
    dept: "홍보전략팀",
    email: "reviewer@cnsu.ac.kr",
    role: "REVIEWER",
    status: "ACTIVE",
    failedLoginCount: 0,
    lastLoginAt: "2026-12-02 18:10",
    mustChangePassword: false,
  },
  {
    id: 4,
    name: "정다은",
    dept: "자치행정학과",
    email: "daeun@cnsu.ac.kr",
    role: "REQUESTER",
    status: "LOCKED",
    failedLoginCount: 5,
    lastLoginAt: "2026-12-01 11:05",
    mustChangePassword: false,
  },
];

/** 단독 시연용 기본 비밀번호 다이제스트 맵 (초기 시연 비밀번호는 단방향 해시 형태로만 보관) */
const INITIAL_PASSWORD_HASHES: Record<string, string> = {
  "admin@cnsu.ac.kr": hashLocalCredential("admin@cnsu.ac.kr", "cnsu2027!"),
  "requester@cnsu.ac.kr": hashLocalCredential("requester@cnsu.ac.kr", "cnsu2027!"),
  "reviewer@cnsu.ac.kr": hashLocalCredential("reviewer@cnsu.ac.kr", "cnsu2027!"),
  "daeun@cnsu.ac.kr": hashLocalCredential("daeun@cnsu.ac.kr", "cnsu2027!"),
};

/** 단독 시연용 대학 입시 주요 일정 시드 */
const INITIAL_SCHEDULES: AdmissionSchedule[] = [
  { id: 1, name: "2027 수시 1차 원서접수", baseDate: "2026-12-10" },
  { id: 2, name: "찾아가는 입시설명회", baseDate: "2026-12-27" },
  { id: 3, name: "2027 수시 2차 모집", baseDate: "2027-01-15" },
  { id: 4, name: "2027 정시 원서접수", baseDate: "2027-02-05" },
];

/** 단독 시연용 D-day 기준 자동 영상 생성 트리거 시드 */
const INITIAL_TRIGGERS: AutoTrigger[] = [
  {
    id: 1,
    name: "수시 1차 D-7 전액장학금 안내",
    scheduleId: 1,
    offsetDays: 7,
    durationSec: 20,
    ttsVoice: "ko_female_bright",
    active: true,
    lastTriggeredAt: "2026-12-03 09:00",
  },
  {
    id: 2,
    name: "수시 1차 D-3 마감 임박 알림",
    scheduleId: 1,
    offsetDays: 3,
    durationSec: 15,
    ttsVoice: "ko_female_anchor",
    active: true,
    lastTriggeredAt: null,
  },
  {
    id: 3,
    name: "입시설명회 D-10 사전 홍보",
    scheduleId: 2,
    offsetDays: 10,
    durationSec: 30,
    ttsVoice: "ko_male_trust",
    active: true,
    lastTriggeredAt: null,
  },
  {
    id: 4,
    name: "수시 2차 D-7 학과 소개",
    scheduleId: 3,
    offsetDays: 7,
    durationSec: 20,
    ttsVoice: "ko_female_bright",
    active: false,
    lastTriggeredAt: null,
  },
];

/**
 * 단독 시연용 영상 제작 요청 시드 24건 생성.
 * - 상단 6건(`featured`): 검수 대기(v1→v2 수정 이력 포함), 생성 중, 반려, 실패, 시안 완료, 배포 대기 등
 *   모든 핵심 업무 화면을 즉시 체험할 수 있는 대표 시나리오
 * - 하단 18건(`extras`): 페이지네이션·필터·대시보드 통계를 풍부하게 채우는 다양한 학과·상태 분포 데이터
 */
function createInitialRequests(): ContentRequestItem[] {
  const featured: ContentRequestItem[] = [
    {
      id: 124,
      title: "2027 수시 1차 전액장학금 안내",
      dept: "입학홍보처",
      requesterName: "박서윤",
      requesterId: 2,
      purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택 안내",
      durationSec: 20,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "campus_bright",
      scriptMode: "AI",
      scriptText:
        "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 현장 중심 실무 교육으로 취업과 공직 진출까지 한 번에. 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 당신의 빛나는 내일을 시작하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-10",
      status: "REVIEW_PENDING",
      currentVersion: 2,
      totalCostUsd: +(calcVideoClipsCostUsd(20, "720p") + 0.02).toFixed(2),
      thumbColor: "#1B365D",
      thumbImageUrl: "/samples/campus/campus-autumn.jpg",
      createdAt: "2026-12-02 14:20",
      updatedAt: "2026-12-02 16:05",
      documents: [
        {
          id: "doc-1",
          name: "2027_수시모집요강.pdf",
          sizeLabel: "2.4MB",
          facts: ["수시 1차 9월 8일 시작", "전국 최초 전액장학금", "신축 기숙사 완비"],
        },
      ],
      photos: [
        {
          id: "p-1",
          name: "칠갑산_캠퍼스_전경.jpg",
          color: "#1B365D",
          imageUrl: "/samples/campus/campus-autumn.jpg",
          role: "I2V_REF",
        },
        {
          id: "p-2",
          name: "신축_학생생활관.jpg",
          color: "#2B3A4A",
          imageUrl: "/samples/campus/dormitory.jpg",
          role: "ENDING_CARD",
        },
      ],
      proposals: buildSmartProposals({
        title: "2027 수시 1차 전액장학금 안내",
        dept: "입학홍보처",
        purpose: "전액장학금과 기숙사 혜택",
      }),
      selectedProposalId: "prop-a",
      steps: makeSteps(5, 20),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-02 14:35",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "2027 수시 1차 전액장학금 안내",
            dept: "입학홍보처",
            purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택 안내",
            durationSec: 20,
            scriptText:
              "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 현장 중심 실무 교육으로 취업과 공직 진출까지 한 번에. 2027 수시 1차 원서접수가 9월 9일부터 시작됩니다. 등록금 걱정 없이 당신의 빛나는 내일을 시작하세요.",
            withV1Typo: true,
          }),
          note: "최초 생성본",
        },
        {
          version: 2,
          createdAt: "2026-12-02 16:05",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "2027 수시 1차 전액장학금 안내",
            dept: "입학홍보처",
            purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택 안내",
            durationSec: 20,
            scriptText:
              "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 현장 중심 실무 교육으로 취업과 공직 진출까지 한 번에. 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 당신의 빛나는 내일을 시작하세요.",
          }),
          note: "3번 자막 날짜 오타 수정 (9월 9일 → 9월 8일)",
        },
      ],
      reviews: [
        {
          id: "rev-1",
          version: 1,
          reviewerName: "이민호",
          decision: "REJECTED",
          reasonCode: "SUBTITLE_SYNC",
          comment: "[00:10] 3번 자막 날짜 오타(9월 9일 → 9월 8일) 수정 부탁드립니다.",
          createdAt: "2026-12-02 15:10",
        },
      ],
    },
    {
      id: 123,
      title: "자치행정학과 공직진출 합격 수기",
      dept: "자치행정학과",
      requesterName: "정다은",
      requesterId: 4,
      purpose: "공무원·공기업 진로 희망 수험생 대상 공립대 공직 지원 프로그램 홍보",
      durationSec: 20,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "acoustic_calm",
      scriptMode: "AI",
      scriptText:
        "충청남도가 설립한 공립대학의 힘! 자치행정학과는 체계적인 공무원 시험 지원과 장학 혜택을 제공합니다. 선배들의 생생한 공직 합격 로드맵을 확인하세요. 자치행정학과에서 공직의 꿈을 이루세요.",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-12",
      status: "GENERATING",
      currentVersion: 1,
      totalCostUsd: +(calcVideoClipsCostUsd(20, "720p") + 0.02).toFixed(2),
      thumbColor: "#1E4337",
      thumbImageUrl: "/samples/campus/lecture-hall.jpg",
      createdAt: "2026-12-02 22:10",
      updatedAt: "2026-12-03 00:05",
      documents: [],
      photos: [
        {
          id: "p-3",
          name: "자치행정_세미나강의실.jpg",
          color: "#1E4337",
          imageUrl: "/samples/campus/lecture-hall.jpg",
          role: "I2V_REF",
        },
      ],
      proposals: buildSmartProposals({
        title: "자치행정학과 공직진출 합격 수기",
        dept: "자치행정학과",
        purpose: "공직 진출 프로그램",
      }),
      selectedProposalId: "prop-b",
      steps: makeSteps(2, 20),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-03 00:05",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "자치행정학과 공직진출 합격 수기",
            dept: "자치행정학과",
            purpose: "공무원·공기업 진로 희망 수험생 대상 공립대 공직 지원 프로그램 홍보",
            durationSec: 20,
            scriptText:
              "충청남도가 설립한 공립대학의 힘! 자치행정학과는 체계적인 공무원 시험 지원과 장학 혜택을 제공합니다. 선배들의 생생한 공직 합격 로드맵을 확인하세요. 자치행정학과에서 공직의 꿈을 이루세요.",
          }),
        },
      ],
      reviews: [],
    },
    {
      id: 122,
      title: "컴퓨터공학과 AI 실습실 투어",
      dept: "컴퓨터공학과",
      requesterName: "박서윤",
      requesterId: 2,
      purpose: "학생부 60% + 면접 40% 전형 및 실무 프로젝트 홍보",
      durationSec: 15,
      resolution: "720p",
      aspectRatio: "9:16",
      bgmPreset: "trendy_beat",
      scriptMode: "MANUAL",
      scriptText:
        "실무 중심 코딩과 AI 프로젝트! 최신 GPU 실습실에서 현장형 개발자로 성장합니다. 충남도립대학교 컴퓨터공학과에서 지금 도전하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "highlight_yellow",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-11",
      status: "REJECTED",
      currentVersion: 1,
      totalCostUsd: +(calcVideoClipsCostUsd(15, "720p") + 0.02).toFixed(2),
      thumbColor: "#3A2D42",
      thumbImageUrl: "/samples/campus/ai-lab.jpg",
      createdAt: "2026-12-01 15:00",
      updatedAt: "2026-12-02 10:30",
      documents: [],
      photos: [
        {
          id: "p-4",
          name: "AI_소프트웨어_실습실.jpg",
          color: "#3A2D42",
          imageUrl: "/samples/campus/ai-lab.jpg",
          role: "I2V_REF",
        },
      ],
      proposals: buildSmartProposals({
        title: "컴퓨터공학과 AI 실습실 투어",
        dept: "컴퓨터공학과",
        purpose: "실습실과 면접 40% 전형",
        durationSec: 15,
        scriptMode: "MANUAL",
        scriptText:
          "실무 중심 코딩과 AI 프로젝트! 최신 GPU 실습실에서 현장형 개발자로 성장합니다. 충남도립대학교 컴퓨터공학과에서 지금 도전하세요.",
      }),
      selectedProposalId: "prop-a",
      steps: makeSteps(5, 15),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-01 15:12",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "컴퓨터공학과 AI 실습실 투어",
            dept: "컴퓨터공학과",
            purpose: "학생부 60% + 면접 40% 전형 및 실무 프로젝트 홍보",
            durationSec: 15,
            scriptText:
              "실무 중심 코딩과 AI 프로젝트! 최신 GPU 실습실에서 현장형 개발자로 성장합니다. 충남도립대학교 컴퓨터공학과에서 지금 도전하세요.",
          }),
        },
      ],
      reviews: [
        {
          id: "rev-2",
          version: 1,
          reviewerName: "이민호",
          decision: "REJECTED",
          reasonCode: "SCRIPT_ERROR",
          comment: "면접 비율(40%) 문구를 대본에 명시해 주세요.",
          createdAt: "2026-12-02 10:30",
        },
      ],
    },
    {
      id: 121,
      title: "호텔조리제빵학과 면접 80% 안내",
      dept: "호텔조리제빵학과",
      requesterName: "박서윤",
      requesterId: 2,
      purpose: "실습 환경과 면접 80% 전형 안내",
      durationSec: 30,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "campus_bright",
      scriptMode: "AI",
      scriptText:
        "내신보다 열정과 가능성으로 평가받는 기회! 충남도립대학교 호텔조리제빵학과는 면접 80%로 여러분의 잠재력을 봅니다. 최신 베이커리·조리 실습실에서 매일 실전 감각을 키웁니다. 전액장학금과 신축 기숙사까지 든든하게 지원합니다. 칠갑산 캠퍼스에서 셰프의 꿈을 시작하세요.",
      ttsVoice: "ko_female_anchor",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-14",
      status: "FAILED",
      currentVersion: 1,
      totalCostUsd: +(calcVideoClipsCostUsd(30, "720p") + 0.02).toFixed(2),
      thumbColor: "#4A3F35",
      thumbImageUrl: "/samples/campus/culinary-lab.jpg",
      createdAt: "2026-12-02 09:00",
      updatedAt: "2026-12-02 09:45",
      documents: [],
      photos: [
        {
          id: "p-6",
          name: "호텔조리_베이커리실습실.jpg",
          color: "#4A3F35",
          imageUrl: "/samples/campus/culinary-lab.jpg",
          role: "I2V_REF",
        },
      ],
      proposals: buildSmartProposals({
        title: "호텔조리제빵학과 면접 80% 안내",
        dept: "호텔조리제빵학과",
        purpose: "면접 80% 전형",
        durationSec: 30,
      }),
      selectedProposalId: "prop-c",
      steps: makeSteps(2, 30, 2),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-02 09:45",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "호텔조리제빵학과 면접 80% 안내",
            dept: "호텔조리제빵학과",
            purpose: "실습 환경과 면접 80% 전형 안내",
            durationSec: 30,
            scriptText:
              "내신보다 열정과 가능성으로 평가받는 기회! 충남도립대학교 호텔조리제빵학과는 면접 80%로 여러분의 잠재력을 봅니다. 최신 베이커리·조리 실습실에서 매일 실전 감각을 키웁니다. 전액장학금과 신축 기숙사까지 든든하게 지원합니다. 칠갑산 캠퍼스에서 셰프의 꿈을 시작하세요.",
          }),
        },
      ],
      reviews: [],
    },
    {
      id: 120,
      title: "경찰행정학과 합격 로드맵",
      dept: "경찰행정학과",
      requesterName: "김진욱",
      requesterId: 1,
      purpose: "경찰·공직 특화 교육과정 홍보",
      durationSec: 20,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "acoustic_calm",
      scriptMode: "AI",
      scriptText:
        "경찰의 꿈을 현실로, 충남도립대학교 경찰행정학과! 실무 중심 형사법·체력 특강으로 합격을 앞당깁니다. 공립대 전액장학금 혜택과 함께 준비하세요. 2027 신입생 모집, 지금 확인하세요.",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-13",
      status: "PROPOSAL_READY",
      currentVersion: 1,
      totalCostUsd: 0.01,
      thumbColor: "#1E3A5F",
      thumbImageUrl: "/samples/campus/library.jpg",
      createdAt: "2026-12-02 20:00",
      updatedAt: "2026-12-02 20:02",
      documents: [],
      photos: [
        {
          id: "p-5",
          name: "중앙도서관_열람실.jpg",
          color: "#1E3A5F",
          imageUrl: "/samples/campus/library.jpg",
          role: "I2V_REF",
        },
      ],
      proposals: buildSmartProposals({
        title: "경찰행정학과 합격 로드맵",
        dept: "경찰행정학과",
        purpose: "경찰 공직 특화",
      }),
      selectedProposalId: null,
      steps: makeSteps(0, 20),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-02 20:02",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "경찰행정학과 합격 로드맵",
            dept: "경찰행정학과",
            purpose: "경찰·공직 특화 교육과정 홍보",
            durationSec: 20,
          }),
        },
      ],
      reviews: [],
    },
    {
      id: 119,
      title: "칠갑산 캠퍼스·신축 기숙사 소개",
      dept: "입학홍보처",
      requesterName: "김진욱",
      requesterId: 1,
      purpose: "타지역 수험생 대상 신축 기숙사 및 통학 지원 안내",
      durationSec: 20,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "campus_bright",
      scriptMode: "AI",
      scriptText:
        "쾌적한 신축 기숙사와 장학 혜택이 함께하는 충남도립대학교! 타지역 학생도 걱정 없는 최신 생활관과 통학버스를 지원합니다. 공부와 휴식이 조화로운 칠갑산 캠퍼스. 지금 입학처에서 자세히 확인하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-09",
      status: "PUBLISH_PENDING",
      currentVersion: 1,
      totalCostUsd: +(calcVideoClipsCostUsd(20, "720p") + 0.02).toFixed(2),
      thumbColor: "#2B3A4A",
      thumbImageUrl: "/samples/campus/dormitory.jpg",
      createdAt: "2026-12-01 11:00",
      updatedAt: "2026-12-02 13:15",
      documents: [],
      photos: [],
      proposals: buildSmartProposals({
        title: "칠갑산 캠퍼스·신축 기숙사 소개",
        dept: "입학홍보처",
        purpose: "기숙사 안내",
      }),
      selectedProposalId: "prop-c",
      steps: makeSteps(5, 20),
      versions: [
        {
          version: 1,
          createdAt: "2026-12-02 13:15",
          videoUrl: null,
          cues: buildCuesForRequest({
            title: "칠갑산 캠퍼스·신축 기숙사 소개",
            dept: "입학홍보처",
            purpose: "타지역 수험생 대상 신축 기숙사 및 통학 지원 안내",
            durationSec: 20,
            scriptText:
              "쾌적한 신축 기숙사와 장학 혜택이 함께하는 충남도립대학교! 타지역 학생도 걱정 없는 최신 생활관과 통학버스를 지원합니다. 공부와 휴식이 조화로운 칠갑산 캠퍼스. 지금 입학처에서 자세히 확인하세요.",
          }),
        },
      ],
      reviews: [
        {
          id: "rev-3",
          version: 1,
          reviewerName: "이민호",
          decision: "APPROVED",
          comment: "화면 전환과 자막 모두 깔끔합니다.",
          createdAt: "2026-12-02 13:15",
        },
      ],
    },
  ];

  // 상태 분포: PUBLISHED(6), PUBLISH_SCHEDULED(2), PUBLISH_PENDING(2), REVIEW_PENDING(4), DRAFT(2), QUEUED(1), CANCELED(1)
  const statuses: RequestStatus[] = [
    "PUBLISHED",
    "REVIEW_PENDING",
    "PUBLISH_PENDING",
    "DRAFT",
    "QUEUED",
    "PUBLISHED",
    "PUBLISH_SCHEDULED",
    "PUBLISHED",
    "REVIEW_PENDING",
    "PUBLISHED",
    "REVIEW_PENDING",
    "PUBLISH_PENDING",
    "DRAFT",
    "PUBLISH_SCHEDULED",
    "PUBLISHED",
    "CANCELED",
    "PUBLISHED",
    "REVIEW_PENDING",
  ];
  const topics = ["수시 1차 안내", "실습 환경 소개", "취업·장학 혜택", "면접 가이드", "캠퍼스 라이프"];
  const extras: ContentRequestItem[] = Array.from({ length: 18 }, (_, i) => {
    const id = 118 - i;
    const dept = CNSU_DEPARTMENTS[(i + 2) % CNSU_DEPARTMENTS.length];
    const status = statuses[i % statuses.length];
    const durationSec: VideoDurationSec = ([15, 20, 30] as const)[i % 3];
    const topic = topics[i % topics.length];
    const title = `2027 ${dept} ${topic}`;
    const purpose = `${dept} 수험생 대상 ${topic} 및 진로·장학 혜택 홍보`;
    const doneSteps = status === "QUEUED" || status === "DRAFT" || status === "CANCELED" ? 0 : 5;
    const scriptText =
      durationSec === 15
        ? `충남도립대학교 ${dept} ${topic}! 현장 중심 실무 교육과 전액장학금 혜택을 만나보세요. 2027 신입생 모집, 지금 입학처에서 확인하세요.`
        : durationSec === 20
          ? `충남도립대학교 ${dept}에서 미래를 준비하세요! ${purpose}. 선배들과 함께하는 실무 프로젝트와 취업 지원까지. 2027학년도 신입생 모집에 지금 도전하세요.`
          : `충청남도가 설립한 공립대학, 충남도립대학교 ${dept}! ${purpose}. 최신 전공 실습실과 현장 연계 교육으로 실력을 키웁니다. 전액장학금과 신축 기숙사로 학업에만 집중할 수 있습니다. 2027 신입생 모집, 입학처 홈페이지에서 확인하세요.`;

    return {
      id,
      title,
      dept,
      requesterName: i % 2 === 0 ? "박서윤" : "김진욱",
      requesterId: i % 2 === 0 ? 2 : 1,
      purpose,
      durationSec,
      resolution: "720p",
      aspectRatio: "16:9",
      bgmPreset: "campus_bright",
      scriptMode: "AI",
      scriptText,
      ttsVoice: i % 2 === 0 ? "ko_female_bright" : "ko_male_trust",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: `2026-12-${String(10 + (i % 15)).padStart(2, "0")}`,
      status,
      currentVersion: 1,
      totalCostUsd:
        status === "DRAFT" || status === "CANCELED" || status === "QUEUED"
          ? 0
          : +(calcVideoClipsCostUsd(durationSec, "720p") + 0.02).toFixed(2),
      thumbColor: THUMB_COLORS[i % THUMB_COLORS.length],
      thumbImageUrl: CAMPUS_IMAGES[i % CAMPUS_IMAGES.length],
      createdAt: `2026-11-${String(28 - (i % 12)).padStart(2, "0")} 14:00`,
      updatedAt: `2026-12-01 10:${String(10 + i).padStart(2, "0")}`,
      documents: [],
      photos: [],
      proposals: buildSmartProposals({ title, dept, purpose, durationSec }),
      selectedProposalId: status === "DRAFT" ? null : "prop-a",
      steps: makeSteps(doneSteps, durationSec),
      versions: [
        {
          version: 1,
          createdAt: `2026-12-01 10:${String(10 + i).padStart(2, "0")}`,
          videoUrl: null,
          cues: buildCuesForRequest({ title, dept, purpose, durationSec, scriptText }),
        },
      ],
      reviews: [],
    };
  });

  return [...featured, ...extras];
}

/**
 * 교차 페이지 데이터 정합성 보장:
 * INITIAL_PUBLICATIONS를 실제 requests의 PUBLISH_SCHEDULED / PUBLISHED 항목에서 직접 파생 생성
 */
function createInitialPublications(requests: ContentRequestItem[]): PublicationRecord[] {
  const scheduled = requests.filter((r) => r.status === "PUBLISH_SCHEDULED");
  const published = requests.filter((r) => r.status === "PUBLISHED");

  const records: PublicationRecord[] = [];
  let pubId = 310;

  scheduled.forEach((r, idx) => {
    const id = pubId--;
    records.push({
      id,
      requestId: r.id,
      requestTitle: r.title,
      dept: r.dept,
      channel: "HOMEPAGE",
      mode: "SCHEDULED",
      scheduledAt: `2026-12-${String(12 + idx).padStart(2, "0")} 09:00`,
      publishedAt: null,
      status: "SCHEDULED",
      externalUrl: buildPublicShareUrl(r.id),
    });
  });

  published.forEach((r, idx) => {
    const id = pubId--;
    records.push({
      id,
      requestId: r.id,
      requestTitle: r.title,
      dept: r.dept,
      channel: "HOMEPAGE",
      mode: "IMMEDIATE",
      scheduledAt: null,
      publishedAt: `2026-12-0${Math.max(1, 3 - (idx % 3))} 15:${String(10 + idx * 5).padStart(2, "0")}`,
      status: "PUBLISHED",
      externalUrl: buildPublicShareUrl(r.id),
    });
  });

  return records;
}

/** 단독 시연용 역할별 초기 알림 시드 (검수 대기 · 실패 장애 · 반려 수정 알림) */
const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 1,
    message: "‘2027 수시 1차 전액장학금 안내’ 검수가 대기 중이에요.",
    targetUrl: "/requests/124/review",
    createdAt: "2026-12-02 16:05",
    read: false,
    audienceRoles: ["REVIEWER", "ADMIN"],
  },
  {
    id: 2,
    message: "‘호텔조리제빵학과 면접 80% 안내’ 영상 클립 단계에서 실패했어요.",
    targetUrl: "/requests/121/progress",
    createdAt: "2026-12-02 09:45",
    read: false,
    audienceRoles: ["ADMIN"],
  },
  {
    id: 3,
    message: "‘컴퓨터공학과 AI 실습실 투어’ 수정 요청이 도착했어요.",
    targetUrl: "/requests/122/edit",
    createdAt: "2026-12-02 10:30",
    read: false,
    audienceRoles: ["REQUESTER", "ADMIN"],
    targetUserId: 2,
  },
];

/** 기본 시스템 운영 정책 (실서버 응답 수신 전 초기 폴백값이자 Mock 시드값) */
const INITIAL_POLICY: SystemPolicy = {
  costLimitUsd: 10,
  monthlyBudgetUsd: 150,
  aiWatermarkEnabled: true,
  enforceAiWatermark: true,
  aiWatermarkText: "본 영상은 AI 기술을 활용하여 제작되었습니다",
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
};

/** 단독 시연용 관리자 감사 로그 시드 */
const INITIAL_AUDITS: AuditLogItem[] = [
  {
    id: 1,
    actor: "김진욱",
    action: "요청당 비용 상한 변경 ($10.00)",
    target: "운영 정책",
    createdAt: "2026-12-02 18:00",
  },
  {
    id: 2,
    actor: "김진욱",
    action: "자동 생성 규칙 활성화",
    target: "수시 1차 D-7 전액장학금 안내",
    createdAt: "2026-12-02 16:30",
  },
  {
    id: 3,
    actor: "김진욱",
    action: "입시 일정 등록",
    target: "2027 수시 1차 원서접수",
    createdAt: "2026-12-01 11:20",
  },
  {
    id: 4,
    actor: "이민호",
    action: "영상 검수 승인",
    target: "칠갑산 캠퍼스·신축 기숙사 소개",
    createdAt: "2026-12-02 13:15",
  },
  {
    id: 5,
    actor: "김진욱",
    action: "AI 기본법 표기 필수 정책 적용",
    target: "운영 정책",
    createdAt: "2026-12-01 09:40",
  },
  {
    id: 6,
    actor: "박서윤",
    action: "신규 영상 제작 요청",
    target: "2027 수시 1차 전액장학금 안내",
    createdAt: "2026-12-02 14:20",
  },
  {
    id: 7,
    actor: "김진욱",
    action: "사용자 계정 등록",
    target: "정다은 (자치행정학과)",
    createdAt: "2026-11-29 15:10",
  },
];

// ============================================================================
// 4. 역할 기반 접근 제어(RBAC) 권한 헬퍼
// ============================================================================
// 주의: 아래 3개 헬퍼는 프론트엔드 UI 버튼 노출·사전 가드용이며,
// 실서버 연동 모드에서는 백엔드 API가 최종 권한 및 소유권을 독립적으로 재검증합니다.

/**
 * 요청 열람 가능 여부를 판정합니다.
 * - `ADMIN`: 모든 부서 요청 열람 가능
 * - `REVIEWER`: 운영 정책에서 `reviewVideo` 권한이 켜져 있을 때만 전체 요청 열람 가능
 * - 그 외(`REQUESTER` 등): 본인이 등록한 요청(`requesterId === user.id`)만 열람 가능
 */
export function canViewRequest(
  req: ContentRequestItem,
  user: UserSummary | null,
  policy?: SystemPolicy | null,
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role === "REVIEWER" && hasRolePermission("REVIEWER", "reviewVideo", policy)) {
    return true;
  }
  return req.requesterId === user.id;
}

/**
 * 요청 삭제 가능 여부를 판정합니다.
 * - 진행 중(`QUEUED`, `GENERATING`) 또는 배포 완료·예약(`PUBLISHED`, `PUBLISH_SCHEDULED`) 상태는 관리자도 삭제 불가
 * - `ADMIN`: 위 불가 상태만 아니면 삭제 허용
 * - 일반 사용자: 영상 생성 버전·검수 이력·발생 비용이 전혀 없는 본인 초안(`DRAFT`, `PROPOSAL_READY`, `CANCELED`)만 삭제 허용
 */
export function canDeleteRequest(
  req: ContentRequestItem,
  user: UserSummary | null,
  policy?: SystemPolicy | null,
): boolean {
  if (!user) return false;
  if (!hasRolePermission(user.role, "createRequest", policy)) return false;
  if (
    req.status === "QUEUED" ||
    req.status === "GENERATING" ||
    req.status === "PUBLISHED" ||
    req.status === "PUBLISH_SCHEDULED"
  ) {
    return false;
  }
  if (user.role === "ADMIN") return true;
  if (
    (req.versions?.length ?? 0) > 0 ||
    (req.reviews?.length ?? 0) > 0 ||
    (req.totalCostUsd ?? 0) > 0
  ) {
    return false;
  }
  return (
    req.requesterId === user.id &&
    (req.status === "DRAFT" || req.status === "PROPOSAL_READY" || req.status === "CANCELED")
  );
}

/**
 * 요청 내용 편집 가능 여부를 판정합니다.
 * - `createRequest` 정책 권한이 있어야 하며, 상태가 `DRAFT` · `PROPOSAL_READY` · `REJECTED` 중 하나여야 합니다.
 * - 관리자는 타 부서 요청도 편집 가능하며, 일반 사용자는 본인 요청만 편집할 수 있습니다.
 */
export function canEditRequest(
  req: ContentRequestItem,
  user: UserSummary | null,
  policy?: SystemPolicy | null,
): boolean {
  if (!user) return false;
  if (!hasRolePermission(user.role, "createRequest", policy)) return false;
  const editableStatus: RequestStatus[] = ["DRAFT", "PROPOSAL_READY", "REJECTED"];
  if (!editableStatus.includes(req.status)) return false;
  if (user.role === "ADMIN") return true;
  return req.requesterId === user.id;
}

// ============================================================================
// 5. Mock 로컬 영속 저장소(localStorage) 정제 및 레거시 마이그레이션
// ============================================================================

/** 단독 시연(Mock) 모드에서 `STORAGE_STATE_KEY`에 직렬화해 저장하는 전체 포털 스냅샷 구조 */
interface PersistedState {
  users: UserSummary[];
  passwordHashes: Record<string, string>;
  requests: ContentRequestItem[];
  schedules: AdmissionSchedule[];
  scenarioPresets: ScenarioPreset[];
  triggers: AutoTrigger[];
  publications: PublicationRecord[];
  notifications: NotificationItem[];
  policy: SystemPolicy;
  audits: AuditLogItem[];
}

/** `localStorage` 저장 직전 요청 목록에서 대용량 임시 미리보기 URL(`blob:` / 4KB 초과 Data URL)을 제거 */
function sanitizeRequestsForStorage(requests: ContentRequestItem[]): ContentRequestItem[] {
  return requests.map((r) => ({
    ...r,
    photos: (Array.isArray(r.photos) ? r.photos : []).map((p) => {
      // Base64/blob: 대용량 로컬 미리보기 URL은 localStorage 5MB 초과 방지를 위해 제외
      if (p.dataUrl && (p.dataUrl.startsWith("blob:") || p.dataUrl.length > 4096)) {
        const rest = { ...p };
        delete rest.dataUrl;
        return rest;
      }
      return p;
    }),
  }));
}

/**
 * 단독 시연(Mock) 모드에서 `localStorage`에 저장된 상태를 읽어 안전하게 복원·마이그레이션합니다.
 * - 구버전 스키마의 누락 배열 보정, 자막 인덱스 재정렬, 레거시 AI 모델명 문구 치환을 수행합니다.
 * - 관리자 계정이 모두 삭제된 비정상 스냅샷이면 기본 관리자(id=1)를 복구합니다.
 * - JSON 파싱 실패나 SSR 환경에서는 `null`을 반환해 시드 데이터로 폴백합니다.
 */
function loadPersistedState(): PersistedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!Array.isArray(parsed.users) || !Array.isArray(parsed.requests)) return null;

    // 단독 시연 모드 영속 상태에 관리자 계정이 아예 사라진 경우에만 기본 관리자(id=1)를 복구 (잠금된 관리자는 자동 해제하지 않음)
    let restoredUsers = parsed.users;
    const hasAnyAdmin = restoredUsers.some((u) => u.role === "ADMIN");
    if (!hasAnyAdmin) {
      restoredUsers = [INITIAL_USERS[0], ...restoredUsers];
    }

    const migrateLegacyCopy = (text?: string): string | undefined => {
      if (!text) return text;
      return text
        .replace(/Gemini 3\.5 Flash-Lite/g, "AI 기획")
        .replace(/기획 LLM\(Claude\/GPT\)/g, "AI 기획")
        .replace(/Gemini Omni 1\.2 Flash/g, "AI 영상 엔진")
        .replace(/Kling\(울트라\+\)/g, "AI 영상 엔진")
        .replace(/Gemini Omni Interactions API/g, "영상 제작 서버")
        .replace(/Kling 비동기 생성 API/g, "영상 제작 서버")
        .replace(/Omni 5초 컷 병렬 생성/g, "AI 장면 영상 만들기")
        .replace(/Kling 영상 · 립싱크 생성/g, "AI 장면 영상 만들기")
        .replace(/FFmpeg 0\.3초 디졸브\(xfade\)/g, "장면 전환 효과");
    };
    const migratedRequests = parsed.requests.map((r) => ({
      ...r,
      documents: Array.isArray(r.documents) ? r.documents : [],
      photos: Array.isArray(r.photos) ? r.photos : [],
      proposals: Array.isArray(r.proposals) ? r.proposals : [],
      reviews: Array.isArray(r.reviews) ? r.reviews : [],
      steps: Array.isArray(r.steps)
        ? r.steps.map((st) => ({
            ...st,
            log: migrateLegacyCopy(st.log) ?? st.log,
            previewText: migrateLegacyCopy(st.previewText),
            error: migrateLegacyCopy(st.error),
          }))
        : [],
      versions: Array.isArray(r.versions)
        ? r.versions.map((v) => ({
            ...v,
            cues: Array.isArray(v.cues)
              ? v.cues.map((c, idx) => ({ ...c, index: idx + 1 }))
              : [],
          }))
        : [],
    }));

    const mergedPolicy: SystemPolicy = {
      ...INITIAL_POLICY,
      ...(parsed.policy && typeof parsed.policy === "object" ? parsed.policy : {}),
    };
    mergedPolicy.rolePermissions = sanitizeRolePermissions(mergedPolicy.rolePermissions);

    return {
      users: restoredUsers,
      passwordHashes:
        parsed.passwordHashes && typeof parsed.passwordHashes === "object"
          ? parsed.passwordHashes
          : INITIAL_PASSWORD_HASHES,
      requests: migratedRequests,
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : INITIAL_SCHEDULES,
      scenarioPresets:
        Array.isArray(parsed.scenarioPresets) && parsed.scenarioPresets.length > 0
          ? parsed.scenarioPresets
          : DEFAULT_SCENARIO_PRESETS,
      triggers: Array.isArray(parsed.triggers) ? parsed.triggers : INITIAL_TRIGGERS,
      publications: Array.isArray(parsed.publications)
        ? parsed.publications
        : createInitialPublications(migratedRequests),
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : INITIAL_NOTIFICATIONS,
      policy: mergedPolicy,
      audits: Array.isArray(parsed.audits) ? parsed.audits : INITIAL_AUDITS,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// 6. Store 공개 인터페이스 및 React Context 정의
// ============================================================================

/**
 * 3단계 스마트 스튜디오에서 신규 영상 제작 요청을 생성하거나 기존 요청을 수정할 때
 * `createOrUpdateRequest`로 전달하는 통합 입력 페이로드.
 */
export interface RequestUpsertInput {
  /** 기존 요청 수정 시 대상 ID (미지정 시 신규 생성) */
  id?: number;
  title: string;
  dept: string;
  purpose: string;
  durationSec: VideoDurationSec;
  resolution?: VideoResolution;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
  scriptMode: ScriptMode;
  scriptText: string;
  ttsVoice: string;
  subtitleStyle: SubtitleStyleCode;
  showAiWatermark: boolean;
  includeEndingCard?: boolean;
  desiredPublishDate: string;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
  selectedProposalId: string | null;
  clarifyAnswers?: Record<string, string[]>;
  selectedFacts?: string[];
  /** 목표 저장 상태 (`DRAFT` / `PROPOSAL_READY` / `GENERATING` 등) */
  status: RequestStatus;
}

/**
 * `useAppStore()`를 통해 포털 전역 컴포넌트에 제공되는 상태 및 액션 계약(Contract).
 */
interface AppStoreValue {
  /** 클라이언트 초기 세션 확인 및 복원 완료 여부 (`false`일 때는 로딩 가드 표시) */
  hydrated: boolean;
  /** 단독 시연(Mock) 모드 여부 (`USE_MOCK_API` 미러) */
  isMockMode: boolean;
  /** 현재 로그인한 사용자 정보 (비로그인 시 `null`) */
  currentUser: UserSummary | null;
  /** 실서버 401 만료 또는 타 탭 토큰 만료 감지 여부 (편집 내용 보호용 재로그인 모달 트리거) */
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  users: UserSummary[];
  requests: ContentRequestItem[];
  schedules: AdmissionSchedule[];
  scenarioPresets: ScenarioPreset[];
  triggers: AutoTrigger[];
  publications: PublicationRecord[];
  notifications: NotificationItem[];
  policy: SystemPolicy;
  audits: AuditLogItem[];
  /** 서버 집계 대시보드 요약 KPI (실서버 모드 전용) */
  dashboardSummary: DashboardSummaryResponse | null;
  /** 실서버 도메인 데이터 최초/강제 하이드레이션 진행 중 여부 */
  domainHydrating: boolean;
  /** 요청 목록 또는 대시보드 핵심 조회 실패 시의 동기화 오류 플래그 */
  domainSyncError: boolean;
  /** 시스템 정책(`getPolicyApi`) 서버 로드 성공 여부 (실패 시 기본값 덮어쓰기 방지 가드) */
  policyLoaded: boolean;
  /** 도메인 슬라이스별 개별 로드 실패 여부 (관리자 설정/배포 관리 등에서 오류 재시도 배너 표출) */
  domainErrors: Partial<
    Record<
      | "requests"
      | "dashboard"
      | "policy"
      | "publications"
      | "users"
      | "schedules"
      | "triggers"
      | "audits"
      | "presets",
      boolean
    >
  >;
  dismissToast: () => void;
  showToast: (
    message: string,
    opts?: ShowToastOptions | { label: string; onUndo: () => void },
  ) => void;

  // 인증 및 계정 관리 (Auth & Account)
  login: (
    email: string,
    password: string,
    remember?: boolean,
  ) => Promise<{ ok: boolean; error?: string; locked?: boolean }>;
  quickLoginAsRole: (role: UserRole) => void;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;

  // 영상 제작 요청 · 3단계 스마트 스튜디오 · 진행/검수/자막/부분 재생성
  refreshServerData: (force?: boolean) => Promise<void>;
  refreshRequest: (
    id: number,
    signal?: AbortSignal,
    options?: { throwOnError?: boolean },
  ) => Promise<ContentRequestItem | null>;
  createOrUpdateRequest: (
    input: RequestUpsertInput,
  ) => Promise<
    | { ok: true; item: ContentRequestItem }
    | { ok: false; error: string; item?: ContentRequestItem }
  >;
  uploadDocument: (
    requestId: number,
    file: File,
  ) => Promise<{ ok: true; doc: RequestDocument } | { ok: false; error: string }>;
  deleteDocument: (requestId: number, docId: string) => Promise<boolean>;
  uploadPhoto: (
    file: File,
    portraitConsentConfirmed?: boolean,
  ) => Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }>;
  fetchClarifyQuestions: (
    requestId: number,
    payload: ClarifyRequestPayload,
    signal?: AbortSignal,
  ) => Promise<{ ok: true; data: ClarifyResponse } | { ok: false; error: string; aborted?: boolean }>;
  generateProposalsForRequest: (
    requestId: number,
    payload: GenerateProposalsPayload,
    signal?: AbortSignal,
  ) => Promise<
    | { ok: true; proposals: ProposalVariant[]; generationCostUsd?: number }
    | { ok: false; error: string; aborted?: boolean }
  >;
  saveProposalEdits: (
    requestId: number,
    proposalId: string,
    scenes: Pick<ProposalScene, "sceneNo" | "narrationKo" | "visualPromptEn" | "photoId">[],
  ) => Promise<boolean>;
  duplicateRequest: (id: number) => Promise<ContentRequestItem | null>;
  deleteRequestsBulk: (ids: number[]) => Promise<boolean>;
  cancelRequest: (id: number) => Promise<void>;
  advanceRequestStep: (
    id: number,
    signal?: AbortSignal,
  ) => Promise<{ stopPolling?: boolean; status?: number; error?: boolean }>;
  retryFailedJob: (id: number) => Promise<void>;
  updateSubtitlesLightweight: (
    id: number,
    version: number,
    cues: SubtitleCue[],
    options?: {
      subtitleStyle?: SubtitleStyleCode;
      autoAlignTiming?: boolean;
      includeEndingCard?: boolean;
    },
  ) => Promise<boolean>;
  submitReview: (
    id: number,
    decision: "APPROVED" | "REJECTED",
    reasonCode?: RejectReasonCode,
    comment?: string,
  ) => Promise<boolean>;
  requestPartialRegen: (
    id: number,
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE",
    comment: string,
    sceneNos?: number[],
    cutPrompts?: Record<number, string>,
    revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean },
  ) => Promise<{ ok: boolean; error?: string }>;
  resolveVideoDownloadUrl: (
    id: number,
    version: number,
  ) => Promise<{ ok: true; downloadUrl: string | null; filename?: string } | { ok: false; error: string }>;

  // 자동 생성 트리거 관리 (관리자 전용)
  toggleTrigger: (id: number) => Promise<void>;
  addTrigger: (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => Promise<boolean>;
  updateTrigger: (id: number, patch: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => Promise<boolean>;
  deleteTrigger: (id: number) => Promise<void>;

  // 홈페이지 배포 관리 (즉시/예약/취소/게시 내리기)
  publishRequest: (
    requestId: number,
    mode: "IMMEDIATE" | "SCHEDULED",
    scheduledAt: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  cancelPublication: (pubId: number) => Promise<void>;
  unpublishPublication: (pubId: number) => Promise<void>;

  // 알림 관리 (조회 · 단건/일괄 읽음)
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  // 관리자 운영 기능 (사용자 · 입시 일정 · 시나리오 프리셋 · 운영 정책)
  addUser: (u: { name: string; dept: string; email: string; role: UserRole }) => Promise<{
    ok: boolean;
    error?: string;
    /** 새 계정의 1회용 임시 비밀번호 (화면에 한 번만 보여 줌) */
    tempPassword?: string;
  }>;
  updateUser: (id: number, patch: { name: string; dept: string; role: UserRole }) => Promise<boolean>;
  unlockUser: (id: number) => Promise<void>;
  resetUserPassword: (
    id: number,
  ) => Promise<{ tempPassword: string; name: string; email: string } | null>;
  toggleUserActive: (id: number) => Promise<void>;
  addSchedule: (name: string, baseDate: string) => Promise<boolean>;
  updateSchedule: (id: number, name: string, baseDate: string) => Promise<boolean>;
  deleteSchedule: (id: number) => Promise<{ ok: boolean; error?: string }>;
  addScenarioPreset: (payload: ScenarioPresetPayload) => Promise<boolean>;
  updateScenarioPreset: (id: number, payload: ScenarioPresetPayload) => Promise<boolean>;
  deleteScenarioPreset: (id: number) => Promise<boolean>;
  updatePolicy: (next: SystemPolicy) => Promise<boolean>;
}

type ToastContextValue = Pick<AppStoreValue, "showToast" | "dismissToast">;
type AuthPolicyContextValue = Pick<
  AppStoreValue,
  "hydrated" | "isMockMode" | "currentUser" | "sessionExpired" | "policy" | "policyLoaded"
>;
type NotificationsContextValue = Pick<AppStoreValue, "notifications">;
type RequestsContextValue = Pick<
  AppStoreValue,
  "requests" | "dashboardSummary" | "domainHydrating" | "domainSyncError" | "domainErrors"
>;
type AdminDomainContextValue = Pick<
  AppStoreValue,
  "users" | "schedules" | "scenarioPresets" | "triggers" | "publications" | "audits"
>;
type AppActionsContextValue = Omit<
  AppStoreValue,
  | keyof ToastContextValue
  | keyof AuthPolicyContextValue
  | keyof NotificationsContextValue
  | keyof RequestsContextValue
  | keyof AdminDomainContextValue
>;

const ToastContext = createContext<ToastContextValue | null>(null);
const AppActionsContext = createContext<AppActionsContextValue | null>(null);
const AuthPolicyContext = createContext<AuthPolicyContextValue | null>(null);
const NotificationsContext = createContext<NotificationsContextValue | null>(null);
const RequestsContext = createContext<RequestsContextValue | null>(null);
const AdminDomainContext = createContext<AdminDomainContextValue | null>(null);

/** Mock 모드 전용 초기 요청·배포 시드 (요청과 배포 이력 간 1:1 정합성 유지를 위해 모듈 로드 시 1회 생성) */
const INITIAL_REQUESTS_SEED = createInitialRequests();
const INITIAL_PUBLICATIONS_SEED = createInitialPublications(INITIAL_REQUESTS_SEED);

/** 실서버 전송 전 브라우저 임시 객체 URL(`blob:`)을 사진 목록에서 제거 (서버에 유효하지 않은 로컬 주소 유입 방지) */
function stripTransientPhotoUrls(photos: RequestPhoto[]): RequestPhoto[] {
  return photos.map((p) => {
    if (p.dataUrl && p.dataUrl.startsWith("blob:")) {
      const rest = { ...p };
      delete rest.dataUrl;
      return rest;
    }
    return p;
  });
}

// ============================================================================
// 7. AppStoreProvider — 상태 · 경쟁 조건 방어 Ref · 토스트
// ============================================================================

/**
 * 포털 전역 상태를 제공하는 루트 Provider 컴포넌트 (`src/app/layout.tsx` 최상단에 마운트).
 * 실서버 모드에서는 Fail-Closed 원칙에 따라 모든 도메인 상태를 빈 배열로 초기화합니다.
 */
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  // 실서버 모드(USE_MOCK_API=false)에서는 하드코딩 시드를 일절 초기 상태에 넣지 않음
  const [users, setUsers] = useState<UserSummary[]>(USE_MOCK_API ? INITIAL_USERS : []);
  const [passwordHashes, setPasswordHashes] = useState<Record<string, string>>(
    USE_MOCK_API ? INITIAL_PASSWORD_HASHES : {},
  );
  const [currentUser, setCurrentUser] = useState<UserSummary | null>(null);
  const [requests, setRequests] = useState<ContentRequestItem[]>(
    USE_MOCK_API ? INITIAL_REQUESTS_SEED : [],
  );
  const [schedules, setSchedules] = useState<AdmissionSchedule[]>(
    USE_MOCK_API ? INITIAL_SCHEDULES : [],
  );
  const [scenarioPresets, setScenarioPresets] = useState<ScenarioPreset[]>(
    DEFAULT_SCENARIO_PRESETS,
  );
  const [triggers, setTriggers] = useState<AutoTrigger[]>(USE_MOCK_API ? INITIAL_TRIGGERS : []);
  const [publications, setPublications] = useState<PublicationRecord[]>(
    USE_MOCK_API ? INITIAL_PUBLICATIONS_SEED : [],
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    USE_MOCK_API ? INITIAL_NOTIFICATIONS : [],
  );
  const [policy, setPolicy] = useState<SystemPolicy>(INITIAL_POLICY);
  const [audits, setAudits] = useState<AuditLogItem[]>(USE_MOCK_API ? INITIAL_AUDITS : []);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummaryResponse | null>(null);
  const [domainHydrating, setDomainHydrating] = useState(!USE_MOCK_API);
  const [domainSyncError, setDomainSyncError] = useState(false);
  const [policyLoaded, setPolicyLoaded] = useState(USE_MOCK_API);
  const [domainErrors, setDomainErrors] = useState<AppStoreValue["domainErrors"]>({});

  // --- 비동기 콜백의 최신 값 참조 및 동시성·경쟁 조건(Race Condition) 제어용 Ref ---
  /** 비동기 콜백 내부에서 최신 요청 목록을 클로저 지연 없이 참조 */
  const requestsRef = useRef<ContentRequestItem[]>(requests);
  /** storage 이벤트·백그라운드 재조회 시 최신 로그인 사용자 참조 */
  const currentUserRef = useRef<UserSummary | null>(currentUser);
  /** 마지막 서버 전체 하이드레이션 성공 스탬프 (2.5초 쿨다운 및 사용자 전환 감지에 사용) */
  const lastHydratedRef = useRef<{ userId: number; role: UserRole; at: number } | null>(null);
  /** 하이드레이션 세대 카운터 — 연속 재조회 시 이전 세대의 지연 응답 폐기용 */
  const hydrationGenRef = useRef(0);
  /** 세션 세대 카운터 — 로그아웃/계정 전환 시 진행 중이던 모든 API 응답의 상태 오염 차단용 */
  const sessionGenRef = useRef(0);
  /** 동일 사용자/역할로 동시 호출된 `hydrateFromServer`를 단일 Promise로 병합(dedupe)하기 위한 슬롯 */
  const hydratingPromiseRef = useRef<{
    userId: number;
    role: UserRole;
    mustChangePassword: boolean;
    promise: Promise<boolean>;
  } | null>(null);
  /** 알림 낙관적 읽음 처리 세대 — 읽음 처리 중 도착한 백그라운드 목록 조회가 읽음 상태를 덮어쓰지 못하게 차단 */
  const notifMutationGenRef = useRef(0);
  /** 현재 서버로 전송 중인 알림 읽음 API 요청 수 */
  const notifInFlightRef = useRef(0);
  /** Mock 모드 localStorage 5MB 쿼터 초과 경고 토스트 중복 표시 방지 플래그 */
  const quotaWarnedRef = useRef(false);

  // 하위 페이지 마운트 useEffect(refreshServerData 등)가 실행되기 전에 최신 사용자·요청 Ref를 보장
  useIsomorphicLayoutEffect(() => {
    requestsRef.current = requests;
    currentUserRef.current = currentUser;
  }, [requests, currentUser]);

  /** Sonner 토스트 알림 표시 (톤 지정 및 선택적 '되돌리기' Undo 액션 버튼 지원) */
  const showToast: AppStoreValue["showToast"] = useCallback((message, opts) => {
    const undoAction =
      opts && "onUndo" in opts && opts.onUndo
        ? { label: opts.label ?? "되돌리기", onClick: opts.onUndo }
        : undefined;
    const tone: ToastTone = opts && "type" in opts && opts.type ? opts.type : "default";
    const config = undoAction ? { action: undoAction, duration: 5500 } : undefined;

    if (tone === "success") sonnerToast.success(message, config);
    else if (tone === "error") sonnerToast.error(message, config);
    else if (tone === "warning") sonnerToast.warning(message, config);
    else sonnerToast(message, config);
  }, []);

  /** 로그아웃·사용자 전환·비밀번호 강제 변경 격리 시 이전 세션의 사적 도메인 상태를 일괄 비움 */
  const clearDomainState = useCallback(() => {
    setDashboardSummary(null);
    setDomainSyncError(false);
    setPolicyLoaded(USE_MOCK_API);
    setDomainErrors({});
    setRequests([]);
    setUsers([]);
    setSchedules([]);
    setScenarioPresets(DEFAULT_SCENARIO_PRESETS);
    setTriggers([]);
    setPublications([]);
    setNotifications([]);
    setAudits([]);
  }, []);

  // ============================================================================
  // 8. 서버 하이드레이션 · 초기 세션 복원 · 멀티탭 동기화 · 로컬 영속화
  // ============================================================================

  /**
   * 실백엔드 연동 시 로그인 직후/새로고침 시 필요한 도메인 데이터를 역할별로 병렬 조회합니다.
   * - 동일 사용자/역할로 이미 진행 중인 조회가 있으면(`!options?.force`) 기존 Promise를 재사용해 중복 호출을 방지합니다.
   * - 비밀번호 강제 변경 대상(`mustChangePassword`)은 변경 완료 전까지 도메인 데이터를 조회하지 않고 격리합니다.
   * - `hydrationGenRef`와 `sessionGenRef`를 전/후 비교해 로그아웃·계정 전환 뒤 도착한 구 응답의 상태 부활을 원천 차단합니다.
   */
  const hydrateFromServer = useCallback(
    async (user: UserSummary, options?: { force?: boolean }): Promise<boolean> => {
      const mustChange = Boolean(user.mustChangePassword);
      const inflight = hydratingPromiseRef.current;
      if (
        !options?.force &&
        inflight &&
        inflight.userId === user.id &&
        inflight.role === user.role &&
        inflight.mustChangePassword === mustChange
      ) {
        return inflight.promise;
      }

      const task = (async (): Promise<boolean> => {
        const gen = ++hydrationGenRef.current;
        const sessionGen = sessionGenRef.current;
        const notifGenAtStart = notifMutationGenRef.current;
        const switchedUser =
          lastHydratedRef.current !== null && lastHydratedRef.current.userId !== user.id;
        if (mustChange || switchedUser) {
          lastHydratedRef.current = null;
          clearDomainState();
        }
        if (mustChange) {
          setDomainHydrating(false);
          return gen === hydrationGenRef.current && sessionGen === sessionGenRef.current;
        }
        setDomainHydrating(true);
        setDomainSyncError(false);

        const nextErrors: AppStoreValue["domainErrors"] = {};

        // ADMIN은 10개 API를 단일 병렬 웨이브로 즉시 조회해 순차 워터폴(2-wave) 제거
        if (user.role === "ADMIN") {
          const [
            reqRes,
            notifRes,
            schedRes,
            policyRes,
            dashRes,
            presetsRes,
            trigRes,
            pubRes,
            usersRes,
            auditRes,
          ] = await Promise.allSettled([
            listRequestsApi({ size: 200 }),
            listNotificationsApi(),
            listSchedulesApi(),
            getPolicyApi(),
            getDashboardSummaryApi(),
            listScenarioPresetsApi(),
            listTriggersApi(),
            listPublicationsApi(),
            listUsersApi(),
            listAuditLogsApi(),
          ]);
          if (gen !== hydrationGenRef.current || sessionGen !== sessionGenRef.current) return false;

          if (reqRes.status === "fulfilled") setRequests(reqRes.value);
          else nextErrors.requests = true;

          if (
            notifRes.status === "fulfilled" &&
            notifInFlightRef.current === 0 &&
            notifMutationGenRef.current === notifGenAtStart
          ) {
            setNotifications(notifRes.value);
          }

          if (schedRes.status === "fulfilled") setSchedules(schedRes.value);
          else nextErrors.schedules = true;

          if (policyRes.status === "fulfilled") {
            setPolicy(policyRes.value);
            setPolicyLoaded(true);
          } else {
            nextErrors.policy = true;
          }

          if (dashRes.status === "fulfilled") setDashboardSummary(dashRes.value);
          else nextErrors.dashboard = true;

          if (presetsRes.status === "fulfilled") setScenarioPresets(presetsRes.value);
          else nextErrors.presets = true;

          if (trigRes.status === "fulfilled") setTriggers(trigRes.value);
          else nextErrors.triggers = true;

          if (pubRes.status === "fulfilled") setPublications(pubRes.value);
          else nextErrors.publications = true;

          if (usersRes.status === "fulfilled") setUsers(usersRes.value);
          else nextErrors.users = true;

          if (auditRes.status === "fulfilled") setAudits(auditRes.value);
          else nextErrors.audits = true;

          setDomainErrors(nextErrors);
          setDomainSyncError(reqRes.status === "rejected" || dashRes.status === "rejected");
          setDomainHydrating(false);

          if (reqRes.status === "fulfilled" && dashRes.status === "fulfilled") {
            lastHydratedRef.current = { userId: user.id, role: user.role, at: Date.now() };
          }
          return gen === hydrationGenRef.current && sessionGen === sessionGenRef.current;
        }

        const baseTasks = [
          listRequestsApi({ size: 200 }),
          listNotificationsApi(),
          listSchedulesApi(),
          getPolicyApi(),
          getDashboardSummaryApi(),
          listScenarioPresetsApi(),
        ] as const;

        const [reqRes, notifRes, schedRes, policyRes, dashRes, presetsRes] =
          await Promise.allSettled(baseTasks);
        if (gen !== hydrationGenRef.current || sessionGen !== sessionGenRef.current) return false;

        if (reqRes.status === "fulfilled") setRequests(reqRes.value);
        else nextErrors.requests = true;

        if (
          notifRes.status === "fulfilled" &&
          notifInFlightRef.current === 0 &&
          notifMutationGenRef.current === notifGenAtStart
        ) {
          setNotifications(notifRes.value);
        }

        if (schedRes.status === "fulfilled") setSchedules(schedRes.value);
        else nextErrors.schedules = true;

        if (policyRes.status === "fulfilled") {
          setPolicy(policyRes.value);
          setPolicyLoaded(true);
        } else {
          nextErrors.policy = true;
        }

        if (dashRes.status === "fulfilled") setDashboardSummary(dashRes.value);
        else nextErrors.dashboard = true;

        if (presetsRes.status === "fulfilled") setScenarioPresets(presetsRes.value);
        else nextErrors.presets = true;

        // 핵심 목록·대시보드 조회가 모두 성공했을 때만 신선도 스탬프를 기록해 일시 장애 시 재시도가 막히지 않도록 보장
        if (reqRes.status === "fulfilled" && dashRes.status === "fulfilled") {
          lastHydratedRef.current = { userId: user.id, role: user.role, at: Date.now() };
        }

        // REVIEWER(검수권한 활성)는 배포 목록까지 조회 완료한 뒤 domainHydrating을 내려 빈 화면 깜빡임 방지
        const resolvedPolicy = policyRes.status === "fulfilled" ? policyRes.value : INITIAL_POLICY;
        const canReadPublications =
          user.role === "REVIEWER" && hasRolePermission("REVIEWER", "reviewVideo", resolvedPolicy);

        setTriggers([]);
        setUsers([]);
        setAudits([]);

        if (canReadPublications) {
          const [pubRes] = await Promise.allSettled([listPublicationsApi()]);
          if (gen !== hydrationGenRef.current || sessionGen !== sessionGenRef.current) return false;
          if (pubRes.status === "fulfilled") {
            setPublications(pubRes.value);
          } else {
            nextErrors.publications = true;
          }
        } else {
          setPublications([]);
        }

        setDomainErrors(nextErrors);
        setDomainSyncError(reqRes.status === "rejected" || dashRes.status === "rejected");
        setDomainHydrating(false);
        return gen === hydrationGenRef.current && sessionGen === sessionGenRef.current;
      })();

      const entry = {
        userId: user.id,
        role: user.role,
        mustChangePassword: mustChange,
        promise: task,
      };
      hydratingPromiseRef.current = entry;
      try {
        return await task;
      } finally {
        if (hydratingPromiseRef.current === entry) {
          hydratingPromiseRef.current = null;
        }
      }
    },
    [clearDomainState],
  );

  /** 상태 변경 액션 직후 호출해 다음 `refreshServerData`가 2.5초 쿨다운을 건너뛰고 최신 데이터를 받도록 무효화 */
  const invalidateServerFreshness = useCallback(() => {
    lastHydratedRef.current = null;
  }, []);

  /** 대시보드 요약 KPI 백그라운드 재조회 (요청 생성/검수/배포/정책 변경 직후 호출) */
  const refreshDashboardSummary = useCallback(async () => {
    if (USE_MOCK_API) return;
    const gen = sessionGenRef.current;
    try {
      const summary = await getDashboardSummaryApi();
      if (sessionGenRef.current === gen) {
        setDashboardSummary(summary);
      }
    } catch {
      // ignore background refresh errors
    }
  }, []);

  /** 관리자 감사 로그 백그라운드 재조회 (관리자 CRUD 작업 직후 호출) */
  const refreshAuditLogs = useCallback(async () => {
    if (USE_MOCK_API) return;
    const gen = sessionGenRef.current;
    try {
      const list = await listAuditLogsApi();
      if (sessionGenRef.current === gen) {
        setAudits(list);
      }
    } catch {
      // ignore background refresh errors
    }
  }, []);

  /** 알림 목록 백그라운드 재조회 (진행 중인 낙관적 읽음 처리가 없고 세대가 일치할 때만 덮어씀) */
  const refreshNotifications = useCallback(async () => {
    if (USE_MOCK_API) return;
    const gen = sessionGenRef.current;
    const notifGen = notifMutationGenRef.current;
    try {
      const list = await listNotificationsApi();
      if (
        sessionGenRef.current === gen &&
        notifInFlightRef.current === 0 &&
        notifMutationGenRef.current === notifGen
      ) {
        setNotifications(list);
      }
    } catch {
      // ignore background refresh errors
    }
  }, []);

  /** 포털 도메인 데이터 수동/페이지 진입 재조회 (`force=false`일 때는 최근 2.5초 이내 동일 사용자 조회를 생략) */
  const refreshServerData = useCallback(
    async (force = false) => {
      const user = currentUserRef.current;
      if (USE_MOCK_API || !user || user.mustChangePassword) return;
      const last = lastHydratedRef.current;
      if (
        !force &&
        last &&
        last.userId === user.id &&
        last.role === user.role &&
        Date.now() - last.at < 2500
      ) {
        return;
      }
      await hydrateFromServer(user, { force });
    },
    [hydrateFromServer],
  );

  // 클라이언트 최초 마운트 시 세션 및 데이터 복원 (실서버: getMeApi + 하이드레이션 / Mock: localStorage 복원)
  useEffect(() => {
    if (!USE_MOCK_API) {
      const pathname = typeof window !== "undefined" ? window.location.pathname : "";
      const isPublicOrLoginPath =
        pathname === "/login" || pathname === "/shorts" || pathname.startsWith("/shorts/");
      // 로그인·공개 숏츠 페이지에 저장 토큰 없이 진입한 경우 불필요한 `/auth/me` 401 호출을 건너뜀
      if (!syncAccessTokenFromStorage() && isPublicOrLoginPath) {
        const raf = window.requestAnimationFrame(() => {
          setCurrentUser(null);
          setHydrated(true);
        });
        return () => window.cancelAnimationFrame(raf);
      }
      let cancelled = false;
      const tokenAtStart = syncAccessTokenFromStorage();
      const genAtStart = sessionGenRef.current;
      (async () => {
        try {
          const me = await getMeApi();
          if (cancelled || sessionGenRef.current !== genAtStart) return;
          setCurrentUser(me);
          await hydrateFromServer(me);
        } catch (err) {
          // 401 응답 시 최초 요청에 사용했던 만료 토큰이 그대로 남아 있을 때만 제거 (그사이 타 탭/재로그인으로 교체된 새 토큰 보호)
          if (
            !cancelled &&
            sessionGenRef.current === genAtStart &&
            err instanceof ApiError &&
            err.status === 401 &&
            tokenAtStart &&
            syncAccessTokenFromStorage() === tokenAtStart
          ) {
            clearStoredAccessToken();
          }
          if (!cancelled && sessionGenRef.current === genAtStart) setCurrentUser(null);
        } finally {
          if (!cancelled) setHydrated(true);
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    const raf = window.requestAnimationFrame(() => {
      const saved = loadPersistedState();
      const activeUsers = saved ? saved.users : INITIAL_USERS;
      if (saved) {
        setUsers(saved.users);
        setPasswordHashes(saved.passwordHashes);
        setRequests(saved.requests);
        setSchedules(saved.schedules);
        setScenarioPresets(saved.scenarioPresets);
        setTriggers(saved.triggers);
        setPublications(saved.publications);
        setNotifications(saved.notifications);
        setPolicy(saved.policy);
        setAudits(saved.audits);
      }

      try {
        const savedIdRaw =
          window.sessionStorage.getItem(STORAGE_AUTH_SESSION) ??
          window.localStorage.getItem(STORAGE_AUTH_LOCAL);
        if (savedIdRaw) {
          const uid = Number(savedIdRaw);
          const found = activeUsers.find((u) => u.id === uid && u.status === "ACTIVE");
          setCurrentUser(found ?? null);
        } else {
          setCurrentUser(null);
        }
      } catch {
        setCurrentUser(null);
      }

      setHydrated(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [hydrateFromServer]);

  // API 클라이언트(`@/lib/api`)가 401 만료 시 발행하는 전역 커스텀 이벤트 수신 → 재로그인 모달 오픈
  useEffect(() => {
    const onExpired = () => setSessionExpired(true);
    window.addEventListener("cnsu:session-expired", onExpired);
    return () => window.removeEventListener("cnsu:session-expired", onExpired);
  }, []);

  // 멀티탭 스토리지 동기화: 타 탭의 명시적 로그아웃·세션 만료·계정 전환 및 Mock 상태 변경을 실시간 반영
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!USE_MOCK_API) {
        const hardLogout = () => {
          resetLocalSessionState();
          sessionGenRef.current += 1;
          hydrationGenRef.current += 1;
          hydratingPromiseRef.current = null;
          lastHydratedRef.current = null;
          setCurrentUser(null);
          setSessionExpired(false);
          clearDomainState();
        };
        // 명시적 로그아웃 마커 또는 localStorage.clear()는 타 탭 즉시 로그아웃 (v2.24)
        if (e.key === LOGOUT_MARKER_KEY || e.key === null) {
          hardLogout();
          return;
        }
        if (e.key === TOKEN_LOCAL_KEY) {
          const nextToken = syncAccessTokenFromStorage();
          if (!nextToken) {
            // 직전 3초 이내 명시적 로그아웃 마커가 찍혔으면 즉시 로그아웃, 아니면 401 만료로 간주해 편집 작업 보호
            let isRecentExplicitLogout = false;
            try {
              const logoutTs = Number(window.localStorage.getItem(LOGOUT_MARKER_KEY) || "0");
              isRecentExplicitLogout = Number.isFinite(logoutTs) && Date.now() - logoutTs < 3000;
            } catch {
              // ignore
            }
            if (isRecentExplicitLogout) {
              hardLogout();
            } else if (currentUserRef.current) {
              // 타 탭 401 세션 만료로 토큰만 정리된 경우 편집 중 작업 보호를 위해 재로그인 모달 표시
              setSessionExpired(true);
            }
          } else {
            // 타 탭에서 새 토큰으로 로그인·갱신된 경우 `/auth/me`로 현재 사용자 일치 여부를 확인하고 재하이드레이션
            const gen = ++hydrationGenRef.current;
            hydratingPromiseRef.current = null;
            getMeApi()
              .then((me) => {
                if (hydrationGenRef.current !== gen || syncAccessTokenFromStorage() !== nextToken) {
                  return;
                }
                if (!currentUserRef.current || currentUserRef.current.id !== me.id) {
                  sessionGenRef.current += 1;
                  if (currentUserRef.current) {
                    lastHydratedRef.current = null;
                    clearDomainState();
                  }
                }
                setCurrentUser(me);
                setSessionExpired(false);
                void hydrateFromServer(me);
              })
              .catch(() => {});
          }
        }
        return;
      }

      if (e.key === STORAGE_STATE_KEY) {
        const saved = loadPersistedState();
        if (saved) {
          setUsers(saved.users);
          setPasswordHashes(saved.passwordHashes);
          setRequests(saved.requests);
          setSchedules(saved.schedules);
          setTriggers(saved.triggers);
          setPublications(saved.publications);
          setNotifications(saved.notifications);
          setPolicy(saved.policy);
          setAudits(saved.audits);
          setScenarioPresets(saved.scenarioPresets);
        }
      } else if (e.key === STORAGE_AUTH_LOCAL && !e.newValue) {
        if (!window.sessionStorage.getItem(STORAGE_AUTH_SESSION)) {
          setCurrentUser(null);
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [clearDomainState, hydrateFromServer]);

  // 단독 시연 모드(USE_MOCK_API=true)에서만 디바운스 localStorage 영속 저장 + 5MB 쿼터 초과 복구
  useEffect(() => {
    if (!hydrated || !USE_MOCK_API) return;
    const timer = window.setTimeout(() => {
      const payload: PersistedState = {
        users,
        passwordHashes,
        requests: sanitizeRequestsForStorage(requests),
        schedules,
        scenarioPresets,
        triggers,
        publications,
        notifications,
        policy,
        audits: audits.slice(0, 200),
      };
      try {
        window.localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(payload));
        quotaWarnedRef.current = false;
      } catch {
        // 5MB 쿼터 초과 시 오래된 감사 로그·완료 요청 시안을 슬림화해 1회 재시도
        try {
          const slim: PersistedState = {
            ...payload,
            audits: payload.audits.slice(0, 50),
            requests: payload.requests.map((r) =>
              r.status === "PUBLISHED" || r.status === "CANCELED" ? { ...r, proposals: [] } : r,
            ),
          };
          window.localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(slim));
        } catch {
          if (!quotaWarnedRef.current) {
            quotaWarnedRef.current = true;
            showToast(
              "브라우저 저장 공간이 부족해 최신 변경 사항이 저장되지 않을 수 있습니다. 오래된 임시저장 요청을 정리해 주세요.",
              { type: "warning" },
            );
          }
        }
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    users,
    passwordHashes,
    requests,
    schedules,
    scenarioPresets,
    triggers,
    publications,
    notifications,
    policy,
    audits,
    showToast,
  ]);

  /** 화면에 표시 중인 모든 Sonner 토스트를 닫음 */
  const dismissToast = useCallback(() => {
    sonnerToast.dismiss();
  }, []);

  /** 세션 만료 모달 닫기 콜백 */
  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  /** Mock 모드 전용 로컬 감사 로그 추가 (최신 200건 유지; 실서버에서는 백엔드가 자동 기록) */
  const appendAudit = useCallback(
    (action: string, target: string) => {
      if (!USE_MOCK_API) return;
      setAudits((prev) =>
        [
          {
            id: nextUniqueId(),
            actor: currentUser?.name ?? "시스템",
            action,
            target,
            createdAt: formatKstNow(),
          },
          ...prev,
        ].slice(0, 200),
      );
    },
    [currentUser],
  );

  /** 요청 목록 상태에 단건 요청을 치환(수정)하거나 맨 앞에 삽입(신규)하는 공통 업서트 헬퍼 */
  const upsertRequestInState = useCallback((item: ContentRequestItem) => {
    setRequests((prev) => {
      const exists = prev.some((r) => r.id === item.id);
      return exists ? prev.map((r) => (r.id === item.id ? item : r)) : [item, ...prev];
    });
  }, []);

  // ============================================================================
  // 9. 인증 및 계정 관리 (로그인 · 빠른 역할 전환 · 비밀번호 초기화/변경 · 로그아웃)
  // ============================================================================

  /**
   * 이메일·비밀번호 로그인 처리.
   * - 실서버: 인증 성공 → 계정 전환 시 `sessionGenRef` 증가 및 이전 상태 정리 → 강제 하이드레이션 완료 후 `currentUser` 확정
   * - Mock: 계정 열거 방지(통합 오류 메시지), 5회 연속 실패 시 자동 잠금(`LOCKED`), `remember`에 따른 스토리지 분기
   */
  const login = useCallback(
    async (email: string, password: string, remember = true) => {
      if (!USE_MOCK_API) {
        try {
          const res = await loginApi({ email: email.trim(), password, remember });
          if (!currentUserRef.current || currentUserRef.current.id !== res.user.id) {
            sessionGenRef.current += 1;
            if (currentUserRef.current) {
              lastHydratedRef.current = null;
              clearDomainState();
            }
          }
          const stillCurrent = await hydrateFromServer(res.user, { force: true });
          if (!stillCurrent) {
            return { ok: false, error: "세션이 변경되었습니다. 다시 로그인해 주세요." };
          }
          setCurrentUser(res.user);
          setSessionExpired(false);
          return { ok: true };
        } catch (err) {
          const locked =
            err instanceof ApiError && (err.status === 423 || err.code === "ACCOUNT_LOCKED");
          return {
            ok: false,
            locked,
            error: extractErrorMessage(err, "이메일 또는 비밀번호를 다시 확인해 주세요."),
          };
        }
      }

      const normEmail = email.trim().toLowerCase();
      const found = users.find((u) => u.email.toLowerCase() === normEmail);
      // 정보보안 감리 기준: 계정 존재 여부를 노출하지 않도록 미등록 계정과 비밀번호 오류 문구를 통합
      if (!found) {
        return {
          ok: false,
          error:
            "교내 이메일 또는 비밀번호가 올바르지 않습니다. (5회 연속 실패 시 보안상 자동 잠금됩니다)",
        };
      }
      if (found.status === "LOCKED") {
        return {
          ok: false,
          locked: true,
          error: "5회 실패로 잠긴 계정입니다. 입학홍보처 관리자에게 잠금 해제를 요청해 주세요.",
        };
      }
      if (found.status === "INACTIVE") {
        return {
          ok: false,
          error: "사용이 중지된 계정입니다. 입학홍보처 관리자에게 문의해 주세요.",
        };
      }

      const expectedHash =
        passwordHashes[normEmail] ?? hashLocalCredential(normEmail, "cnsu2027!");
      if (hashLocalCredential(normEmail, password) !== expectedHash) {
        const nextCount = found.failedLoginCount + 1;
        const locked = nextCount >= 5;
        setUsers((prev) =>
          prev.map((u) =>
            u.id === found.id
              ? { ...u, failedLoginCount: nextCount, status: locked ? "LOCKED" : u.status }
              : u,
          ),
        );
        if (locked) {
          return {
            ok: false,
            locked: true,
            error: "로그인에 5회 연속 실패하여 계정이 잠겼습니다. 관리자에게 잠금 해제를 요청해 주세요.",
          };
        }
        return {
          ok: false,
          error:
            "교내 이메일 또는 비밀번호가 올바르지 않습니다. (5회 연속 실패 시 보안상 자동 잠금됩니다)",
        };
      }

      const now = formatKstNow();
      const authedUser: UserSummary = { ...found, failedLoginCount: 0, lastLoginAt: now };
      setUsers((prev) => prev.map((u) => (u.id === found.id ? authedUser : u)));
      setCurrentUser(authedUser);
      setSessionExpired(false);
      try {
        if (remember) {
          window.localStorage.setItem(STORAGE_AUTH_LOCAL, String(found.id));
          window.sessionStorage.removeItem(STORAGE_AUTH_SESSION);
        } else {
          window.sessionStorage.setItem(STORAGE_AUTH_SESSION, String(found.id));
          window.localStorage.removeItem(STORAGE_AUTH_LOCAL);
        }
      } catch {
        // ignore storage restrictions
      }
      return { ok: true };
    },
    [users, passwordHashes, clearDomainState, hydrateFromServer],
  );

  /** 단독 시연(Mock) 모드 전용 원클릭 역할 전환 (실서버 모드에서는 무효화됨) */
  const quickLoginAsRole = useCallback(
    (role: UserRole) => {
      if (!USE_MOCK_API) return;
      const target = users.find((u) => u.role === role && u.status === "ACTIVE") ?? users[0];
      if (!target) return;
      setCurrentUser(target);
      try {
        window.sessionStorage.setItem(STORAGE_AUTH_SESSION, String(target.id));
        window.localStorage.removeItem(STORAGE_AUTH_LOCAL);
      } catch {
        // ignore
      }
      showToast(
        `${target.name} (${role === "ADMIN" ? "관리자" : role === "REVIEWER" ? "검수자" : "요청자"}) 권한으로 전환했어요.`,
        { type: "success" },
      );
    },
    [users, showToast],
  );

  /** 교내 이메일(`@cnsu.ac.kr`) 형식 검증 후 입학홍보처 관리자에게 비밀번호 초기화 요청 전달 */
  const requestPasswordReset = useCallback(
    async (email: string) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) return { ok: false, error: "교내 이메일 주소를 입력해 주세요." };
      if (!/^[a-z0-9._%+-]+@cnsu\.ac\.kr$/i.test(cleanEmail)) {
        return {
          ok: false,
          error: "충남도립대학교 교내 이메일(@cnsu.ac.kr) 형식만 초기화 요청할 수 있습니다.",
        };
      }

      if (!USE_MOCK_API) {
        try {
          await requestPasswordResetApi(cleanEmail);
          showToast("입학홍보처 관리자에게 비밀번호 초기화 요청을 전달했습니다.", { type: "success" });
          return { ok: true };
        } catch (err) {
          const msg = extractErrorMessage(err, "비밀번호 초기화 요청에 실패했습니다.");
          showToast(msg, { type: "error" });
          return { ok: false, error: msg };
        }
      }

      showToast("입학홍보처 관리자에게 비밀번호 초기화 요청을 전달했습니다.", { type: "success" });
      return { ok: true };
    },
    [showToast],
  );

  /**
   * 본인 비밀번호 변경.
   * - 8~72자, UTF-8 72바이트(서버 bcrypt 입력 상한) 이하, 공백 금지, 영문 + 숫자/특수문자 조합, 기존 비밀번호 불일치를 선검증합니다.
   * - 최초 임시 비밀번호 강제 변경(`mustChangePassword`) 해제 직후에는 격리되어 있던 서버 도메인 데이터를 즉시 하이드레이션합니다.
   */
  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!currentUser) return { ok: false, error: "로그인 상태를 확인할 수 없습니다." };
      if (newPassword.length < 8 || newPassword.length > 72) {
        return { ok: false, error: "새 비밀번호는 8~72자 사이로 입력해 주세요." };
      }
      if (new TextEncoder().encode(newPassword).length > 72) {
        return {
          ok: false,
          error: "새 비밀번호는 영문 최대 72자(한글 포함 시 72바이트) 이하로 입력해 주세요.",
        };
      }
      if (/\s/.test(newPassword)) {
        return { ok: false, error: "비밀번호에는 공백을 포함할 수 없습니다." };
      }
      if (!/[A-Za-z]/.test(newPassword) || !(/[0-9]/.test(newPassword) || /[^A-Za-z0-9\s]/.test(newPassword))) {
        return { ok: false, error: "영문과 숫자 또는 특수문자를 함께 포함해 주세요." };
      }
      if (newPassword === currentPassword) {
        return { ok: false, error: "기존 비밀번호와 다른 새 비밀번호를 입력해 주세요." };
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await changePasswordApi({ currentPassword, newPassword });
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          const wasMandatory = Boolean(currentUser.mustChangePassword);
          const nextUser: UserSummary = { ...currentUser, mustChangePassword: false };
          setCurrentUser(nextUser);
          setUsers((prev) =>
            prev.map((u) => (u.id === currentUser.id ? { ...u, mustChangePassword: false } : u)),
          );
          if (wasMandatory) {
            void hydrateFromServer(nextUser, { force: true });
          }
          showToast("비밀번호가 안전하게 변경되었습니다.", { type: "success" });
          return { ok: true };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          return {
            ok: false,
            error: extractErrorMessage(err, "비밀번호 변경에 실패했습니다."),
          };
        }
      }

      const normEmail = currentUser.email.toLowerCase();
      const expectedHash =
        passwordHashes[normEmail] ?? hashLocalCredential(normEmail, "cnsu2027!");
      if (hashLocalCredential(normEmail, currentPassword) !== expectedHash) {
        return { ok: false, error: "현재 비밀번호가 일치하지 않습니다." };
      }

      const nextHash = hashLocalCredential(normEmail, newPassword);
      setPasswordHashes((prev) => ({ ...prev, [normEmail]: nextHash }));
      setUsers((prev) =>
        prev.map((u) => (u.id === currentUser.id ? { ...u, mustChangePassword: false } : u)),
      );
      setCurrentUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
      appendAudit("비밀번호 변경", currentUser.email);
      showToast("비밀번호가 안전하게 변경되었습니다.", { type: "success" });
      return { ok: true };
    },
    [currentUser, passwordHashes, hydrateFromServer, appendAudit, showToast],
  );

  /**
   * 로그아웃 처리.
   * - 세션/하이드레이션 세대를 선증가해 진행 중인 백그라운드 응답을 무효화하고,
   *   공용 PC 정보보호를 위해 스튜디오 자동 임시저장(`cnsu_studio_autodraft_*`)을 모두 정리합니다.
   * - 실서버에서는 `logoutApi()` 완료 후 세대를 한 번 더 증가시켜 대기 중 유입된 하이드레이션 응답의 상태 부활을 차단합니다.
   */
  const logout = useCallback(async () => {
    sessionGenRef.current += 1;
    hydrationGenRef.current += 1;
    hydratingPromiseRef.current = null;
    lastHydratedRef.current = null;
    setDashboardSummary(null);
    // 공용 PC 개인정보 보호: 로그아웃 시 스튜디오 자동 임시저장 키 일괄 정리
    try {
      const draftKeys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("cnsu_studio_autodraft_")) {
          draftKeys.push(key);
        }
      }
      draftKeys.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore
    }

    if (!USE_MOCK_API) {
      // logoutApi가 동기적으로 토큰을 스냅샷·삭제한 직후 UI 상태를 0ms 즉시 비워 공용 PC 노출을 차단
      const revokePromise = logoutApi().catch(() => {});
      sessionGenRef.current += 1;
      hydrationGenRef.current += 1;
      hydratingPromiseRef.current = null;
      lastHydratedRef.current = null;
      setCurrentUser(null);
      setSessionExpired(false);
      clearDomainState();
      await revokePromise;
      return;
    }

    markIntentionalLogout();
    setCurrentUser(null);
    setSessionExpired(false);
    try {
      window.localStorage.removeItem(STORAGE_AUTH_LOCAL);
      window.sessionStorage.removeItem(STORAGE_AUTH_SESSION);
    } catch {
      // ignore
    }
  }, [clearDomainState]);

  // ============================================================================
  // 10. 요청 및 3단계 스마트 스튜디오 (CRUD · 문서/사진 · AI 코치 · 시안 · 복제/삭제/취소)
  // ============================================================================

  /** 단건 요청 상세를 서버에서 최신화하고 스토어에 반영 (진행/검수 화면 진입 및 서명 URL 재동기화에 사용) */
  const refreshRequest = useCallback(
    async (
      id: number,
      signal?: AbortSignal,
      options?: { throwOnError?: boolean },
    ): Promise<ContentRequestItem | null> => {
      if (!USE_MOCK_API) {
        const gen = sessionGenRef.current;
        try {
          const item = await getRequestApi(id, signal);
          if (sessionGenRef.current !== gen) {
            return null;
          }
          upsertRequestInState(item);
          return item;
        } catch (err) {
          if (options?.throwOnError) throw err;
          return null;
        }
      }
      return requestsRef.current.find((r) => r.id === id) ?? null;
    },
    [upsertRequestInState],
  );

  /**
   * 영상 제작 요청 생성 및 수정 (임시저장 · 시안 저장 · 최종 제작 요청 통합 진입점).
   * - 모든 시안 장면의 영문 프롬프트에 `enforcePromptSafety`를 적용해 화면비율·안전 가드를 보장합니다.
   * - 실서버에서는 최종 제작 요청(`status="GENERATING"`)이어도 `PUT/POST` 저장은 `PROPOSAL_READY`까지만 수행하고,
   *   오직 `selectProposalApi` 호출 시점에만 `QUEUED`로 전이시켜 중복 파이프라인 잡 생성을 차단합니다.
   * - Mock 모드에서는 요청당 비용 상한 및 월 전체 AI 예산을 사전 검증하며, 반려(`REJECTED`) 재제출 시 버전을 증가시킵니다.
   */
  const createOrUpdateRequest: AppStoreValue["createOrUpdateRequest"] = useCallback(
    async (input) => {
      if (!currentUser || !hasRolePermission(currentUser.role, "createRequest", policy)) {
        return { ok: false, error: "현재 역할에는 영상 제작·수정 권한이 없습니다." };
      }

      const resolvedResolution: VideoResolution = input.resolution ?? "720p";
      const resolvedAspectRatio: AspectRatioCode = input.aspectRatio ?? "16:9";
      const resolvedBgmPreset: BgmPresetCode = input.bgmPreset ?? "campus_bright";
      const safeProposals: ProposalVariant[] = input.proposals.map((p) => ({
        ...p,
        scenes: p.scenes.map((sc) => ({
          ...sc,
          visualPromptEn: enforcePromptSafety(sc.visualPromptEn, resolvedAspectRatio),
        })),
      }));

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        let saved: ContentRequestItem | undefined;
        try {
          const isFinalSelect = input.status === "GENERATING" && Boolean(input.selectedProposalId);
          // PUT/POST에서는 PROPOSAL_READY까지만 저장하고, 오직 /proposals/{id}/select 호출에서만 QUEUED 전이 (이중 잡 생성 방지)
          const upsertStatus: RequestStatus = isFinalSelect
            ? "PROPOSAL_READY"
            : input.status === "GENERATING"
              ? "QUEUED"
              : input.status;

          const payload = {
            title: input.title.trim(),
            dept: input.dept,
            purpose: input.purpose,
            durationSec: input.durationSec,
            resolution: resolvedResolution,
            aspectRatio: resolvedAspectRatio,
            bgmPreset: resolvedBgmPreset,
            scriptMode: input.scriptMode,
            scriptText: input.scriptText,
            ttsVoice: input.ttsVoice,
            subtitleStyle: input.subtitleStyle,
            showAiWatermark: policy.enforceAiWatermark ? true : input.showAiWatermark,
            desiredPublishDate: input.desiredPublishDate,
            documents: input.documents,
            photos: stripTransientPhotoUrls(input.photos),
            proposals: safeProposals,
            selectedProposalId: input.selectedProposalId,
            clarifyAnswers: input.clarifyAnswers,
            selectedFacts: input.selectedFacts,
            status: upsertStatus,
            includeEndingCard: input.includeEndingCard,
          };

          saved = input.id
            ? await updateRequestApi(input.id, payload)
            : await createRequestApi(payload);
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }

          upsertRequestInState(saved);

          if (isFinalSelect) {
            const resolvedProposalId =
              saved.selectedProposalId ??
              saved.proposals.find((p) => p.id === input.selectedProposalId)?.id ??
              input.selectedProposalId;
            if (resolvedProposalId) {
              saved = await selectProposalApi(saved.id, resolvedProposalId, {
                resolution: resolvedResolution,
                aspectRatio: resolvedAspectRatio,
                bgmPreset: resolvedBgmPreset,
              });
              if (sessionGenRef.current !== genAtStart) {
                return { ok: false, error: "세션이 변경되었습니다." };
              }
              upsertRequestInState(saved);
            }
          }

          invalidateServerFreshness();
          void refreshDashboardSummary();
          return { ok: true, item: saved };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          return {
            ok: false,
            error: extractErrorMessage(err, "영상 요청 저장에 실패했습니다."),
            item: saved,
          };
        }
      }

      const now = formatKstNow();
      const finalShowAiWatermark = policy.enforceAiWatermark ? true : input.showAiWatermark;
      const videoCost = calcVideoClipsCostUsd(input.durationSec, resolvedResolution);
      const addCost =
        input.status === "DRAFT" || input.status === "PROPOSAL_READY" ? 0 : videoCost;

      const thisMonthPrefix = getCurrentKstMonthStr();
      const currentMonthSpent = requests
        .filter((r) => (r.createdAt || r.updatedAt || "").startsWith(thisMonthPrefix))
        .reduce((acc, r) => acc + r.totalCostUsd, 0);

      const selectedProp = safeProposals.find((p) => p.id === input.selectedProposalId);
      const scriptFromProp = selectedProp
        ? selectedProp.scenes.map((s) => s.narrationKo).filter(Boolean).join(" ")
        : input.scriptText;

      const firstPhotoImg =
        input.photos.find((p) => p.imageUrl)?.imageUrl ??
        selectedProp?.scenes[0]?.imageUrl ??
        null;

      if (input.id) {
        const existing = requests.find((r) => r.id === input.id);
        if (!existing) {
          return { ok: false, error: "수정할 요청을 찾을 수 없습니다." };
        }
        if (!canEditRequest(existing, currentUser, policy)) {
          return { ok: false, error: "이 요청을 수정할 권한이 없습니다." };
        }
        const nextTotalCost = +(
          existing.totalCostUsd + (input.status === "GENERATING" ? videoCost : 0)
        ).toFixed(2);
        if (input.status === "GENERATING" && nextTotalCost > policy.costLimitUsd) {
          return {
            ok: false,
            error: `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})을 초과해 재생성할 수 없습니다. 관리자에게 문의해 주세요.`,
          };
        }
        if (input.status === "GENERATING" && currentMonthSpent + videoCost > policy.monthlyBudgetUsd) {
          return {
            ok: false,
            error: `월 전체 AI 예산($${policy.monthlyBudgetUsd.toFixed(2)})을 초과해 제작을 시작할 수 없습니다. 관리자에게 문의해 주세요.`,
          };
        }

        const isRejectedResubmit = input.status === "GENERATING" && existing.status === "REJECTED";
        const nextVersion = isRejectedResubmit
          ? existing.currentVersion + 1
          : existing.currentVersion;
        const newCues = buildCuesForRequest({
          title: input.title,
          dept: input.dept,
          purpose: input.purpose,
          durationSec: input.durationSec,
          scriptText: scriptFromProp || existing.scriptText,
        });
        const nextVersions: VideoVersion[] = isRejectedResubmit
          ? [
              ...existing.versions,
              {
                version: nextVersion,
                createdAt: now,
                videoUrl: null,
                cues: newCues,
                note: "수정 후 재제출",
              },
            ]
          : existing.versions.map((v) =>
              v.version === existing.currentVersion ? { ...v, cues: newCues } : v,
            );

        const updatedItem: ContentRequestItem = {
          ...existing,
          ...input,
          proposals: safeProposals,
          resolution: resolvedResolution,
          aspectRatio: resolvedAspectRatio,
          bgmPreset: resolvedBgmPreset,
          showAiWatermark: finalShowAiWatermark,
          thumbImageUrl: firstPhotoImg ?? existing.thumbImageUrl,
          scriptText: scriptFromProp || existing.scriptText,
          currentVersion: nextVersion,
          totalCostUsd: nextTotalCost,
          steps:
            input.status === "GENERATING"
              ? makeSteps(0, input.durationSec, undefined, resolvedResolution)
              : existing.steps,
          versions: nextVersions,
          updatedAt: now,
        };

        setRequests((prev) => prev.map((r) => (r.id === existing.id ? updatedItem : r)));
        appendAudit(
          input.status === "GENERATING" ? "영상 수정·재제출" : "요청 임시저장",
          updatedItem.title,
        );
        return { ok: true, item: updatedItem };
      }

      if (input.status === "GENERATING" && addCost > policy.costLimitUsd) {
        return {
          ok: false,
          error: `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})을 초과합니다.`,
        };
      }
      if (input.status === "GENERATING" && currentMonthSpent + addCost > policy.monthlyBudgetUsd) {
        return {
          ok: false,
          error: `월 전체 AI 예산($${policy.monthlyBudgetUsd.toFixed(2)})을 초과해 제작을 시작할 수 없습니다.`,
        };
      }

      const nextId = Math.max(100, ...requests.map((r) => r.id)) + 1;
      const safeTitle = input.title.trim() || "제목 없는 입시 홍보영상";
      const safeDept = input.dept || currentUser?.dept || "입학홍보처";
      const cues = buildCuesForRequest({
        title: safeTitle,
        dept: safeDept,
        purpose: input.purpose,
        durationSec: input.durationSec,
        scriptText: scriptFromProp,
      });

      const item: ContentRequestItem = {
        id: nextId,
        title: safeTitle,
        dept: safeDept,
        requesterName: currentUser?.name ?? "담당자",
        requesterId: currentUser?.id ?? 1,
        purpose: input.purpose,
        durationSec: input.durationSec,
        resolution: resolvedResolution,
        aspectRatio: resolvedAspectRatio,
        bgmPreset: resolvedBgmPreset,
        scriptMode: input.scriptMode,
        scriptText: scriptFromProp,
        ttsVoice: input.ttsVoice,
        subtitleStyle: input.subtitleStyle,
        showAiWatermark: finalShowAiWatermark,
        includeEndingCard: input.includeEndingCard ?? false,
        desiredPublishDate: input.desiredPublishDate,
        status: input.status,
        currentVersion: 1,
        totalCostUsd: addCost,
        thumbColor: THUMB_COLORS[nextId % THUMB_COLORS.length],
        thumbImageUrl: firstPhotoImg ?? CAMPUS_IMAGES[nextId % CAMPUS_IMAGES.length],
        createdAt: now,
        updatedAt: now,
        documents: input.documents,
        photos: input.photos,
        proposals: safeProposals,
        selectedProposalId: input.selectedProposalId,
        clarifyAnswers: input.clarifyAnswers ?? {},
        selectedFacts: input.selectedFacts ?? [],
        steps: makeSteps(0, input.durationSec, undefined, resolvedResolution),
        versions: [
          {
            version: 1,
            createdAt: now,
            videoUrl: null,
            resolution: resolvedResolution,
            cues,
            note: "최초 생성본",
          },
        ],
        reviews: [],
      };
      setRequests((prev) => [item, ...prev]);
      appendAudit(
        input.status === "GENERATING" ? "신규 영상 제작 요청" : "신규 요청 임시저장",
        item.title,
      );
      return { ok: true, item };
    },
    [
      currentUser,
      requests,
      policy,
      appendAudit,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /** 스튜디오 1단계: 참고 문서(PDF/DOCX/HWP 등) 업로드 및 핵심 입시 팩트 자동 추출 */
  const uploadDocument: AppStoreValue["uploadDocument"] = useCallback(async (requestId, file) => {
    const cleanName = sanitizeFileName(file.name, "document");
    if (!USE_MOCK_API) {
      try {
        const doc = await uploadRequestDocumentApi(requestId, file);
        return { ok: true, doc: { ...doc, name: sanitizeFileName(doc.name, cleanName) } };
      } catch (err) {
        return {
          ok: false,
          error: extractErrorMessage(err, "참고 문서 업로드 및 정보 추출에 실패했습니다."),
        };
      }
    }

    return {
      ok: true,
      doc: {
        id: `doc-${nextUniqueId()}`,
        name: cleanName,
        sizeLabel: `${Math.max(0.1, file.size / (1024 * 1024)).toFixed(1)}MB`,
        facts: [
          `${cleanName.replace(/\.[^.]+$/, "")} 주요 일정 반영`,
          "전액장학금 · 공립대 등록금 혜택",
        ],
      },
    };
  }, []);

  /** 스튜디오 1단계: 첨부 문서 삭제 (아직 DB에 미저장된 로컬 복제 문서 404는 UI 정리 허용) */
  const deleteDocument: AppStoreValue["deleteDocument"] = useCallback(
    async (requestId, docId) => {
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await deleteRequestDocumentApi(requestId, docId);
          return sessionGenRef.current === genAtStart;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          if (err instanceof ApiError && err.status === 404) {
            // 아직 서버 DB에 저장되지 않은 로컬 복제 문서 ID인 경우 UI 정리 허용
            return true;
          }
          showToast(extractErrorMessage(err, "첨부 문서 삭제에 실패했습니다."), { type: "error" });
          return false;
        }
      }
      return true;
    },
    [showToast],
  );

  /** 스튜디오 1단계: 캠퍼스/학과 사진 업로드 (실서버는 초상권 동의 플래그 전달, Mock은 로컬 ObjectURL 생성) */
  const uploadPhoto: AppStoreValue["uploadPhoto"] = useCallback(
    async (file, portraitConsentConfirmed) => {
      if (!USE_MOCK_API) {
        try {
          const res = await uploadPhotoAssetApi(file, portraitConsentConfirmed);
          return { ok: true, publicUrl: res.publicUrl };
        } catch (err) {
          return {
            ok: false,
            error: extractErrorMessage(err, "사진 업로드에 실패했습니다."),
          };
        }
      }
      return { ok: true, publicUrl: URL.createObjectURL(file) };
    },
    [],
  );

  /** 스튜디오 2단계: AI 프롬프트 코치 보충 질문 조회 (AbortSignal 취소 시 토스트 오류 없이 조용히 중단) */
  const fetchClarifyQuestions: AppStoreValue["fetchClarifyQuestions"] = useCallback(
    async (requestId, payload, signal) => {
      if (!USE_MOCK_API) {
        try {
          const data = await generateClarifyQuestionsApi(requestId, payload, signal);
          return { ok: true, data };
        } catch (err) {
          const isAborted =
            Boolean(signal?.aborted) ||
            (err instanceof ApiError && err.code === "ABORTED") ||
            (err instanceof DOMException && err.name === "AbortError");
          return {
            ok: false,
            aborted: isAborted,
            error: isAborted ? "" : extractErrorMessage(err, "AI 보충 질문을 불러오지 못했습니다."),
          };
        }
      }
      return {
        ok: true,
        data: evaluateLocalPromptCoach(payload),
      };
    },
    [],
  );

  /** 스튜디오 3단계: AI 3안 시안(A/B/C) 생성 요청 및 완료 직후 상태·누적 기획 비용(+$0.01) 동기화 */
  const generateProposalsForRequest: AppStoreValue["generateProposalsForRequest"] = useCallback(
    async (requestId, payload, signal) => {
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const res = await generateProposalsApi(requestId, payload, signal);
          if (sessionGenRef.current !== genAtStart || signal?.aborted) {
            return { ok: false, error: "요청이 취소되었습니다.", aborted: true };
          }
          // 시안 생성 직후 상태(PROPOSAL_READY) 및 누적 비용(+$0.01)을 스토어·대시보드에 즉시 동기화
          invalidateServerFreshness();
          void refreshRequest(requestId);
          void refreshDashboardSummary();
          return {
            ok: true,
            proposals: res.proposals,
            generationCostUsd: res.generationCostUsd,
          };
        } catch (err) {
          if (signal?.aborted || (err instanceof ApiError && err.code === "ABORTED")) {
            return { ok: false, error: "요청이 취소되었습니다.", aborted: true };
          }
          return {
            ok: false,
            error: extractErrorMessage(err, "AI 3안 시안 생성에 실패했습니다."),
          };
        }
      }

      const generated = buildSmartProposals({
        title: payload.title,
        dept: payload.dept,
        purpose: payload.purpose,
        durationSec: payload.durationSec,
        aspectRatio: payload.aspectRatio,
        scriptMode: payload.scriptMode,
        scriptText: payload.scriptText,
        selectedFacts: payload.selectedFacts,
        qaSelected: payload.clarifyAnswers,
        photos: payload.photos,
      });
      return { ok: true, proposals: generated, generationCostUsd: 0 };
    },
    [invalidateServerFreshness, refreshRequest, refreshDashboardSummary],
  );

  /** 스튜디오 3단계: 사용자가 편집한 시안의 컷별 한국어 대본·영문 프롬프트·사진 매핑을 서버에 저장 */
  const saveProposalEdits: AppStoreValue["saveProposalEdits"] = useCallback(
    async (requestId, proposalId, scenes) => {
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await updateProposalApi(requestId, proposalId, { scenes });
          return sessionGenRef.current === genAtStart;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "시안 수정 내용 저장에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }
      return true;
    },
    [showToast],
  );

  /** 기존 영상 요청을 초안(`DRAFT`)으로 복제 (과거 희망 게시일은 오늘+7일로 보정, 버전·비용·시안 초기화) */
  const duplicateRequest = useCallback(
    async (id: number): Promise<ContentRequestItem | null> => {
      if (!currentUser || !hasRolePermission(currentUser.role, "createRequest", policy)) {
        showToast("현재 역할에는 요청을 복제할 권한이 없습니다.", { type: "warning" });
        return null;
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const cloned = await duplicateRequestApi(id);
          if (sessionGenRef.current !== genAtStart) return null;
          upsertRequestInState(cloned);
          invalidateServerFreshness();
          void refreshDashboardSummary();
          showToast("기존 요청을 복제했습니다. 날짜와 문구만 수정해 바로 제작할 수 있습니다.", {
            type: "success",
          });
          return cloned;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return null;
          showToast(extractErrorMessage(err, "요청 복제에 실패했습니다."), { type: "error" });
          return null;
        }
      }

      const src = requests.find((r) => r.id === id);
      if (!src || !canViewRequest(src, currentUser, policy)) {
        showToast("해당 요청을 복제할 권한이 없거나 찾을 수 없습니다.", { type: "warning" });
        return null;
      }
      const now = formatKstNow();
      const todayKst = getTodayKstStr();
      const nextPublishDate =
        src.desiredPublishDate && src.desiredPublishDate >= todayKst
          ? src.desiredPublishDate
          : addDays(todayKst, 7);
      const nextId = Math.max(100, ...requests.map((r) => r.id)) + 1;
      const cloned: ContentRequestItem = {
        ...src,
        id: nextId,
        title: `${src.title} (복사본)`,
        requesterName: currentUser.name,
        requesterId: currentUser.id,
        status: "DRAFT",
        currentVersion: 1,
        totalCostUsd: 0,
        desiredPublishDate: nextPublishDate,
        createdAt: now,
        updatedAt: now,
        documents: src.documents.map((d) => ({ ...d, facts: [...d.facts] })),
        photos: src.photos.map((p) => ({ ...p })),
        proposals: [],
        selectedProposalId: null,
        steps: makeSteps(0, src.durationSec, undefined, src.resolution ?? "720p"),
        versions: [
          {
            version: 1,
            createdAt: now,
            videoUrl: null,
            cues: buildCuesForRequest({
              title: `${src.title} (복사본)`,
              dept: src.dept,
              purpose: src.purpose,
              durationSec: src.durationSec,
              scriptText: src.scriptText,
            }),
            note: "기존 요청 복제본",
          },
        ],
        reviews: [],
      };
      setRequests((prev) => [cloned, ...prev]);
      appendAudit("기존 요청 복제", `${src.title} → ${cloned.title}`);
      showToast("기존 요청을 복제했습니다. 날짜와 문구만 수정해 바로 제작할 수 있습니다.", {
        type: "success",
      });
      return cloned;
    },
    [
      currentUser,
      policy,
      requests,
      appendAudit,
      showToast,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /** 선택한 요청 중 `canDeleteRequest`를 통과한 항목만 일괄 삭제 (Mock 모드에서는 '되돌리기' Undo 복원 지원) */
  const deleteRequestsBulk = useCallback(
    async (ids: number[]): Promise<boolean> => {
      const deletableItems = requests.filter(
        (r) => ids.includes(r.id) && canDeleteRequest(r, currentUser, policy),
      );
      const deletableIds = deletableItems.map((r) => r.id);
      if (deletableIds.length === 0) {
        showToast("삭제할 수 있는 요청이 없습니다. (제작 중·배포 완료·타인 요청은 삭제 불가)", {
          type: "warning",
        });
        return false;
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await deleteRequestsBulkApi(deletableIds);
          if (sessionGenRef.current !== genAtStart) return false;
          setRequests((prev) => prev.filter((r) => !deletableIds.includes(r.id)));
          invalidateServerFreshness();
          void refreshDashboardSummary();
          showToast(`${deletableIds.length}건을 삭제했습니다.`, { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "선택한 요청 삭제에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setRequests((prev) => prev.filter((r) => !deletableIds.includes(r.id)));
      appendAudit("요청 일괄 삭제", `${deletableIds.length}건`);
      showToast(`${deletableIds.length}건을 삭제했습니다.`, {
        type: "success",
        label: "되돌리기",
        onUndo: () => {
          setRequests((prev) => {
            const existingIds = new Set(prev.map((r) => r.id));
            const restored = deletableItems.filter((item) => !existingIds.has(item.id));
            return [...restored, ...prev];
          });
          appendAudit("요청 삭제 복원", `${deletableIds.length}건`);
        },
      });
      return true;
    },
    [
      requests,
      currentUser,
      policy,
      appendAudit,
      showToast,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /** 대기(`QUEUED`) 상태의 제작 요청 취소 (관리자 또는 본인 소유 요청만 허용, Mock 모드 Undo 지원) */
  const cancelRequest = useCallback(
    async (id: number) => {
      if (!currentUser || !hasRolePermission(currentUser.role, "createRequest", policy)) {
        showToast("요청을 취소할 권한이 없습니다.", { type: "warning" });
        return;
      }
      const target = requests.find((r) => r.id === id);
      if (target) {
        const isOwner = target.requesterId === currentUser.id;
        if (currentUser.role !== "ADMIN" && !isOwner) {
          showToast("본인이 등록한 요청만 취소할 수 있습니다.", { type: "warning" });
          return;
        }
        if (target.status !== "QUEUED") {
          showToast("대기 상태인 요청만 취소할 수 있습니다.", { type: "warning" });
          return;
        }
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await cancelRequestApi(id);
          if (sessionGenRef.current !== genAtStart) return;
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const now = formatKstNow();
            setRequests((prev) =>
              prev.map((r) =>
                r.id === id ? { ...r, status: "CANCELED", totalCostUsd: 0, updatedAt: now } : r,
              ),
            );
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          showToast("대기 중인 요청을 취소했습니다.", { type: "success" });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "요청 취소에 실패했습니다."), { type: "error" });
        }
        return;
      }

      if (!target) return;
      const snapshot = { ...target };
      const incurredCost = target.steps
        .filter((s) => s.status === "DONE")
        .reduce((acc, s) => acc + (s.costUsd || 0), 0);
      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id
            ? { ...r, status: "CANCELED", totalCostUsd: +incurredCost.toFixed(2), updatedAt: now }
            : r,
        ),
      );
      appendAudit("요청 취소", target.title);
      showToast("대기 중인 요청을 취소했습니다.", {
        type: "default",
        label: "되돌리기",
        onUndo: () => {
          setRequests((prev) => prev.map((r) => (r.id === id ? snapshot : r)));
          appendAudit("요청 취소 복원", target.title);
        },
      });
    },
    [
      currentUser,
      policy,
      requests,
      appendAudit,
      showToast,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  // ============================================================================
  // 11. 파이프라인 진행 폴링 · 실패 재시도 · 무료 자막 재합성 · 검수 · 부분 재생성 · 다운로드
  // ============================================================================

  /**
   * 제작 진행률 조회 및 단계 전진.
   * - 실서버: `/progress` 폴링 응답을 반영하며, `QUEUED`/`GENERATING`을 벗어난 터미널 상태 도달 시
   *   폴링 effect의 `signal.abort()`에 영향받지 않는 독립 `getRequestApi()`로 최종 영상 URL·자막을 원자 반영합니다.
   * - Mock: 호출할 때마다 5단계 파이프라인을 1단계씩 시뮬레이션 전진하고, 5단계 완료 시 `REVIEW_PENDING`으로 전환합니다.
   */
  const advanceRequestStep = useCallback(
    async (
      id: number,
      signal?: AbortSignal,
    ): Promise<{ stopPolling?: boolean; status?: number; error?: boolean }> => {
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const prog = await getRequestProgressApi(id, signal);
          if (genAtStart !== sessionGenRef.current) {
            return { stopPolling: true };
          }
          if (prog.status !== "QUEUED" && prog.status !== "GENERATING") {
            // 터미널 전환 시 progress 페이지 폴링 effect가 isRunning=false로 정리되며 signal을 abort할 수 있어
            // 상태 갱신 전에 독립 요청으로 최종 versions(videoUrl/cues/thumbnailUrl)를 원자 반영합니다 (v2.25).
            // 로그아웃/세션 전환 시 사적 상태 재삽입을 막기 위해 sessionGenRef 세대 토큰을 재확인합니다.
            const full = await getRequestApi(id).catch(() => null);
            if (genAtStart !== sessionGenRef.current) {
              return { stopPolling: true };
            }
            if (full) {
              upsertRequestInState(full);
            } else {
              setRequests((prev) =>
                prev.map((r) =>
                  r.id === id
                    ? {
                        ...r,
                        status: prog.status,
                        totalCostUsd: prog.totalCostUsd,
                        currentVersion: prog.currentVersion ?? r.currentVersion,
                        steps: prog.steps,
                        updatedAt: prog.updatedAt ?? r.updatedAt,
                      }
                    : r,
                ),
              );
            }
            invalidateServerFreshness();
            void refreshDashboardSummary();
            void refreshNotifications();
            return { stopPolling: true };
          }
          setRequests((prev) => {
            const target = prev.find((r) => r.id === id);
            if (!target) return prev;
            const nextVersion = prog.currentVersion ?? target.currentVersion;
            const nextUpdatedAt = prog.updatedAt ?? target.updatedAt;
            const stepsUnchanged =
              target.steps.length === prog.steps.length &&
              target.steps.every((st, idx) => {
                const ns = prog.steps[idx];
                return (
                  ns &&
                  st.step === ns.step &&
                  st.status === ns.status &&
                  st.attempts === ns.attempts &&
                  st.durationSec === ns.durationSec &&
                  st.costUsd === ns.costUsd &&
                  st.log === ns.log &&
                  st.error === ns.error &&
                  st.previewText === ns.previewText &&
                  st.audioPreviewUrl === ns.audioPreviewUrl
                );
              });
            // 5초 진행 폴링에서 상태·비용·단계에 실질적 변화가 없으면 이전 배열 참조를 그대로 반환해 전역 리렌더 차단
            if (
              target.status === prog.status &&
              target.totalCostUsd === prog.totalCostUsd &&
              target.currentVersion === nextVersion &&
              target.updatedAt === nextUpdatedAt &&
              stepsUnchanged
            ) {
              return prev;
            }
            return prev.map((r) =>
              r.id === id
                ? {
                    ...r,
                    status: prog.status,
                    totalCostUsd: prog.totalCostUsd,
                    currentVersion: nextVersion,
                    steps: prog.steps,
                    updatedAt: nextUpdatedAt,
                  }
                : r,
            );
          });
          return { stopPolling: false };
        } catch (err) {
          if (err instanceof ApiError) {
            if (err.code === "ABORTED") return { stopPolling: false, status: 499 };
            if (err.status === 401 || err.status === 403 || err.status === 404) {
              return { stopPolling: true, status: err.status };
            }
          }
          return { stopPolling: false, error: true };
        }
      }

      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const runIdx = r.steps.findIndex((s) => s.status === "RUNNING" || s.status === "PENDING");
          if (runIdx === -1) return r;
          const nextIdx = runIdx + 1;
          const targetIdx = nextIdx >= 5 ? 5 : nextIdx;
          const rebuilt = makeSteps(targetIdx, r.durationSec, undefined, r.resolution ?? "720p");
          const mergedSteps = rebuilt.map((st, idx) => {
            const prevStep = r.steps[idx];
            if (!prevStep) return st;
            if (idx <= targetIdx) {
              return { ...st, attempts: Math.max(st.attempts, prevStep.attempts) };
            }
            return { ...st, attempts: prevStep.attempts };
          });
          if (nextIdx >= 5) {
            return {
              ...r,
              status: "REVIEW_PENDING",
              steps: mergedSteps,
              updatedAt: now,
            };
          }
          return {
            ...r,
            status: "GENERATING",
            steps: mergedSteps,
            updatedAt: now,
          };
        }),
      );
      return { stopPolling: false };
    },
    [upsertRequestInState, refreshNotifications, invalidateServerFreshness, refreshDashboardSummary],
  );

  /** 실패(`FAILED`) 상태 작업을 실패 지점부터 수동 재시도 (`retryFailed` 정책 권한 필요) */
  const retryFailedJob = useCallback(
    async (id: number) => {
      if (!hasRolePermission(currentUser?.role, "retryFailed", policy)) {
        showToast("실패 단계 수동 재시도 권한이 없습니다.", { type: "warning" });
        return;
      }

      const target = requests.find((r) => r.id === id);
      if (target && target.status !== "FAILED") {
        showToast("실패 상태인 작업만 재시도할 수 있습니다.", { type: "warning" });
        return;
      }
      const failedStep =
        target?.steps.find((s) => s.status === "FAILED") ??
        target?.steps.find((s) => s.status !== "DONE");
      const isFreeRetryStep =
        failedStep?.step === "TTS" ||
        failedStep?.step === "SUBTITLE" ||
        failedStep?.step === "COMPOSE";
      // 실서버 모드에서는 서버가 원본 잡 유형·기완료 컷 기준 잔여 비용으로 정확 판정; 목업 모드에서만 사전 가드 적용
      if (USE_MOCK_API && target && !isFreeRetryStep && target.totalCostUsd >= policy.costLimitUsd) {
        showToast(
          `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})에 도달해 재시도할 수 없습니다. 시스템 설정에서 상한을 확인해 주세요.`,
          { type: "error" },
        );
        return;
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await retryFailedRequestApi(id);
          if (sessionGenRef.current !== genAtStart) return;
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (sessionGenRef.current !== genAtStart) return;
            if (full) upsertRequestInState(full);
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          showToast("실패한 단계부터 다시 시작했습니다.", { type: "success" });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "실패 단계 재시도에 실패했습니다."), {
            type: "error",
          });
        }
        return;
      }

      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const failedIdx = r.steps.findIndex((s) => s.status === "FAILED");
          const restartAt = failedIdx >= 0 ? failedIdx : 0;
          const rebuilt = makeSteps(restartAt, r.durationSec, undefined, r.resolution ?? "720p");
          const mergedSteps = rebuilt.map((st, idx) => {
            const prevStep = r.steps[idx];
            if (!prevStep) return st;
            if (idx < restartAt) {
              return { ...st, attempts: Math.max(1, prevStep.attempts) };
            }
            if (idx === restartAt) {
              return { ...st, attempts: Math.max(1, prevStep.attempts) + 1 };
            }
            return st;
          });
          return {
            ...r,
            status: "GENERATING",
            steps: mergedSteps,
            updatedAt: now,
          };
        }),
      );
      appendAudit("실패 작업 재시도", `요청 #${id}`);
      showToast("실패한 단계부터 다시 시작했습니다.", { type: "success" });
    },
    [
      currentUser,
      requests,
      policy,
      appendAudit,
      showToast,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /**
   * 검수 대기(`REVIEW_PENDING`) 영상의 자막 문구·스타일·자동 싱크·엔딩카드만 경량 재합성 (추가 비용 $0).
   * 영상 클립과 음성은 재생성하지 않고 FFmpeg 합성 단계만 다시 수행합니다.
   */
  const updateSubtitlesLightweight = useCallback(
    async (
      id: number,
      version: number,
      cues: SubtitleCue[],
      options?: {
        subtitleStyle?: SubtitleStyleCode;
        autoAlignTiming?: boolean;
        includeEndingCard?: boolean;
      },
    ) => {
      if (!hasRolePermission(currentUser?.role, "reviewVideo", policy)) {
        showToast("현재 역할에는 자막 수정 권한이 없습니다.", { type: "warning" });
        return false;
      }
      const target = requests.find((r) => r.id === id);
      if (target && !canViewRequest(target, currentUser, policy)) {
        showToast("이 요청의 자막을 수정할 권한이 없습니다.", { type: "warning" });
        return false;
      }
      if (target && target.status !== "REVIEW_PENDING") {
        showToast("검수 대기 상태에서만 자막을 수정할 수 있습니다.", { type: "warning" });
        return false;
      }

      const normalizedCues = cues.map((c, idx) => ({ ...c, index: idx + 1 }));

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await updateSubtitlesApi(id, version, normalizedCues, options);
          if (sessionGenRef.current !== genAtStart) return false;
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const now = formatKstNow();
            setRequests((prev) =>
              prev.map((r) =>
                r.id === id
                  ? {
                      ...r,
                      subtitleStyle: options?.subtitleStyle ?? r.subtitleStyle,
                      includeEndingCard:
                        typeof options?.includeEndingCard === "boolean"
                          ? options.includeEndingCard
                          : r.includeEndingCard,
                      updatedAt: now,
                      versions: r.versions.map((v) =>
                        v.version === version ? { ...v, cues: normalizedCues } : v,
                      ),
                    }
                  : r,
              ),
            );
          }
          const toastMsg =
            options?.subtitleStyle === "none"
              ? "자막 없는 영상으로 재합성했습니다. (추가 비용 0원)"
              : options?.autoAlignTiming
                ? "음성 발화 구간에 맞춰 자막 싱크를 자동 정렬했습니다. (추가 비용 0원)"
                : "수정된 자막만 다시 입혔습니다. (추가 비용 0원)";
          showToast(toastMsg, { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "자막 재합성에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          return {
            ...r,
            subtitleStyle: options?.subtitleStyle ?? r.subtitleStyle,
            includeEndingCard:
              typeof options?.includeEndingCard === "boolean"
                ? options.includeEndingCard
                : r.includeEndingCard,
            updatedAt: now,
            versions: r.versions.map((v) =>
              v.version === version ? { ...v, cues: normalizedCues } : v,
            ),
          };
        }),
      );
      appendAudit("자막 무료 재합성", target?.title ?? `#${id}`);
      showToast(
        options?.subtitleStyle === "none"
          ? "자막 없는 영상으로 반영했습니다. (추가 비용 0원)"
          : options?.autoAlignTiming
            ? "음성 발화 구간에 맞춰 자막 싱크를 자동 정렬했습니다. (추가 비용 0원)"
            : "수정된 자막만 다시 입혔습니다. (추가 비용 0원)",
        { type: "success" },
      );
      return true;
    },
    [currentUser, policy, requests, appendAudit, showToast, upsertRequestInState],
  );

  /**
   * 검수 대기(`REVIEW_PENDING`) 영상 승인(`PUBLISH_PENDING`) 또는 수정 요청·반려(`REJECTED`).
   * 이해충돌 방지를 위해 관리자가 아닌 일반 사용자(검수자 포함)의 본인 작성 영상 직접 승인은 차단합니다.
   */
  const submitReview = useCallback(
    async (
      id: number,
      decision: "APPROVED" | "REJECTED",
      reasonCode?: RejectReasonCode,
      comment = "",
    ) => {
      if (!currentUser || !hasRolePermission(currentUser.role, "reviewVideo", policy)) {
        showToast("현재 역할에는 검수 승인·반려 권한이 없습니다.", { type: "warning" });
        return false;
      }
      const target = requests.find((r) => r.id === id);
      if (target && !canViewRequest(target, currentUser, policy)) {
        showToast("이 요청을 검수할 권한이 없습니다.", { type: "warning" });
        return false;
      }
      if (
        decision === "APPROVED" &&
        currentUser.role !== "ADMIN" &&
        target &&
        target.requesterId === currentUser.id
      ) {
        showToast("본인이 작성한 영상은 직접 승인할 수 없습니다. 다른 검수자 또는 관리자에게 요청해 주세요.", {
          type: "warning",
        });
        return false;
      }
      if (target && target.status !== "REVIEW_PENDING") {
        showToast("검수 대기 상태의 영상만 처리할 수 있습니다.", { type: "warning" });
        return false;
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await submitReviewApi(id, { decision, reasonCode, comment });
          if (sessionGenRef.current !== genAtStart) return false;
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (sessionGenRef.current !== genAtStart) return false;
            if (full) upsertRequestInState(full);
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          showToast(
            decision === "APPROVED"
              ? "검수를 승인했습니다. 배포 대기 목록으로 전달했습니다."
              : "수정 요청을 보냈습니다. 요청자가 수정 후 다시 제출합니다.",
            { type: decision === "APPROVED" ? "success" : "warning" },
          );
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "검수 처리에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const nextStatus: RequestStatus = decision === "APPROVED" ? "PUBLISH_PENDING" : "REJECTED";
          return {
            ...r,
            status: nextStatus,
            updatedAt: now,
            reviews: [
              {
                id: `rev-${nextUniqueId()}`,
                version: r.currentVersion,
                reviewerName: currentUser.name,
                decision,
                reasonCode,
                comment: comment || (decision === "APPROVED" ? "검수 승인 완료" : "수정 요청"),
                createdAt: now,
              },
              ...r.reviews,
            ],
          };
        }),
      );
      appendAudit(
        decision === "APPROVED" ? "영상 검수 승인" : "영상 수정 요청(반려)",
        target?.title ?? `#${id}`,
      );
      showToast(
        decision === "APPROVED"
          ? "검수를 승인했습니다. 배포 대기 목록으로 전달했습니다."
          : "수정 요청을 보냈습니다. 요청자가 수정 후 다시 제출합니다.",
        { type: decision === "APPROVED" ? "success" : "warning" },
      );
      return true;
    },
    [
      requests,
      policy,
      currentUser,
      appendAudit,
      showToast,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /**
   * 검수 대기(`REVIEW_PENDING`) 영상의 특정 단계(`SCRIPT`/`TTS`/`CLIPS`/`SUBTITLE`)만 부분 재생성 요청.
   * - `CLIPS` 대상은 선택한 컷 번호(`sceneNos`)와 컷별 수정 프롬프트(`cutPrompts`) 및 주인공 유지 옵션을 정제해 전달합니다.
   * - Mock 모드에서는 정수 센트 단위 계산으로 부동소수 오차를 차단하며, 무료 자막 재합성(`SUBTITLE`)은 예산 상한 도달 시에도 허용합니다.
   */
  const requestPartialRegen = useCallback(
    async (
      id: number,
      target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE",
      comment: string,
      sceneNos?: number[],
      cutPrompts?: Record<number, string>,
      revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean },
    ) => {
      if (!currentUser || !hasRolePermission(currentUser.role, "reviewVideo", policy)) {
        const msg = "현재 역할에는 부분 재생성을 요청할 권한이 없습니다.";
        showToast(msg, { type: "warning" });
        return { ok: false, error: msg };
      }

      const req = requests.find((r) => r.id === id);
      if (req && !canViewRequest(req, currentUser, policy)) {
        const msg = "이 요청의 부분 재생성을 실행할 권한이 없습니다.";
        showToast(msg, { type: "warning" });
        return { ok: false, error: msg };
      }
      if (req && req.status !== "REVIEW_PENDING") {
        const msg = "검수 대기 상태에서만 부분 재생성을 요청할 수 있습니다.";
        showToast(msg, { type: "warning" });
        return { ok: false, error: msg };
      }

      const cleanSceneNos =
        sceneNos && sceneNos.length > 0 ? Array.from(new Set(sceneNos)).sort((a, b) => a - b) : undefined;
      const cleanCutPrompts: Record<number, string> | undefined =
        cutPrompts && Object.keys(cutPrompts).length > 0
          ? Object.fromEntries(
              Object.entries(cutPrompts)
                .map(([k, v]) => [Number(k), v.trim()] as const)
                .filter(([k, v]) => Number.isInteger(k) && k >= 1 && v.length > 0),
            )
          : undefined;
      const effectiveCutPrompts =
        cleanCutPrompts && Object.keys(cleanCutPrompts).length > 0 ? cleanCutPrompts : undefined;

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await requestPartialRegenApi(id, {
            target,
            sceneNos: cleanSceneNos,
            resolution: req?.resolution ?? "720p",
            comment,
            cutPrompts: effectiveCutPrompts,
            revisionPrompt: revisionOptions?.revisionPrompt?.trim() || undefined,
            keepProtagonist: revisionOptions?.keepProtagonist,
          });
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (sessionGenRef.current !== genAtStart) {
              return { ok: false, error: "세션이 변경되었습니다." };
            }
            if (full) upsertRequestInState(full);
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          const targetKo =
            target === "CLIPS" && cleanSceneNos
              ? `선택한 ${cleanSceneNos.map((n) => `${n}컷`).join("·")}`
              : (PIPELINE_STEPS.find((p) => p.key === target)?.short ?? target);
          showToast(`${targetKo} 단계부터 다시 제작을 시작했습니다.`, { type: "success" });
          return { ok: true };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          const msg = extractErrorMessage(err, "부분 재생성 요청에 실패했습니다.");
          showToast(msg, { type: "error" });
          return { ok: false, error: msg };
        }
      }

      if (!req) return { ok: false, error: "요청을 찾을 수 없습니다." };

      const startMap: Record<typeof target, number> = {
        SCRIPT: 0,
        TTS: 1,
        CLIPS: 2,
        SUBTITLE: 3,
      };
      const resCode: VideoResolution = req.resolution ?? "720p";
      const fullVideoCost = calcVideoClipsCostUsd(req.durationSec, resCode);
      const regenDurationSec =
        target === "CLIPS" && cleanSceneNos
          ? cleanSceneNos.length * VIDEO_CUT_SEC
          : req.durationSec;
      const clipRegenCost = calcVideoClipsCostUsd(regenDurationSec, resCode);

      const addCost =
        target === "SCRIPT"
          ? +(fullVideoCost + 0.01).toFixed(2)
          : target === "CLIPS"
            ? clipRegenCost
            : 0;

      // 추가 비용이 0원인 무료 자막 재합성(SUBTITLE)은 비용 상한 초과 상태에서도 허용 (정수 센트 단위 비교로 부동소수 오차 차단)
      const totalCents = Math.round(req.totalCostUsd * 100);
      const addCents = Math.round(addCost * 100);
      const limitCents = Math.round(policy.costLimitUsd * 100);
      if (addCents > 0 && totalCents + addCents > limitCents) {
        const msg = `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})을 초과해 실행할 수 없습니다.`;
        showToast(msg, { type: "error" });
        return { ok: false, error: msg };
      }

      const thisMonthPrefix = getCurrentKstMonthStr();
      const currentMonthSpent = requests
        .filter((r) => (r.createdAt || r.updatedAt || "").startsWith(thisMonthPrefix))
        .reduce((acc, r) => acc + r.totalCostUsd, 0);
      if (
        addCents > 0 &&
        Math.round(currentMonthSpent * 100) + addCents > Math.round(policy.monthlyBudgetUsd * 100)
      ) {
        const msg = `월 전체 AI 예산($${policy.monthlyBudgetUsd.toFixed(2)})을 초과해 실행할 수 없습니다.`;
        showToast(msg, { type: "error" });
        return { ok: false, error: msg };
      }

      const now = formatKstNow();
      const targetKo =
        target === "CLIPS" && cleanSceneNos
          ? `${cleanSceneNos.map((n) => `${n}컷`).join("·")} (${regenDurationSec}초)`
          : (PIPELINE_STEPS.find((p) => p.key === target)?.short ?? target);
      const latestCues = req.versions[req.versions.length - 1]?.cues ?? [];
      const nextVer = req.currentVersion + 1;

      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          return {
            ...r,
            status: "GENERATING",
            currentVersion: nextVer,
            totalCostUsd: +(r.totalCostUsd + addCost).toFixed(2),
            steps: makeSteps(startMap[target], r.durationSec, undefined, resCode),
            versions: [
              ...r.versions,
              {
                version: nextVer,
                createdAt: now,
                videoUrl: null,
                resolution: resCode,
                cues: latestCues.map((c, idx) => ({ ...c, index: idx + 1 })),
                note: `${targetKo} 부분 재생성`,
              },
            ],
            updatedAt: now,
            reviews: [
              {
                id: `rev-${nextUniqueId()}`,
                version: r.currentVersion,
                reviewerName: currentUser.name,
                decision: "PARTIAL_REGEN",
                comment: `[${targetKo} 재생성] ${comment || "부분 재생성 요청"}`,
                createdAt: now,
              },
              ...r.reviews,
            ],
          };
        }),
      );
      appendAudit(`부분 재생성(${targetKo})`, req.title);
      showToast(`${targetKo} 단계를 다시 제작해 v${nextVer}로 합치고 있습니다.`, { type: "success" });
      return { ok: true };
    },
    [
      requests,
      policy,
      currentUser,
      appendAudit,
      showToast,
      upsertRequestInState,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /** 완성 영상 버전의 다운로드용 단기 서명 URL 발급 (실서버: 백엔드 서명 URL 조회 / Mock: `null` 반환) */
  const resolveVideoDownloadUrl: AppStoreValue["resolveVideoDownloadUrl"] = useCallback(
    async (id, version) => {
      if (!USE_MOCK_API) {
        try {
          const res = await getVideoDownloadUrlApi(id, version);
          return { ok: true, downloadUrl: res.downloadUrl, filename: res.filename };
        } catch (err) {
          return {
            ok: false,
            error: extractErrorMessage(err, "영상 다운로드 링크를 발급받지 못했습니다."),
          };
        }
      }
      return { ok: true, downloadUrl: null };
    },
    [],
  );

  // ============================================================================
  // 12. 자동 생성 트리거 관리 (관리자 전용)
  // ============================================================================

  /** 입시 일정 연동 자동 생성 규칙의 활성/비활성 토글 */
  const toggleTrigger = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 자동 생성 규칙을 변경할 수 있습니다.", { type: "warning" });
        return;
      }
      const target = triggers.find((t) => t.id === id);
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await toggleTriggerApi(id, !(target?.active ?? false));
          if (sessionGenRef.current !== genAtStart) return;
          setTriggers((prev) => prev.map((t) => (t.id === id ? updated : t)));
          void refreshAuditLogs();
          showToast("자동 생성 규칙 상태를 변경했습니다.", { type: "success" });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "규칙 상태 변경에 실패했습니다."), { type: "error" });
        }
        return;
      }

      setTriggers((prev) => prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t)));
      if (target) {
        appendAudit(target.active ? "자동 생성 규칙 비활성화" : "자동 생성 규칙 활성화", target.name);
      }
      showToast("자동 생성 규칙 상태를 변경했습니다.", { type: "success" });
    },
    [currentUser, triggers, refreshAuditLogs, appendAudit, showToast],
  );

  /** 신규 D-day 자동 생성 규칙 등록 */
  const addTrigger = useCallback(
    async (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 자동 생성 규칙을 추가할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const created = await createTriggerApi(t);
          if (sessionGenRef.current !== genAtStart) return false;
          setTriggers((prev) => [created, ...prev]);
          void refreshAuditLogs();
          showToast("자동 생성 규칙을 추가했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "자동 생성 규칙 등록에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setTriggers((prev) => [
        { ...t, id: nextUniqueId(prev.map((x) => x.id)), lastTriggeredAt: null },
        ...prev,
      ]);
      appendAudit("자동 생성 규칙 등록", t.name);
      showToast("자동 생성 규칙을 추가했습니다.", { type: "success" });
      return true;
    },
    [currentUser, refreshAuditLogs, appendAudit, showToast],
  );

  /** 기존 자동 생성 규칙 설정(연결 일정·D-day 오프셋·길이·음성 등) 수정 */
  const updateTrigger = useCallback(
    async (id: number, patch: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 자동 생성 규칙을 수정할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await updateTriggerApi(id, patch);
          if (sessionGenRef.current !== genAtStart) return false;
          setTriggers((prev) => prev.map((t) => (t.id === id ? updated : t)));
          void refreshAuditLogs();
          showToast("자동 생성 규칙을 수정했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "자동 생성 규칙 수정에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setTriggers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      appendAudit("자동 생성 규칙 수정", patch.name);
      showToast("자동 생성 규칙을 수정했습니다.", { type: "success" });
      return true;
    },
    [currentUser, refreshAuditLogs, appendAudit, showToast],
  );

  /** 자동 생성 규칙 삭제 (Mock 모드에서는 '되돌리기' Undo 복원 지원) */
  const deleteTrigger = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 자동 생성 규칙을 삭제할 수 있습니다.", { type: "warning" });
        return;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await deleteTriggerApi(id);
          if (sessionGenRef.current !== genAtStart) return;
          setTriggers((prev) => prev.filter((t) => t.id !== id));
          void refreshAuditLogs();
          showToast("자동 생성 규칙을 삭제했습니다.", { type: "success" });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "자동 생성 규칙 삭제에 실패했습니다."), {
            type: "error",
          });
        }
        return;
      }

      const target = triggers.find((t) => t.id === id);
      if (!target) return;
      setTriggers((prev) => prev.filter((t) => t.id !== id));
      appendAudit("자동 생성 규칙 삭제", target.name);
      showToast("자동 생성 규칙을 삭제했습니다.", {
        type: "success",
        label: "되돌리기",
        onUndo: () => {
          setTriggers((prev) => (prev.some((t) => t.id === target.id) ? prev : [target, ...prev]));
          appendAudit("자동 생성 규칙 삭제 복원", target.name);
        },
      });
    },
    [currentUser, triggers, refreshAuditLogs, appendAudit, showToast],
  );

  // ============================================================================
  // 13. 홈페이지 배포 관리 (즉시 배포 · 예약 배포 · 예약 취소 · 공개 게시 내리기)
  // ============================================================================

  /**
   * 검수 승인(`PUBLISH_PENDING`) 영상을 홈페이지 공개 URL로 즉시 배포하거나 미래 KST 시각으로 예약 배포합니다 (관리자 전용).
   * 예약 배포(`SCHEDULED`) 시 현재 KST 시각 이후인지 검증하며, Mock 모드에서는 중복 예약도 차단합니다.
   */
  const publishRequest = useCallback(
    async (requestId: number, mode: "IMMEDIATE" | "SCHEDULED", scheduledAt: string | null) => {
      if (currentUser?.role !== "ADMIN") {
        return { ok: false, error: "관리자만 배포할 수 있습니다." };
      }

      if (mode === "SCHEDULED") {
        if (!scheduledAt) {
          return { ok: false, error: "예약 배포 일시를 선택해 주세요." };
        }
        const nowStr = getNowKstDateTimeLocal().replace("T", " ");
        if (scheduledAt <= nowStr) {
          return { ok: false, error: "예약 배포 일시는 현재 시각 이후로 설정해야 합니다." };
        }
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const created = await createPublicationApi({ requestId, mode, scheduledAt });
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          setPublications((prev) => [created, ...prev]);
          const now = formatKstNow();
          setRequests((prev) =>
            prev.map((r) =>
              r.id === requestId
                ? {
                    ...r,
                    status: mode === "IMMEDIATE" ? "PUBLISHED" : "PUBLISH_SCHEDULED",
                    updatedAt: now,
                  }
                : r,
            ),
          );
          invalidateServerFreshness();
          void refreshDashboardSummary();
          void refreshAuditLogs();
          showToast(
            mode === "IMMEDIATE" ? "홈페이지 게시용 URL을 발행했습니다." : "예약 배포를 등록했습니다.",
            { type: "success" },
          );
          return { ok: true };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          return {
            ok: false,
            error: extractErrorMessage(err, "배포 요청 처리에 실패했습니다."),
          };
        }
      }

      const req = requests.find((r) => r.id === requestId);
      if (!req) return { ok: false, error: "배포 대상 영상을 찾을 수 없습니다." };
      if (req.status !== "PUBLISH_PENDING") {
        return { ok: false, error: "이미 배포 완료되었거나 예약된 영상입니다." };
      }
      const alreadyScheduled = publications.some(
        (p) => p.requestId === requestId && p.status === "SCHEDULED",
      );
      if (alreadyScheduled) {
        return { ok: false, error: "이미 예약 배포가 등록된 영상입니다." };
      }

      const now = formatKstNow();
      const pubId = getNextPublicationId(publications);
      const nextPub: PublicationRecord = {
        id: pubId,
        requestId,
        requestTitle: req.title,
        dept: req.dept,
        channel: "HOMEPAGE",
        mode,
        scheduledAt: mode === "SCHEDULED" ? scheduledAt : null,
        publishedAt: mode === "IMMEDIATE" ? now : null,
        status: mode === "IMMEDIATE" ? "PUBLISHED" : "SCHEDULED",
        externalUrl: buildPublicShareUrl(requestId),
      };
      setPublications((prev) => [nextPub, ...prev]);
      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: mode === "IMMEDIATE" ? "PUBLISHED" : "PUBLISH_SCHEDULED",
                updatedAt: now,
              }
            : r,
        ),
      );
      appendAudit(mode === "IMMEDIATE" ? "홈페이지 즉시 배포" : "홈페이지 예약 배포", req.title);
      showToast(
        mode === "IMMEDIATE" ? "홈페이지 게시용 URL을 발행했습니다." : "예약 배포를 등록했습니다.",
        { type: "success" },
      );
      return { ok: true };
    },
    [
      currentUser,
      requests,
      publications,
      refreshAuditLogs,
      appendAudit,
      showToast,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /** 예약 배포(`SCHEDULED`) 취소 및 연결 요청 상태를 `PUBLISH_PENDING`으로 복귀 (Mock 모드 Undo 지원) */
  const cancelPublication = useCallback(
    async (pubId: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 예약 배포를 취소할 수 있습니다.", { type: "warning" });
        return;
      }
      const target = publications.find((p) => p.id === pubId);

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await cancelPublicationApi(pubId);
          if (sessionGenRef.current !== genAtStart) return;
          const now = formatKstNow();
          setPublications((prev) =>
            prev.map((p) => (p.id === pubId ? (updated ?? { ...p, status: "CANCELED" }) : p)),
          );
          const reqId = updated?.requestId ?? target?.requestId;
          if (reqId) {
            setRequests((prev) =>
              prev.map((r) =>
                r.id === reqId && r.status === "PUBLISH_SCHEDULED"
                  ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
                  : r,
              ),
            );
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          void refreshAuditLogs();
          showToast("예약 배포를 취소했습니다. 다시 배포 대기 목록에서 설정할 수 있습니다.", {
            type: "success",
          });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "예약 배포 취소에 실패했습니다."), { type: "error" });
        }
        return;
      }

      if (!target) return;
      const pubSnapshot = { ...target };
      const reqSnapshot = requests.find((r) => r.id === target.requestId);
      const now = formatKstNow();

      setPublications((prev) =>
        prev.map((p) => (p.id === pubId ? { ...p, status: "CANCELED" } : p)),
      );
      setRequests((prev) =>
        prev.map((r) =>
          r.id === target.requestId && r.status === "PUBLISH_SCHEDULED"
            ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
            : r,
        ),
      );
      appendAudit("예약 배포 취소", target.requestTitle);
      showToast("예약 배포를 취소했습니다. 다시 배포 대기 목록에서 설정할 수 있습니다.", {
        type: "default",
        label: "되돌리기",
        onUndo: () => {
          setPublications((prev) => prev.map((p) => (p.id === pubId ? pubSnapshot : p)));
          if (reqSnapshot) {
            setRequests((prev) =>
              prev.map((r) => (r.id === reqSnapshot.id ? reqSnapshot : r)),
            );
          }
          appendAudit("예약 배포 취소 복원", target.requestTitle);
        },
      });
    },
    [
      currentUser,
      publications,
      requests,
      refreshAuditLogs,
      appendAudit,
      showToast,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  /**
   * 이미 공개된(`PUBLISHED`) 영상의 홈페이지 게시를 내리고 `PUBLISH_PENDING`으로 되돌립니다 (관리자 전용).
   * 실서버에서는 게시 내리기 시 백엔드가 `mediaTokenVersion`을 회전시켜 기존 서명 미디어 URL을 즉시 403 무효화하므로,
   * 포털 내부 미리보기가 깨지지 않도록 `refreshRequest(reqId)`로 새 서명 URL을 즉시 재동기화합니다.
   */
  const unpublishPublication = useCallback(
    async (pubId: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 공개 게시를 내릴 수 있습니다.", { type: "warning" });
        return;
      }
      const target = publications.find((p) => p.id === pubId);

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await unpublishPublicationApi(pubId);
          if (sessionGenRef.current !== genAtStart) return;
          const now = formatKstNow();
          setPublications((prev) =>
            prev.map((p) => (p.id === pubId ? (updated ?? { ...p, status: "CANCELED" }) : p)),
          );
          const reqId = updated?.requestId ?? target?.requestId;
          if (reqId) {
            setRequests((prev) =>
              prev.map((r) =>
                r.id === reqId && r.status === "PUBLISHED"
                  ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
                  : r,
              ),
            );
            // 게시 내리기 시 백엔드가 mediaTokenVersion을 회전시켜 기존 서명 URL이 403 무효화되므로 즉시 새 서명 URL로 동기화
            void refreshRequest(reqId);
          }
          invalidateServerFreshness();
          void refreshDashboardSummary();
          void refreshAuditLogs();
          showToast("홈페이지 공개 게시를 내렸습니다. 필요 시 배포 대기에서 다시 게시할 수 있습니다.", {
            type: "success",
          });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "공개 게시 내리기에 실패했습니다."), { type: "error" });
        }
        return;
      }

      if (!target || target.status !== "PUBLISHED") return;
      const now = formatKstNow();
      setPublications((prev) =>
        prev.map((p) => (p.id === pubId ? { ...p, status: "CANCELED" } : p)),
      );
      setRequests((prev) =>
        prev.map((r) =>
          r.id === target.requestId && r.status === "PUBLISHED"
            ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
            : r,
        ),
      );
      appendAudit("배포 게시 내리기", target.requestTitle);
      showToast("홈페이지 공개 게시를 내렸습니다.", { type: "success" });
    },
    [
      currentUser,
      publications,
      refreshRequest,
      refreshAuditLogs,
      appendAudit,
      showToast,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  // ============================================================================
  // 14. 알림 관리 (낙관적 읽음 처리 및 실패 롤백)
  // ============================================================================

  /**
   * 단건 알림 읽음 처리 (낙관적 UI 업데이트).
   * `notifMutationGenRef`·`notifInFlightRef`를 올려 진행 중 도착한 백그라운드 목록 조회가
   * 방금 읽은 알림을 다시 '안 읽음'으로 덮어쓰는 경쟁 조건을 차단하며, API 실패 시 동일 세션에 한해 원복합니다.
   */
  const markNotificationRead = useCallback(
    async (id: number) => {
      const gen = sessionGenRef.current;
      notifMutationGenRef.current += 1;
      const wasUnread = notifications.some((n) => n.id === id && !n.read);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      if (!USE_MOCK_API) {
        notifInFlightRef.current += 1;
        try {
          await markNotificationReadApi(id);
        } catch {
          if (sessionGenRef.current === gen && wasUnread) {
            notifMutationGenRef.current += 1;
            setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: false } : n)));
          }
        } finally {
          notifInFlightRef.current = Math.max(0, notifInFlightRef.current - 1);
        }
      }
    },
    [notifications],
  );

  /** 전체 알림 일괄 읽음 처리 (낙관적 UI 업데이트 + 실서버 실패 시 미읽음 상태였던 항목만 선택 롤백) */
  const markAllNotificationsRead = useCallback(async () => {
    const gen = sessionGenRef.current;
    notifMutationGenRef.current += 1;
    const unreadIds = new Set(notifications.filter((n) => !n.read).map((n) => n.id));
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (!USE_MOCK_API) {
      notifInFlightRef.current += 1;
      try {
        await markAllNotificationsReadApi();
      } catch {
        if (sessionGenRef.current === gen) {
          notifMutationGenRef.current += 1;
          setNotifications((prev) =>
            prev.map((n) => (unreadIds.has(n.id) ? { ...n, read: false } : n)),
          );
          showToast("알림 읽음 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", { type: "error" });
        }
      } finally {
        notifInFlightRef.current = Math.max(0, notifInFlightRef.current - 1);
      }
    }
  }, [notifications, showToast]);

  // ============================================================================
  // 15. 관리자 운영 기능 (사용자 · 입시 일정 · 시나리오 프리셋 · 운영 정책)
  // ============================================================================

  /** 신규 사용자 계정 등록 (임시 비밀번호는 전역 상태에 남기지 않고 1회용으로 호출 화면에만 반환) */
  const addUser = useCallback(
    async (u: { name: string; dept: string; email: string; role: UserRole }) => {
      if (currentUser?.role !== "ADMIN") {
        return { ok: false, error: "관리자만 사용자를 등록할 수 있습니다." };
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const created = await createUserApi({
            name: u.name.trim(),
            dept: u.dept,
            email: u.email.trim().toLowerCase(),
            role: u.role,
          });
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          // 임시 비밀번호는 목록 상태에 남기지 않고 호출한 화면에만 한 번 전달
          const { tempPassword, ...summary } = created;
          setUsers((prev) => [...prev, summary]);
          void refreshAuditLogs();
          showToast("사용자를 등록했습니다. 임시 비밀번호를 담당자에게 안내해 주세요.", {
            type: "success",
          });
          return { ok: true, tempPassword };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          return {
            ok: false,
            error: extractErrorMessage(err, "사용자 추가에 실패했습니다."),
          };
        }
      }

      const normEmail = u.email.trim().toLowerCase();
      if (!/^[a-z0-9._%+-]+@cnsu\.ac\.kr$/.test(normEmail)) {
        return {
          ok: false,
          error: "충남도립대학교 교내 이메일(@cnsu.ac.kr) 형식만 등록할 수 있습니다.",
        };
      }
      if (users.some((existing) => existing.email.toLowerCase() === normEmail)) {
        return { ok: false, error: "이미 등록된 이메일 주소입니다." };
      }
      setUsers((prev) => [
        ...prev,
        {
          ...u,
          email: normEmail,
          id: nextUniqueId(prev.map((x) => x.id)),
          status: "ACTIVE",
          failedLoginCount: 0,
          lastLoginAt: "-",
          mustChangePassword: true,
        },
      ]);
      setPasswordHashes((prev) => ({
        ...prev,
        [normEmail]: hashLocalCredential(normEmail, "cnsu2027!"),
      }));
      appendAudit("사용자 추가", `${u.name} (${normEmail})`);
      showToast("사용자를 등록했습니다. 임시 비밀번호를 담당자에게 안내해 주세요.", { type: "success" });
      return { ok: true, tempPassword: "cnsu2027!" };
    },
    [currentUser, users, refreshAuditLogs, appendAudit, showToast],
  );

  /** 사용자 이름·부서·역할 수정 (본인 역할 변경 및 마지막 활성 관리자의 권한 강등은 차단) */
  const updateUser = useCallback(
    async (id: number, patch: { name: string; dept: string; role: UserRole }) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 사용자 정보를 수정할 수 있습니다.", { type: "warning" });
        return false;
      }
      const target = users.find((u) => u.id === id);
      if (target) {
        if (currentUser.id === id && patch.role !== target.role) {
          showToast("본인 계정의 역할은 변경할 수 없습니다.", { type: "warning" });
          return false;
        }
        const activeAdmins = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE");
        if (
          target.role === "ADMIN" &&
          target.status === "ACTIVE" &&
          patch.role !== "ADMIN" &&
          activeAdmins.length <= 1
        ) {
          showToast("최소 1명의 활성 관리자가 필요합니다.", { type: "warning" });
          return false;
        }
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await updateUserApi(id, patch);
          if (sessionGenRef.current !== genAtStart) return false;
          setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
          if (currentUser.id === id) setCurrentUser(updated);
          void refreshAuditLogs();
          showToast("사용자 정보를 수정했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "사용자 정보 수정에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));
      if (currentUser.id === id) {
        setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev));
      }
      appendAudit("사용자 정보 수정", `${patch.name} (${patch.dept})`);
      showToast("사용자 정보를 수정했습니다.", { type: "success" });
      return true;
    },
    [currentUser, users, refreshAuditLogs, appendAudit, showToast],
  );

  /** 5회 로그인 실패로 잠긴(`LOCKED`) 사용자 계정을 활성화하고 실패 횟수를 0으로 초기화 */
  const unlockUser = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 계정 잠금을 해제할 수 있습니다.", { type: "warning" });
        return;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await unlockUserApi(id);
          if (sessionGenRef.current !== genAtStart) return;
          setUsers((prev) =>
            prev.map((u) =>
              u.id === id ? (updated ?? { ...u, status: "ACTIVE", failedLoginCount: 0 }) : u,
            ),
          );
          void refreshAuditLogs();
          showToast("계정 잠금을 해제했습니다.", { type: "success" });
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "계정 잠금 해제에 실패했습니다."), { type: "error" });
        }
        return;
      }

      const target = users.find((u) => u.id === id);
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: "ACTIVE", failedLoginCount: 0 } : u)),
      );
      appendAudit("계정 잠금 해제", target?.email ?? String(id));
      showToast("계정 잠금을 해제했습니다.", { type: "success" });
    },
    [currentUser, users, refreshAuditLogs, appendAudit, showToast],
  );

  /** 타 사용자 임시 비밀번호 재발급 (본인 계정은 상단 비밀번호 변경 사용; 잠금 계정은 동시 해제 및 변경 강제 설정) */
  const resetUserPassword = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 임시 비밀번호를 발급할 수 있습니다.", { type: "warning" });
        return null;
      }
      if (currentUser.id === id) {
        showToast("본인 계정은 상단 '비밀번호 변경' 메뉴를 이용해 주세요.", { type: "warning" });
        return null;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const res = await resetUserPasswordApi(id);
          if (sessionGenRef.current !== genAtStart) return null;
          setUsers((prev) =>
            prev.map((u) =>
              u.id === id
                ? {
                    ...u,
                    failedLoginCount: 0,
                    mustChangePassword: true,
                    status: u.status === "LOCKED" ? "ACTIVE" : u.status,
                  }
                : u,
            ),
          );
          void refreshAuditLogs();
          return res;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return null;
          showToast(extractErrorMessage(err, "임시 비밀번호 발급에 실패했습니다."), {
            type: "error",
          });
          return null;
        }
      }

      const target = users.find((u) => u.id === id);
      if (!target) return null;
      if (target.status === "INACTIVE") {
        showToast("비활성화된 계정은 먼저 활성화한 뒤 임시 비밀번호를 발급해 주세요.", {
          type: "warning",
        });
        return null;
      }
      const rand = Math.floor(1000 + Math.random() * 9000);
      const tempPassword = `Cnsu!${rand}`;
      const normEmail = target.email.toLowerCase();
      setPasswordHashes((prev) => ({
        ...prev,
        [normEmail]: hashLocalCredential(normEmail, tempPassword),
      }));
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? {
                ...u,
                failedLoginCount: 0,
                mustChangePassword: true,
                status: u.status === "LOCKED" ? "ACTIVE" : u.status,
              }
            : u,
        ),
      );
      appendAudit("임시 비밀번호 발급", target.email);
      return { tempPassword, name: target.name, email: target.email };
    },
    [currentUser, users, refreshAuditLogs, appendAudit, showToast],
  );

  /** 사용자 계정 활성/비활성 전환 (본인 계정 비활성화 및 마지막 활성 관리자 비활성화 차단) */
  const toggleUserActive = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 계정 상태를 변경할 수 있습니다.", { type: "warning" });
        return;
      }
      const target = users.find((u) => u.id === id);
      // ACTIVE뿐만 아니라 LOCKED(잠긴) 계정도 '계정 비활성화' 실행 시 즉시 INACTIVE로 전환해야 한다
      const nextStatus = target?.status === "INACTIVE" ? "ACTIVE" : "INACTIVE";
      if (target && nextStatus === "INACTIVE") {
        if (currentUser.id === id) {
          showToast("본인 계정은 비활성화할 수 없습니다.", { type: "warning" });
          return;
        }
        const activeAdmins = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE");
        if (target.role === "ADMIN" && target.status === "ACTIVE" && activeAdmins.length <= 1) {
          showToast("최소 1명의 활성 관리자가 필요합니다.", { type: "warning" });
          return;
        }
      }

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await toggleUserStatusApi(id, nextStatus);
          if (sessionGenRef.current !== genAtStart) return;
          setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
          void refreshAuditLogs();
          showToast(
            nextStatus === "INACTIVE" ? "계정을 비활성화했습니다." : "계정을 활성화했습니다.",
            { type: nextStatus === "INACTIVE" ? "warning" : "success" },
          );
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return;
          showToast(extractErrorMessage(err, "계정 상태 변경에 실패했습니다."), { type: "error" });
        }
        return;
      }

      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, status: nextStatus } : u)));
      appendAudit(
        nextStatus === "INACTIVE" ? "계정 비활성화" : "계정 활성화",
        target?.email ?? String(id),
      );
      showToast(
        nextStatus === "INACTIVE" ? "계정을 비활성화했습니다." : "계정을 활성화했습니다.",
        { type: nextStatus === "INACTIVE" ? "warning" : "success" },
      );
    },
    [currentUser, users, refreshAuditLogs, appendAudit, showToast],
  );

  /** 신규 입시 일정 등록 */
  const addSchedule = useCallback(
    async (name: string, baseDate: string) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 입시 일정을 등록할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const created = await createScheduleApi({ name, baseDate });
          if (sessionGenRef.current !== genAtStart) return false;
          setSchedules((prev) => [...prev, created]);
          void refreshAuditLogs();
          showToast("입시 일정을 등록했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "입시 일정 등록에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setSchedules((prev) => [
        ...prev,
        { id: nextUniqueId(prev.map((s) => s.id)), name, baseDate },
      ]);
      appendAudit("입시 일정 등록", `${name} (${baseDate})`);
      showToast("입시 일정을 등록했습니다.", { type: "success" });
      return true;
    },
    [currentUser, refreshAuditLogs, appendAudit, showToast],
  );

  /** 입시 일정 명칭·기준일 수정 */
  const updateSchedule = useCallback(
    async (id: number, name: string, baseDate: string) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 입시 일정을 수정할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await updateScheduleApi(id, { name, baseDate });
          if (sessionGenRef.current !== genAtStart) return false;
          setSchedules((prev) => prev.map((s) => (s.id === id ? updated : s)));
          void refreshAuditLogs();
          showToast("입시 일정을 수정했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "입시 일정 수정에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, name, baseDate } : s)));
      appendAudit("입시 일정 수정", `${name} (${baseDate})`);
      showToast("입시 일정을 수정했습니다.", { type: "success" });
      return true;
    },
    [currentUser, refreshAuditLogs, appendAudit, showToast],
  );

  /** 입시 일정 삭제 (연결된 자동 생성 규칙이 1건이라도 존재하면 참조 무결성 보호를 위해 삭제 차단) */
  const deleteSchedule = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        const msg = "관리자만 입시 일정을 삭제할 수 있습니다.";
        showToast(msg, { type: "warning" });
        return { ok: false, error: msg };
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await deleteScheduleApi(id);
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          setSchedules((prev) => prev.filter((s) => s.id !== id));
          void refreshAuditLogs();
          showToast("입시 일정을 삭제했습니다.", { type: "success" });
          return { ok: true };
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) {
            return { ok: false, error: "세션이 변경되었습니다." };
          }
          const msg = extractErrorMessage(err, "입시 일정 삭제에 실패했습니다.");
          showToast(msg, { type: "warning" });
          return { ok: false, error: msg };
        }
      }

      const linkedAll = triggers.filter((t) => t.scheduleId === id);
      if (linkedAll.length > 0) {
        const msg = `이 일정에 연결된 자동 생성 규칙이 ${linkedAll.length}건(활성/비활성 포함) 있어 삭제할 수 없습니다. 먼저 규칙을 수정하거나 삭제해 주세요.`;
        showToast(msg, { type: "warning" });
        return { ok: false, error: msg };
      }
      const target = schedules.find((s) => s.id === id);
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      appendAudit("입시 일정 삭제", target?.name ?? String(id));
      showToast("입시 일정을 삭제했습니다.", { type: "success" });
      return { ok: true };
    },
    [currentUser, triggers, schedules, refreshAuditLogs, appendAudit, showToast],
  );

  /** 스튜디오 빠른 시작용 시나리오 프리셋 등록 (`sortOrder` → `id` 순 정렬 유지) */
  const addScenarioPreset = useCallback(
    async (payload: ScenarioPresetPayload) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 시나리오 프리셋을 등록할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const created = await createScenarioPresetApi(payload);
          if (sessionGenRef.current !== genAtStart) return false;
          setScenarioPresets((prev) =>
            [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
          );
          void refreshAuditLogs();
          showToast(`‘${created.label}’ 시나리오 프리셋을 등록했습니다.`, { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "시나리오 프리셋 등록에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      const created: ScenarioPreset = {
        id: nextUniqueId(scenarioPresets.map((p) => p.id)),
        code: `custom-${Date.now()}`,
        ...payload,
        updatedAt: formatKstNow(),
      };
      setScenarioPresets((prev) =>
        [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
      );
      appendAudit("시나리오 프리셋 등록", `${payload.label} (${payload.dept} · ${payload.durationSec}초)`);
      showToast(`‘${payload.label}’ 시나리오 프리셋을 등록했습니다.`, { type: "success" });
      return true;
    },
    [currentUser, scenarioPresets, refreshAuditLogs, appendAudit, showToast],
  );

  /** 시나리오 프리셋 수정 (`sortOrder` → `id` 순 재정렬) */
  const updateScenarioPreset = useCallback(
    async (id: number, payload: ScenarioPresetPayload) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 시나리오 프리셋을 수정할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const updated = await updateScenarioPresetApi(id, payload);
          if (sessionGenRef.current !== genAtStart) return false;
          setScenarioPresets((prev) =>
            prev
              .map((p) => (p.id === id ? updated : p))
              .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
          );
          void refreshAuditLogs();
          showToast(`‘${updated.label}’ 시나리오 프리셋을 저장했습니다.`, { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "시나리오 프리셋 수정에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setScenarioPresets((prev) =>
        prev
          .map((p) => (p.id === id ? { ...p, ...payload, updatedAt: formatKstNow() } : p))
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
      );
      appendAudit("시나리오 프리셋 수정", `${payload.label} (${payload.dept} · ${payload.durationSec}초)`);
      showToast(`‘${payload.label}’ 시나리오 프리셋을 저장했습니다.`, { type: "success" });
      return true;
    },
    [currentUser, refreshAuditLogs, appendAudit, showToast],
  );

  /** 시나리오 프리셋 삭제 */
  const deleteScenarioPreset = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 시나리오 프리셋을 삭제할 수 있습니다.", { type: "warning" });
        return false;
      }
      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          await deleteScenarioPresetApi(id);
          if (sessionGenRef.current !== genAtStart) return false;
          setScenarioPresets((prev) => prev.filter((p) => p.id !== id));
          void refreshAuditLogs();
          showToast("시나리오 프리셋을 삭제했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "시나리오 프리셋 삭제에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      const target = scenarioPresets.find((p) => p.id === id);
      setScenarioPresets((prev) => prev.filter((p) => p.id !== id));
      appendAudit("시나리오 프리셋 삭제", target?.label ?? String(id));
      showToast("시나리오 프리셋을 삭제했습니다.", { type: "success" });
      return true;
    },
    [currentUser, scenarioPresets, refreshAuditLogs, appendAudit, showToast],
  );

  /**
   * 시스템 운영 정책 저장 (요청당 비용 상한 · 월 AI 예산 · AI 기본법 워터마크 강제 여부 · 역할별 권한 매트릭스).
   * 금액은 소수점 둘째 자리로 반올림하고, `enforceAiWatermark=true`이면 워터마크 표시를 강제로 `true`로 정규화합니다.
   */
  const updatePolicy = useCallback(
    async (next: SystemPolicy) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 운영 정책을 변경할 수 있습니다.", { type: "warning" });
        return false;
      }
      const normalized: SystemPolicy = {
        ...next,
        costLimitUsd: Math.round(next.costLimitUsd * 100) / 100,
        monthlyBudgetUsd: Math.round(next.monthlyBudgetUsd * 100) / 100,
        aiWatermarkEnabled: next.enforceAiWatermark ? true : next.aiWatermarkEnabled,
        aiWatermarkText: next.aiWatermarkText.trim(),
        rolePermissions: sanitizeRolePermissions(next.rolePermissions ?? policy.rolePermissions),
      };

      if (!USE_MOCK_API) {
        const genAtStart = sessionGenRef.current;
        try {
          const saved = await updatePolicyApi(normalized);
          if (sessionGenRef.current !== genAtStart) return false;
          setPolicy(saved);
          invalidateServerFreshness();
          void refreshDashboardSummary();
          void refreshAuditLogs();
          showToast("운영 정책을 저장했습니다.", { type: "success" });
          return true;
        } catch (err) {
          if (sessionGenRef.current !== genAtStart) return false;
          showToast(extractErrorMessage(err, "운영 정책 저장에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setPolicy(normalized);
      appendAudit(
        "운영 정책 저장",
        `상한 $${normalized.costLimitUsd.toFixed(2)} · 월 $${normalized.monthlyBudgetUsd.toFixed(2)}`,
      );
      showToast("운영 정책을 저장했습니다.", { type: "success" });
      return true;
    },
    [
      currentUser,
      policy.rolePermissions,
      refreshAuditLogs,
      appendAudit,
      showToast,
      invalidateServerFreshness,
      refreshDashboardSummary,
    ],
  );

  // ============================================================================
  // 16. 역할 기반 알림 스코핑 · Context 값 메모이제이션 · useAppStore 훅
  // ============================================================================

  // 역할·소유권 기반 알림 필터링 (실서버는 백엔드가 이미 사용자별 스코핑하여 반환하므로 Mock 모드에서만 로컬 필터링)
  const scopedNotifications = useMemo(() => {
    if (!currentUser) return [];
    if (!USE_MOCK_API) return notifications;
    return notifications.filter((n) => {
      if (n.audienceRoles && !n.audienceRoles.includes(currentUser.role)) return false;
      if (currentUser.role === "REQUESTER" && n.targetUserId && n.targetUserId !== currentUser.id) {
        return false;
      }
      return true;
    });
  }, [notifications, currentUser]);

  const toastValue = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast],
  );

  const authPolicyValue = useMemo<AuthPolicyContextValue>(
    () => ({
      hydrated,
      isMockMode: USE_MOCK_API,
      currentUser,
      sessionExpired,
      policy,
      policyLoaded,
    }),
    [hydrated, currentUser, sessionExpired, policy, policyLoaded],
  );

  const notificationsValue = useMemo<NotificationsContextValue>(
    () => ({ notifications: scopedNotifications }),
    [scopedNotifications],
  );

  const requestsValue = useMemo<RequestsContextValue>(
    () => ({
      requests,
      dashboardSummary,
      domainHydrating,
      domainSyncError,
      domainErrors,
    }),
    [requests, dashboardSummary, domainHydrating, domainSyncError, domainErrors],
  );

  const adminDomainValue = useMemo<AdminDomainContextValue>(
    () => ({
      users,
      schedules,
      scenarioPresets,
      triggers,
      publications,
      audits,
    }),
    [users, schedules, scenarioPresets, triggers, publications, audits],
  );

  // 최신 액션 구현을 레이아웃 이펙트에서 단일 Ref에 동기화해 AppActionsContext 참조를 앱 수명 동안 불변 유지
  // (알림 폴링·도메인 상태 갱신이 useAppActions() 소비 컴포넌트의 불필요한 리렌더로 전파되지 않도록 차단)
  const latestActions: AppActionsContextValue = {
    clearSessionExpired,
    login,
    quickLoginAsRole,
    requestPasswordReset,
    changePassword,
    logout,
    refreshServerData,
    refreshRequest,
    createOrUpdateRequest,
    uploadDocument,
    deleteDocument,
    uploadPhoto,
    fetchClarifyQuestions,
    generateProposalsForRequest,
    saveProposalEdits,
    duplicateRequest,
    deleteRequestsBulk,
    cancelRequest,
    advanceRequestStep,
    retryFailedJob,
    updateSubtitlesLightweight,
    submitReview,
    requestPartialRegen,
    resolveVideoDownloadUrl,
    toggleTrigger,
    addTrigger,
    updateTrigger,
    deleteTrigger,
    publishRequest,
    cancelPublication,
    unpublishPublication,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    addUser,
    updateUser,
    unlockUser,
    resetUserPassword,
    toggleUserActive,
    addSchedule,
    updateSchedule,
    deleteSchedule,
    addScenarioPreset,
    updateScenarioPreset,
    deleteScenarioPreset,
    updatePolicy,
  };
  const latestActionsRef = useRef<AppActionsContextValue>(latestActions);
  useIsomorphicLayoutEffect(() => {
    latestActionsRef.current = latestActions;
  });

  const actionsValue = useMemo<AppActionsContextValue>(
    () => ({
      clearSessionExpired: (...args) => latestActionsRef.current.clearSessionExpired(...args),
      login: (...args) => latestActionsRef.current.login(...args),
      quickLoginAsRole: (...args) => latestActionsRef.current.quickLoginAsRole(...args),
      requestPasswordReset: (...args) => latestActionsRef.current.requestPasswordReset(...args),
      changePassword: (...args) => latestActionsRef.current.changePassword(...args),
      logout: (...args) => latestActionsRef.current.logout(...args),
      refreshServerData: (...args) => latestActionsRef.current.refreshServerData(...args),
      refreshRequest: (...args) => latestActionsRef.current.refreshRequest(...args),
      createOrUpdateRequest: (...args) => latestActionsRef.current.createOrUpdateRequest(...args),
      uploadDocument: (...args) => latestActionsRef.current.uploadDocument(...args),
      deleteDocument: (...args) => latestActionsRef.current.deleteDocument(...args),
      uploadPhoto: (...args) => latestActionsRef.current.uploadPhoto(...args),
      fetchClarifyQuestions: (...args) => latestActionsRef.current.fetchClarifyQuestions(...args),
      generateProposalsForRequest: (...args) =>
        latestActionsRef.current.generateProposalsForRequest(...args),
      saveProposalEdits: (...args) => latestActionsRef.current.saveProposalEdits(...args),
      duplicateRequest: (...args) => latestActionsRef.current.duplicateRequest(...args),
      deleteRequestsBulk: (...args) => latestActionsRef.current.deleteRequestsBulk(...args),
      cancelRequest: (...args) => latestActionsRef.current.cancelRequest(...args),
      advanceRequestStep: (...args) => latestActionsRef.current.advanceRequestStep(...args),
      retryFailedJob: (...args) => latestActionsRef.current.retryFailedJob(...args),
      updateSubtitlesLightweight: (...args) =>
        latestActionsRef.current.updateSubtitlesLightweight(...args),
      submitReview: (...args) => latestActionsRef.current.submitReview(...args),
      requestPartialRegen: (...args) => latestActionsRef.current.requestPartialRegen(...args),
      resolveVideoDownloadUrl: (...args) =>
        latestActionsRef.current.resolveVideoDownloadUrl(...args),
      toggleTrigger: (...args) => latestActionsRef.current.toggleTrigger(...args),
      addTrigger: (...args) => latestActionsRef.current.addTrigger(...args),
      updateTrigger: (...args) => latestActionsRef.current.updateTrigger(...args),
      deleteTrigger: (...args) => latestActionsRef.current.deleteTrigger(...args),
      publishRequest: (...args) => latestActionsRef.current.publishRequest(...args),
      cancelPublication: (...args) => latestActionsRef.current.cancelPublication(...args),
      unpublishPublication: (...args) => latestActionsRef.current.unpublishPublication(...args),
      refreshNotifications: (...args) => latestActionsRef.current.refreshNotifications(...args),
      markNotificationRead: (...args) => latestActionsRef.current.markNotificationRead(...args),
      markAllNotificationsRead: (...args) =>
        latestActionsRef.current.markAllNotificationsRead(...args),
      addUser: (...args) => latestActionsRef.current.addUser(...args),
      updateUser: (...args) => latestActionsRef.current.updateUser(...args),
      unlockUser: (...args) => latestActionsRef.current.unlockUser(...args),
      resetUserPassword: (...args) => latestActionsRef.current.resetUserPassword(...args),
      toggleUserActive: (...args) => latestActionsRef.current.toggleUserActive(...args),
      addSchedule: (...args) => latestActionsRef.current.addSchedule(...args),
      updateSchedule: (...args) => latestActionsRef.current.updateSchedule(...args),
      deleteSchedule: (...args) => latestActionsRef.current.deleteSchedule(...args),
      addScenarioPreset: (...args) => latestActionsRef.current.addScenarioPreset(...args),
      updateScenarioPreset: (...args) => latestActionsRef.current.updateScenarioPreset(...args),
      deleteScenarioPreset: (...args) => latestActionsRef.current.deleteScenarioPreset(...args),
      updatePolicy: (...args) => latestActionsRef.current.updatePolicy(...args),
    }),
    [],
  );

  return (
    <ToastContext.Provider value={toastValue}>
      <AppActionsContext.Provider value={actionsValue}>
        <AuthPolicyContext.Provider value={authPolicyValue}>
          <NotificationsContext.Provider value={notificationsValue}>
            <RequestsContext.Provider value={requestsValue}>
              <AdminDomainContext.Provider value={adminDomainValue}>
                {children}
              </AdminDomainContext.Provider>
            </RequestsContext.Provider>
          </NotificationsContext.Provider>
        </AuthPolicyContext.Provider>
      </AppActionsContext.Provider>
    </ToastContext.Provider>
  );
}

/** 토스트 알림 전용 슬라이스 훅 (상태 변경 리렌더 없음) */
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside AppStoreProvider");
  return ctx;
}

/** 전역 액션 콜백 전용 슬라이스 훅 */
export function useAppActions(): AppActionsContextValue {
  const ctx = useContext(AppActionsContext);
  if (!ctx) throw new Error("useAppActions must be used inside AppStoreProvider");
  return ctx;
}

/** 인증·세션·시스템 정책 슬라이스 훅 */
export function useAuthPolicy(): AuthPolicyContextValue {
  const ctx = useContext(AuthPolicyContext);
  if (!ctx) throw new Error("useAuthPolicy must be used inside AppStoreProvider");
  return ctx;
}

/** 상단 알림 목록 전용 슬라이스 훅 (알림 갱신이 스튜디오·검수실 리렌더로 전파되지 않도록 격리) */
export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used inside AppStoreProvider");
  return ctx;
}

/** 영상 제작 요청 및 대시보드 요약 슬라이스 훅 */
export function useRequestsStore(): RequestsContextValue {
  const ctx = useContext(RequestsContext);
  if (!ctx) throw new Error("useRequestsStore must be used inside AppStoreProvider");
  return ctx;
}

/** 사용자·입시일정·프리셋·자동예약·배포·감사로그 도메인 슬라이스 훅 */
export function useAdminDomain(): AdminDomainContextValue {
  const ctx = useContext(AdminDomainContext);
  if (!ctx) throw new Error("useAdminDomain must be used inside AppStoreProvider");
  return ctx;
}

/**
 * 포털 전역 상태 및 액션에 접근하는 하위호환 통합 커스텀 훅.
 * 반드시 `AppStoreProvider` 하위 클라이언트 컴포넌트에서만 호출해야 합니다.
 */
export function useAppStore(): AppStoreValue {
  const toast = useToast();
  const actions = useAppActions();
  const auth = useAuthPolicy();
  const notifs = useNotifications();
  const reqs = useRequestsStore();
  const admin = useAdminDomain();
  return useMemo(
    () => ({ ...auth, ...reqs, ...admin, ...notifs, ...toast, ...actions }),
    [auth, reqs, admin, notifs, toast, actions],
  );
}
