"use client";

/**
 * @file S08 시스템 설정(`/admin/settings`) — 충남도립대학교 관리자 전용 6탭 운영 콘솔.
 *
 * ## 전체 화면 구조
 * 1. **상단 실시간 운영 요약 배너**: 어느 탭에 머물든 앱 버전, AI 실행 모드(LIVE/STUB),
 *    당월(KST) AI 예산 집행률, Kling 잔여 쿼터, 자막 정렬 방식, 실패 작업·잠금 계정 바로가기를 상시 노출한다.
 * 2. **5개 탭 콘솔 (`?tab=` 쿼리 파라미터 동기화 + KWCAG 키보드 네비게이션)**:
 *    - `사용자` (`users`): 교내 이메일(`@cnsu.ac.kr`) 계정 등록·수정, 검색/역할/상태 필터,
 *      5회 실패 잠금 해제, 1회용 임시 비밀번호 초기화, 계정 활성/비활성 전환(잠금 계정 즉시 비활성화 포함).
 *    - `입시 일정 · 예약` (`schedules`): 주요 입시 기준일자 CRUD + 하단 `AutoTriggersPanel`(일정 연동 자동 초안 예약 규칙).
 *    - `시나리오 프리셋` (`presets`): `ScenarioPresetsPanel`을 통한 DB 영속 시나리오 프리셋 CRUD.
 *    - `비용 · 정책 · 권한` (`policy`): 당월 AI 비용 게이지 + `PolicyForm`(비용 가드레일·AI 기본법 제31조 표기)
 *      + `RolePermissionMatrixCard`(역할별 권한 매트릭스).
 *    - `진단 · 이력` (`diagnostics`): `SystemRuntimeCard`(서버·AI 런타임 진단) + 검색/분류/서버 페이지네이션/CSV 내보내기 지원 감사 로그 뷰어.
 *
 * ## 연결 구성요소
 * - 전역 스토어: `useAppStore`(`@/lib/mock-store`) — 사용자·일정·프리셋·트리거·정책·감사 로그 상태 및 CRUD 액션.
 * - 관리자 API: `getAdminSystemStatusApi`, `getKlingQuotaApi`, `listAuditLogsApi`(`@/lib/api/admin`).
 * - 하위 패널: `AutoTriggersPanel`, `ScenarioPresetsPanel`, `SystemRuntimeCard`.
 *
 * ## 핵심 보안 · 정합성 불변식
 * - **관리자 전용 접근**: `currentUser?.role !== "ADMIN"`이면 관리 화면을 렌더링하지 않고 안내 패널로 차단한다.
 * - **역할 권한 잠금**: `RolePermissionMatrixCard`에서 관리자 전용 항목(`adminOnlyLocked`)과
 *   요청자의 자체 승인 방지 항목(`REQUESTER.reviewVideo`, `requesterLocked`)은 수정 불가로 고정한다.
 * - **자기 보호 & 최소 관리자 보호**: 로그인한 본인 계정의 역할 변경·비밀번호 초기화·비활성화를 막고,
 *   포털에 남은 마지막 활성 관리자의 역할 강등 및 비활성화를 차단해 관리자 전멸을 방지한다.
 * - **1회용 임시 비밀번호 보호**: 발급 완료 모달에 `preventClose`를 걸어 ESC/배경 클릭으로 실수 닫힘을 막는다.
 * - **과거 입시 일정 2단계 확인**: 오늘(KST) 이전 날짜를 등록·수정할 때 확인 다이얼로그로 연도 오타를 방지한다.
 * - **감사 로그 오프셋 드리프트 방지**: 스토어 최신 스냅샷(`topAuditKey`)이 바뀌면 추가 로드된 구 페이지(`extraAudits`)를
 *   즉시 초기화하고 진행 중이던 조회 요청(`AbortController`)을 취소한다.
 */

import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Search,
  Server,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { AutoTriggersPanel } from "@/components/admin/auto-triggers-panel";
import { CampusPhotosAdminPanel } from "@/components/admin/campus-photos-admin-panel";
import { ScenarioPresetsPanel } from "@/components/admin/scenario-presets-panel";
import { formatKlingQuota, SystemRuntimeCard } from "@/components/admin/system-runtime-card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { getAdminSystemStatusApi, getKlingQuotaApi, listAuditLogsApi } from "@/lib/api/admin";
import type { KlingQuota, SystemRuntimeStatus } from "@/lib/api/types";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import { PORTAL_META } from "@/lib/config";
import {
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { downloadCsv } from "@/lib/utils/csv";
import {
  EXCHANGE_RATE_LABEL,
  formatKrwApprox,
  formatUsd,
  getCurrentKstMonthStr,
  getTodayKstStr,
} from "@/lib/utils/date";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_MATRIX_ROWS,
  sanitizeRolePermissions,
} from "@/lib/utils/permissions";
import {
  CNSU_DEPARTMENTS,
  ROLE_LABEL,
  type AdmissionSchedule,
  type AuditLogItem,
  type RoleFeatureKey,
  type RolePermissionsMatrix,
  type SystemPolicy,
  type UserRole,
  type UserSummary,
} from "@/types/domain";

// ==========================================================================
// 1. 역할별 권한 매트릭스 카드 (RolePermissionMatrixCard)
// ==========================================================================

/**
 * 역할별(요청자 · 검수자 · 관리자) 시스템 기능 접근 권한 편집 카드.
 *
 * - DB에 영속화되는 `policy.rolePermissions`를 편집하며, 저장 시 서버와 포털 전체 화면 권한에 즉시 반영된다.
 * - **고정 잠금 규칙**:
 *   1. 관리자 열은 모든 기능에 대해 항상 허용(고정)된다.
 *   2. `row.adminOnlyLocked` 항목은 보안상 요청자·검수자 모두 제한(잠금)된다.
 *   3. `row.requesterLocked` 항목(예: `REQUESTER.reviewVideo` 영상 검수·승인)은 자체 승인 방지를 위해
 *      요청자 열만 수정 불가로 잠긴다.
 * - 상위에서 `key={JSON.stringify(sanitizeRolePermissions(policy.rolePermissions))}`로 리마운트되므로
 *   서버 정책이 갱신되면 `draft`가 자동으로 최신 서버 값에 맞춰 초기화된다.
 *
 * @param policy 현재 시스템 정책 객체 (`rolePermissions` 포함)
 * @param onSave 정책 저장 콜백 (`PolicyForm`과 공유하는 직렬화 저장 핸들러)
 * @param externalSaving 같은 탭의 `PolicyForm` 등이 저장 중일 때 동시 저장을 막기 위한 외부 잠금 플래그
 */
function RolePermissionMatrixCard({
  policy,
  onSave,
  externalSaving = false,
  onDirtyChange,
}: {
  policy: SystemPolicy;
  onSave: (next: SystemPolicy) => Promise<boolean>;
  externalSaving?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // 서버 값에 누락·비정상 플래그가 있더라도 불변 보안 규칙(관리자 전용/자체 승인 금지)을 보정한 기준 스냅샷
  const initialMatrix = useMemo(
    () => sanitizeRolePermissions(policy.rolePermissions),
    [policy.rolePermissions],
  );
  const [draft, setDraft] = useState<RolePermissionsMatrix>(initialMatrix);
  const [saving, setSaving] = useState(false);
  // PolicyForm과 동시 PUT 요청 시 한쪽 변경이 다른 쪽을 덮어쓰는 경쟁 상태(race condition)를 방지
  const busy = saving || externalSaving;

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(initialMatrix),
    [draft, initialMatrix],
  );
  const isAtDefault = useMemo(
    () =>
      JSON.stringify(draft) ===
      JSON.stringify(sanitizeRolePermissions(DEFAULT_ROLE_PERMISSIONS)),
    [draft],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  /** 요청자/검수자 개별 기능 체크박스 토글(실제 서버 저장은 하단 '권한 저장' 버튼 클릭 시 수행). */
  const toggleFlag = (role: "REQUESTER" | "REVIEWER", key: RoleFeatureKey) => {
    if (busy) return;
    setDraft((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [key]: !prev[role][key],
      },
    }));
  };

  /** 편집된 권한 매트릭스를 다시 한 번 불변 규칙으로 정규화한 뒤 서버 정책에 병합 저장한다. */
  const handleSavePermissions = async () => {
    if (busy || !isDirty) return;
    setSaving(true);
    try {
      await onSave({
        ...policy,
        rolePermissions: sanitizeRolePermissions(draft),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="surface-panel space-y-4 p-6 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-base font-bold text-[#111827]">역할별 권한 설정</h2>
          <InfoTip
            label="역할별 권한 체크박스 안내"
            text="체크박스를 변경한 뒤 ‘권한 저장’을 누르면 서버와 포털 화면 권한에 즉시 반영됩니다. 완성 영상 파일 저장은 외부 유출 방지를 위해 기본적으로 관리자 전용으로 잠겨 있습니다."
          />
        </div>
        <span className="rounded-full bg-[#E8EFF8] px-2.5 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
          저장 시 서버 반영
        </span>
      </div>

      {/* 모바일용 권한 카드 목록 (열 헤더 소실을 막기 위해 역할별 명시적 라벨 토글 칩으로 구성) */}
      <div className="space-y-2.5 md:hidden">
        {PERMISSION_MATRIX_ROWS.map((row) => {
          const locked = Boolean(row.adminOnlyLocked);
          return (
            <div key={row.key} className="rounded-xl border hairline bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div>
                <div className="text-[0.8125rem] font-semibold text-[#0F172A]">{row.label}</div>
                <div className="text-xs text-[#64748B]">{row.hint}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(["REQUESTER", "REVIEWER"] as const).map((role) => {
                  const checked = draft[role][row.key];
                  const roleKo = role === "REQUESTER" ? "요청자" : "검수자";
                  // 관리자 전용 잠금(adminOnlyLocked) 또는 요청자 자체 승인 방지 잠금(REQUESTER + requesterLocked) 판정
                  const roleLocked = locked || (role === "REQUESTER" && Boolean(row.requesterLocked));
                  if (roleLocked) {
                    return (
                      <span
                        key={role}
                        title={
                          locked
                            ? "보안상 관리자 전용으로 고정된 권한입니다."
                            : "자체 승인 방지를 위해 요청자에게는 검수 권한을 부여할 수 없습니다."
                        }
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-xs font-medium text-[#475569]"
                      >
                        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {roleKo} 제한
                      </span>
                    );
                  }
                  return (
                    <button
                      key={role}
                      type="button"
                      role="switch"
                      aria-label={`${roleKo} ${row.label} 권한`}
                      aria-checked={checked}
                      disabled={busy}
                      onClick={() => toggleFlag(role, row.key)}
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition ${
                        checked
                          ? "border-[#0F3D75] bg-[#E8EFF8] text-[#0F3D75]"
                          : "border-slate-300 bg-white text-[#475569]"
                      }`}
                    >
                      <span aria-hidden="true">{checked ? "✓" : "☐"}</span>
                      {roleKo}
                    </button>
                  );
                })}
                <span className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#0F3D75]/25 bg-[#E8EFF8] px-2.5 text-xs font-semibold text-[#0F3D75]">
                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  관리자 고정
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 데스크톱용 권한 매트릭스 표 (고대비 잠금 배지로 변경 불가 항목을 명확히 구분) */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">역할별 시스템 기능 접근 권한 편집표</caption>
          <thead>
            <tr className="border-b hairline text-[0.8125rem] text-[#475569]">
              <th scope="col" className="py-2.5 pr-3 font-semibold">
                기능
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-center font-semibold">
                요청자
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-center font-semibold">
                검수자
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-center font-semibold">
                관리자
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline text-[0.8125rem]">
            {PERMISSION_MATRIX_ROWS.map((row) => {
              const locked = Boolean(row.adminOnlyLocked);
              return (
                <tr key={row.key} className="hover:bg-[#F8FAFC]">
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-[#0F172A]">{row.label}</div>
                    <div className="text-[0.6875rem] text-[#64748B]">{row.hint}</div>
                  </td>
                  {(["REQUESTER", "REVIEWER"] as const).map((role) => {
                    const checked = draft[role][row.key];
                    const roleKo = role === "REQUESTER" ? "요청자" : "검수자";
                    const roleLocked = locked || (role === "REQUESTER" && Boolean(row.requesterLocked));
                    return (
                      <td key={role} className="px-2.5 py-2.5 text-center">
                        {roleLocked ? (
                          <span
                            title={
                              locked
                                ? "보안상 관리자 전용으로 고정된 권한입니다."
                                : "자체 승인 방지를 위해 요청자에게는 검수 권한을 부여할 수 없습니다."
                            }
                            aria-label={`${roleKo} ${row.label} 권한 제한 (${locked ? "관리자 전용 고정" : "자체 승인 방지 고정"})`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-medium text-[#475569]"
                          >
                            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            제한
                          </span>
                        ) : (
                          <label className="inline-flex min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              aria-label={`${roleKo} ${row.label} 권한`}
                              checked={checked}
                              disabled={busy}
                              title={`${roleKo}에게 ${row.label} 권한 ${checked ? "허용됨" : "제한됨"}`}
                              onChange={() => toggleFlag(role, row.key)}
                              className="h-4 w-4 cursor-pointer accent-[#0F3D75]"
                            />
                          </label>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-2.5 py-2.5 text-center">
                    <span
                      title="관리자는 모든 권한을 항상 유지합니다."
                      aria-label={`관리자 ${row.label} 권한 허용 (고정)`}
                      className="inline-flex items-center gap-1 rounded-md border border-[#0F3D75]/25 bg-[#E8EFF8] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]"
                    >
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      허용
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-3">
        <span className="text-xs text-[#475569]">
          유튜브·홈페이지 업로드용 MP4 다운로드는 기본 관리자 전용이며, 위 체크박스로 검수자·학과 담당자에게도 바로 허용할 수 있습니다.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(initialMatrix)}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-8 sm:min-h-0"
            >
              변경 취소
            </button>
          )}
          <button
            type="button"
            disabled={busy || isAtDefault}
            onClick={() => setDraft(sanitizeRolePermissions(DEFAULT_ROLE_PERMISSIONS))}
            className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:min-h-0"
          >
            기본값 복원
          </button>
          <button
            type="button"
            disabled={!isDirty || busy}
            onClick={() => void handleSavePermissions()}
            className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:min-h-0"
          >
            {saving ? "저장 중…" : "권한 저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================================================
// 2. 공통 타입 · 감사 로그 분류 상수 · 검증 헬퍼
// ==========================================================================

/** S08 시스템 설정 상단 4개 통합 탭 식별자 (v7.0: 구 ?tab=schedules|presets|photos 북마크 자동 호환). */
type SettingsTab = "users" | "content" | "policy" | "diagnostics";

/** 감사 로그 대상 문자열에 포함된 `([11, 12])` 형태 배열 표기를 사람 친화적 `(#11, #12)`로 정리한다. */
function formatAuditTargetLabel(raw: string): string {
  return raw.replace(/\(\[(\d+(?:,\s*\d+)*)\]\)/g, (_, ids: string) => {
    const formatted = ids
      .split(",")
      .map((s) => `#${s.trim()}`)
      .join(", ");
    return `(${formatted})`;
  });
}

/** 감사 로그(변경 이력) 카테고리 필터 식별자. */
type AuditCategory = "ALL" | "USER" | "SCHEDULE" | "POLICY" | "WORKFLOW";

/** 감사 로그 필터 드롭다운 선택지 목록. */
const AUDIT_CATEGORIES: { id: AuditCategory; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "USER", label: "계정" },
  { id: "SCHEDULE", label: "일정·규칙" },
  { id: "POLICY", label: "정책" },
  { id: "WORKFLOW", label: "검수·배포" },
];

/**
 * 충남도립대학교 교내 이메일(`@cnsu.ac.kr`) 엄격 검증 정규식.
 * - 로컬 파트(최대 64자)는 영문 소문자/숫자로 시작·종료해야 하며, 허용 특수문자(`._%+-`)만 포함할 수 있다.
 * - 연속 점(`..`) 여부는 `handleSaveUser`에서 추가로 차단한다.
 */
const STRICT_CNSU_EMAIL_REGEX = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@cnsu\.ac\.kr$/;

/**
 * 감사 로그의 한글 `action` 문자열을 키워드 규칙으로 4개 운영 카테고리로 분류한다.
 * 서버에서 별도 카테고리 코드를 내려주지 않는 레거시/신규 이력을 모두 일관되게 필터링하기 위함이다.
 */
function classifyAuditCategory(action: string): Exclude<AuditCategory, "ALL"> {
  if (/사용자|계정|비밀번호|잠금|로그인|로그아웃/.test(action)) return "USER";
  if (/일정|규칙|트리거/.test(action)) return "SCHEDULE";
  if (/정책|예산|표기|워터마크|프리셋|시나리오/.test(action)) return "POLICY";
  return "WORKFLOW";
}

/**
 * 금액 입력값이 소수점 둘째 자리(센트 단위) 이하인지 검증한다.
 * IEEE 754 부동소수점 오차(예: `19.99 * 100 = 1998.9999999999998`)를 피하기 위해 `1e-6` 오차 허용치를 사용한다.
 */
function hasMaxTwoDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

// ==========================================================================
// 3. 비용 · AI 기본법 표기 정책 편집 폼 (PolicyForm)
// ==========================================================================

/**
 * AI 비용 가드레일(요청당 상한 · 월 전체 예산)과 공공기관 AI 기본법 제31조 표기 정책을 편집하는 폼.
 *
 * - **리마운트 기반 상태 동기화**: 부모가 `key={policyFormKey}`를 전달하므로 서버 정책이 갱신되면
 *   별도 `useEffect` 없이 입력 필드들이 최신 서버 값으로 깔끔하게 초기화된다.
 * - **비용 가드레일 검증**:
 *   - 요청당 상한: `$2 ~ $50`, 소수점 둘째 자리 이하
 *   - 월 전체 예산: `$20 ~ $2,000`, 소수점 둘째 자리 이하
 *   - 교차 규칙: 요청당 상한은 월 전체 예산을 초과할 수 없음
 * - **AI 기본법 필수 고정 종속성**:
 *   - `wmEnforced`(요청자 임의 해제 금지)가 켜져 있으면 `effectiveWmEnabled`가 강제로 `true`가 되며
 *     상위 기본 적용 체크박스는 잠긴다.
 * - 저장 시 `rolePermissions`는 현재 `policy.rolePermissions`를 그대로 유지해 권한 카드 변경과 충돌을 피한다.
 */
function PolicyForm({
  policy,
  onSave,
  externalSaving = false,
  onDirtyChange,
}: {
  policy: SystemPolicy;
  onSave: (next: SystemPolicy) => Promise<boolean>;
  externalSaving?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // 숫자 입력 중 빈 값/소수점 타이핑이 끊기지 않도록 문자열 상태로 보관한 뒤 파싱해 검증한다.
  const [costLimitText, setCostLimitText] = useState(String(policy.costLimitUsd));
  const [monthlyBudgetText, setMonthlyBudgetText] = useState(String(policy.monthlyBudgetUsd));
  const [wmEnabled, setWmEnabled] = useState(policy.aiWatermarkEnabled);
  const [wmEnforced, setWmEnforced] = useState(policy.enforceAiWatermark);
  const [wmText, setWmText] = useState(policy.aiWatermarkText);
  const [saving, setSaving] = useState(false);
  // RolePermissionMatrixCard가 저장 중일 때 동시 수정 요청을 막기 위한 합산 잠금 상태
  const busy = saving || externalSaving;

  const costLimit = Number(costLimitText);
  const monthlyBudget = Number(monthlyBudgetText);
  // 필수 고정(wmEnforced)이 켜진 경우 기본 적용 여부와 무관하게 실효 표기 상태는 항상 활성(true)
  const effectiveWmEnabled = wmEnforced ? true : wmEnabled;

  // --- 입력 필드별 및 교차 유효성 검증 ---
  const costLimitErr =
    costLimitText.trim() === "" || !Number.isFinite(costLimit) || costLimit < 2 || costLimit > 50
      ? "요청당 상한은 $2 ~ $50 사이로 입력해 주세요."
      : !hasMaxTwoDecimals(costLimit)
        ? "요청당 상한은 소수점 둘째 자리까지만 입력해 주세요."
        : null;
  const monthlyBudgetErr =
    monthlyBudgetText.trim() === "" ||
    !Number.isFinite(monthlyBudget) ||
    monthlyBudget < 20 ||
    monthlyBudget > 2000
      ? "월 예산은 $20 ~ $2,000 사이로 입력해 주세요."
      : !hasMaxTwoDecimals(monthlyBudget)
        ? "월 예산은 소수점 둘째 자리까지만 입력해 주세요."
        : null;
  const crossBudgetErr =
    !costLimitErr && !monthlyBudgetErr && costLimit > monthlyBudget
      ? "요청당 상한은 월 전체 예산보다 클 수 없습니다."
      : null;
  const wmTextErr =
    effectiveWmEnabled && !wmText.trim()
      ? "AI 기본법 표기가 켜져 있을 때는 표기 문구를 반드시 입력해 주세요."
      : wmText.trim().length > 100
        ? "표기 문구는 100자 이내로 입력해 주세요."
        : null;
  const hasValidationErr = Boolean(
    costLimitErr || monthlyBudgetErr || crossBudgetErr || wmTextErr,
  );
  // 기존 서버 정책 대비 실질적인 변경이 있을 때만 저장 버튼을 활성화
  const isPolicyDirty =
    Number(costLimit.toFixed(2)) !== Number(policy.costLimitUsd.toFixed(2)) ||
    Number(monthlyBudget.toFixed(2)) !== Number(policy.monthlyBudgetUsd.toFixed(2)) ||
    effectiveWmEnabled !== policy.aiWatermarkEnabled ||
    wmEnforced !== policy.enforceAiWatermark ||
    wmText.trim() !== policy.aiWatermarkText.trim();

  useEffect(() => {
    onDirtyChange?.(isPolicyDirty);
    return () => onDirtyChange?.(false);
  }, [isPolicyDirty, onDirtyChange]);

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || hasValidationErr || !isPolicyDirty) return;
        setSaving(true);
        try {
          await onSave({
            costLimitUsd: +costLimit.toFixed(2),
            monthlyBudgetUsd: +monthlyBudget.toFixed(2),
            aiWatermarkEnabled: effectiveWmEnabled,
            enforceAiWatermark: wmEnforced,
            aiWatermarkText: wmText.trim(),
            rolePermissions: policy.rolePermissions,
          });
        } finally {
          setSaving(false);
        }
      }}
      className="surface-panel space-y-5 p-6 text-sm"
    >
      <h2 className="text-base font-bold text-[#0F172A]">비용 · AI 기본법 표기 정책</h2>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex min-h-[24px] items-center gap-1.5 text-[0.8125rem] font-medium text-[#475569]">
            <label htmlFor="policy-cost-limit">요청당 상한 ($)</label>
            <InfoTip
              label="요청당 상한 안내"
              text="재생성·재시도 포함 1건당 누적 비용이 이 금액을 넘으면 추가 실행을 차단합니다. (약 2,800원~70,000원 / $2~$50)"
            />
          </div>
          <input
            id="policy-cost-limit"
            type="number"
            step="0.5"
            min={2}
            max={50}
            value={costLimitText}
            aria-invalid={Boolean(costLimitErr || crossBudgetErr)}
            aria-describedby={costLimitErr || crossBudgetErr ? "policy-cost-limit-err" : undefined}
            onChange={(e) => setCostLimitText(e.target.value)}
            className={`tnum h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
              costLimitErr || crossBudgetErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {costLimitErr || crossBudgetErr ? (
            <p
              id="policy-cost-limit-err"
              role="alert"
              className="mt-1 text-xs font-medium text-[#C81E1E]"
            >
              {costLimitErr ?? crossBudgetErr}
            </p>
          ) : (
            <p className="tnum mt-1 text-xs text-[#64748B]">
              원화 환산 {formatKrwApprox(costLimit)}
            </p>
          )}
        </div>
        <div>
          <div className="mb-1.5 flex min-h-[24px] items-center gap-1.5 text-[0.8125rem] font-medium text-[#475569]">
            <label htmlFor="policy-monthly-budget">월 예산 ($)</label>
            <InfoTip
              label="월 예산 안내"
              text="이번 달 전체 영상 요청의 누적 AI 비용 한도입니다. 80% 도달 시 경고, 100% 도달 시 유료 생성을 차단합니다. (약 28,000원~280만원 / $20~$2,000)"
            />
          </div>
          <input
            id="policy-monthly-budget"
            type="number"
            step="10"
            min={20}
            max={2000}
            value={monthlyBudgetText}
            aria-invalid={Boolean(monthlyBudgetErr)}
            aria-describedby={monthlyBudgetErr ? "policy-monthly-budget-err" : undefined}
            onChange={(e) => setMonthlyBudgetText(e.target.value)}
            className={`tnum h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
              monthlyBudgetErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {monthlyBudgetErr ? (
            <p
              id="policy-monthly-budget-err"
              role="alert"
              className="mt-1 text-xs font-medium text-[#C81E1E]"
            >
              {monthlyBudgetErr}
            </p>
          ) : (
            <p className="tnum mt-1 text-xs text-[#64748B]">
              원화 환산 {formatKrwApprox(monthlyBudget)}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3 border-t hairline pt-4">
        <div className="space-y-1">
          <label
            htmlFor="policy-wm-enabled"
            className={`flex min-h-11 items-center justify-between font-medium sm:min-h-0 ${
              wmEnforced ? "cursor-not-allowed text-[#475569]" : "cursor-pointer text-[#0F172A]"
            }`}
          >
            <span>AI 기본법 표기 기본 적용</span>
            <input
              id="policy-wm-enabled"
              type="checkbox"
              checked={wmEnforced ? true : wmEnabled}
              disabled={wmEnforced}
              onChange={(e) => setWmEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-60"
            />
          </label>
          {wmEnforced && (
            <p className="text-xs font-medium text-[#0F3D75]">
              필수 고정 정책에 의해 자동 적용됩니다. 해제하려면 아래 필수 고정을 먼저 꺼주세요.
            </p>
          )}
        </div>

        {/* 하위 종속 정책으로 시각적 들여쓰기 */}
        <div className="ml-3 rounded-lg border-l-2 border-[#0F3D75]/35 bg-[#F8FAFC] py-2.5 pr-3 pl-3.5">
          <div className="flex min-h-11 items-center justify-between gap-2 text-[0.8125rem] font-medium text-[#0F172A] sm:min-h-0">
            <div className="flex items-center gap-1.5">
              <label htmlFor="policy-wm-enforce" className="cursor-pointer py-1 sm:py-0">
                요청자 임의 해제 금지 (필수 고정)
              </label>
              <InfoTip
                label="AI 생성 표기 필수 고정 안내"
                text="공공기관 AI 기본법 제31조 준수를 위해 제작 화면에서 AI 생성 표기를 해제하지 못하도록 잠급니다."
              />
            </div>
            <input
              id="policy-wm-enforce"
              type="checkbox"
              checked={wmEnforced}
              onChange={(e) => {
                setWmEnforced(e.target.checked);
                if (e.target.checked) setWmEnabled(true);
              }}
              className="h-4 w-4 shrink-0 cursor-pointer accent-[#0F3D75]"
            />
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor="policy-wm-text"
              className="text-xs font-medium text-[#475569]"
            >
              표기 문구
            </label>
            <span className="tnum text-xs text-[#64748B]">{wmText.length}/100자</span>
          </div>
          <input
            id="policy-wm-text"
            maxLength={100}
            value={wmText}
            aria-invalid={Boolean(wmTextErr)}
            aria-describedby={wmTextErr ? "policy-wm-text-err" : undefined}
            onChange={(e) => setWmText(e.target.value)}
            placeholder="예: 본 영상은 AI 기술을 활용하여 제작되었습니다"
            className={`h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
              wmTextErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {wmTextErr && (
            <p
              id="policy-wm-text-err"
              role="alert"
              className="mt-1 text-xs font-medium text-[#C81E1E]"
            >
              {wmTextErr}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy || hasValidationErr || !isPolicyDirty}
            className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:min-h-0"
          >
            {saving ? "저장 중…" : "정책 저장"}
          </button>
          {isPolicyDirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCostLimitText(String(policy.costLimitUsd));
                setMonthlyBudgetText(String(policy.monthlyBudgetUsd));
                setWmEnabled(policy.aiWatermarkEnabled);
                setWmEnforced(policy.enforceAiWatermark);
                setWmText(policy.aiWatermarkText);
              }}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-10 sm:min-h-0"
            >
              변경 취소
            </button>
          )}
        </div>
        {!isPolicyDirty && !hasValidationErr && (
          <span className="text-xs text-[#475569]">변경된 설정이 없습니다</span>
        )}
      </div>
    </form>
  );
}

// ==========================================================================
// 4. 시스템 설정 메인 컨테이너 (AdminSettingsInner)
// ==========================================================================

/**
 * S08 시스템 설정 화면의 실질적 메인 컴포넌트.
 * `useSearchParams()`를 사용하므로 파일 하단 `AdminSettingsPage`에서 `<Suspense>`로 감싸 렌더링한다.
 */
function AdminSettingsInner() {
  // --------------------------------------------------------------------------
  // 4-1. 스토어 구독 · 초기 데이터 동기화 · URL 탭 상태
  // --------------------------------------------------------------------------
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isMockMode, sessionExpired, policy, policyLoaded } = useAuthPolicy();
  const { requests, dashboardSummary, domainErrors } = useRequestsStore();
  const { users, schedules, scenarioPresets, triggers, audits } = useAdminDomain();
  const {
    refreshServerData,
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
    uploadPhoto,
    updatePolicy,
  } = useAppActions();
  const { showToast } = useToast();

  // 관리자 계정으로 진입 시 최신 사용자·일정·프리셋·정책·감사 로그 스냅샷을 서버와 동기화한다.
  const currentUserId = currentUser?.id;
  const currentUserRole = currentUser?.role;
  useEffect(() => {
    if (isMockMode || currentUserRole !== "ADMIN" || !currentUserId) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, currentUserRole, refreshServerData]);

  // URL 쿼리(?tab=content|policy|diagnostics 및 구 ?tab=schedules|presets|photos 호환)에서 활성 4탭 파싱
  const tabParam = searchParams.get("tab");
  const tab: SettingsTab =
    tabParam === "content" || tabParam === "presets" || tabParam === "photos"
      ? "content"
      : tabParam === "policy"
        ? "policy"
        : tabParam === "diagnostics" || tabParam === "schedules"
          ? "diagnostics"
          : "users";
  const [contentSubTab, setContentSubTab] = useState<"presets" | "photos">(
    tabParam === "photos" ? "photos" : "presets",
  );
  const [schedulesSectionOpen, setSchedulesSectionOpen] = useState<boolean>(
    tabParam === "schedules",
  );
  useEffect(() => {
    if (tabParam === "photos") setContentSubTab("photos");
    else if (tabParam === "presets") setContentSubTab("presets");
    else if (tabParam === "schedules") setSchedulesSectionOpen(true);
  }, [tabParam]);

  // --------------------------------------------------------------------------
  // 4-2. 런타임 진단 상태 조회 · 세션 만료 복구 재시도 · 동시성 제어 Refs
  // --------------------------------------------------------------------------
  /** WAI-ARIA 탭 키보드 탐색(ArrowLeft/Right/Home/End) 시 포커스를 이동할 탭 버튼 DOM 참조. */
  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    users: null,
    content: null,
    policy: null,
    diagnostics: null,
  });
  const [unlockingUserIds, setUnlockingUserIds] = useState<Set<number>>(() => new Set());
  const [policyDirty, setPolicyDirty] = useState(false);
  const [rbacDirty, setRbacDirty] = useState(false);
  // 서버 정책이 바뀔 때 편집 중(`policyDirty`/`rbacDirty`)이라면 입력값을 덮어쓰지 않도록 리마운트 키 동결 (early return 이전에 선언)
  const latestPolicyFormKey = `${policy.costLimitUsd}|${policy.monthlyBudgetUsd}|${policy.aiWatermarkEnabled}|${policy.enforceAiWatermark}|${policy.aiWatermarkText}`;
  const latestRbacFormKey = JSON.stringify(sanitizeRolePermissions(policy.rolePermissions));
  const [syncedPolicyKey, setSyncedPolicyKey] = useState(latestPolicyFormKey);
  const [syncedRbacKey, setSyncedRbacKey] = useState(latestRbacFormKey);
  if (!policyDirty && syncedPolicyKey !== latestPolicyFormKey) {
    setSyncedPolicyKey(latestPolicyFormKey);
  }
  if (!rbacDirty && syncedRbacKey !== latestRbacFormKey) {
    setSyncedRbacKey(latestRbacFormKey);
  }
  const policyOutdatedByServer = policyDirty && syncedPolicyKey !== latestPolicyFormKey;
  const rbacOutdatedByServer = rbacDirty && syncedRbacKey !== latestRbacFormKey;
  const [pendingLeaveAction, setPendingLeaveAction] = useState<
    | { type: "tab"; next: SettingsTab; moveFocus: boolean; onAfter?: () => void }
    | { type: "route"; href: string }
    | null
  >(null);
  const hasUnsavedPolicyEdits = tab === "policy" && (policyDirty || rbacDirty);
  const bypassNavGuardRef = useRef(false);

  // 미저장 정책·권한 변경사항이 있을 때 브라우저 새로고침·닫기 및 헤더 메뉴 이탈을 차단
  useEffect(() => {
    if (!hasUnsavedPolicyEdits) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onBeforeNavigate = (e: Event) => {
      if (bypassNavGuardRef.current) return;
      const href = (e as CustomEvent<{ href?: string }>).detail?.href;
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      e.preventDefault();
      setPendingLeaveAction({ type: "route", href });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    };
  }, [hasUnsavedPolicyEdits]);

  const [runtimeStatus, setRuntimeStatus] = useState<SystemRuntimeStatus | null>(null);
  const [klingQuota, setKlingQuota] = useState<KlingQuota | null>(null);
  const [runtimeLoading, setRuntimeLoading] = useState(!isMockMode);
  const [runtimeLoadFailed, setRuntimeLoadFailed] = useState(false);
  const [prevSessionExpired, setPrevSessionExpired] = useState(sessionExpired);
  const [runtimeReloadSeq, setRuntimeReloadSeq] = useState(0);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // 렌더 중 파생 상태 조정: 세션 만료 상태였다가 재로그인으로 복구된 직후,
  // 이전에 실패했던 런타임 상태/Kling 쿼터 조회를 자동으로 재시도하기 위해 시퀀스를 증가시킨다.
  if (prevSessionExpired !== sessionExpired) {
    setPrevSessionExpired(sessionExpired);
    if (
      prevSessionExpired &&
      !sessionExpired &&
      !isMockMode &&
      (runtimeLoadFailed || klingQuota?.state === "ERROR")
    ) {
      setRuntimeReloadSeq((n) => n + 1);
      setRuntimeLoading(true);
    }
  }
  // 모달이 닫힌 뒤 키보드 포커스를 원래 트리거 버튼으로 돌려주기 위한 셀렉터 상태 (KWCAG 접근성)
  const [userModalReturnFocus, setUserModalReturnFocus] = useState<string | undefined>("#add-user-btn");
  const [editScheduleReturnFocus, setEditScheduleReturnFocus] = useState<string | undefined>(undefined);

  // 사용자 탭 검색어 · 역할 · 상태 필터
  const [userQuery, setUserQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<UserRole | "ALL">("ALL");
  const [userStatusFilter, setUserStatusFilter] = useState<"ALL" | "ACTIVE" | "LOCKED" | "INACTIVE">("ALL");

  // 실서버 모드에서 백엔드 런타임 진단 정보와 Kling 잔여 쿼터를 병렬 조회한다.
  // 한쪽 요청이 실패해도 나머지 정보가 정상 표시되도록 Promise.allSettled를 사용한다.
  useEffect(() => {
    if (isMockMode || currentUserRole !== "ADMIN" || !currentUserId) return;
    const ctrl = new AbortController();
    const statusPromise = getAdminSystemStatusApi(ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) {
          setRuntimeStatus(res);
          setRuntimeLoadFailed(false);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setRuntimeLoadFailed(true);
      });
    const quotaPromise = getKlingQuotaApi(false, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setKlingQuota(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          // 실패 시 null 대신 명시적 ERROR 상태를 넣어 하위 SystemRuntimeCard가 오류 배지를 표시하도록 함
          setKlingQuota({
            state: "ERROR",
            remainingUnits: 0,
            totalUnits: 0,
            packs: [],
            checkedAtKst: "",
            message: "남은 유닛을 불러오지 못했습니다.",
          });
        }
      });
    void Promise.allSettled([statusPromise, quotaPromise]).finally(() => {
      if (!ctrl.signal.aborted) setRuntimeLoading(false);
    });
    return () => ctrl.abort();
  }, [isMockMode, currentUserId, currentUserRole, runtimeReloadSeq]);

  /** 하위 `SystemRuntimeCard`에서 수동 새로고침 시 상단 요약 배너 상태도 즉시 동기화하는 콜백. */
  const handleRuntimeChange = useCallback(
    (info: { status: SystemRuntimeStatus | null; quota: KlingQuota | null }) => {
      if (info.status) {
        setRuntimeStatus(info.status);
        setRuntimeLoadFailed(false);
      }
      if (info.quota) setKlingQuota(info.quota);
    },
    [],
  );

  // 중복 제출 방지용 동기(ref) 잠금 플래그 — React 상태 업데이트 전 빠른 연타 클릭을 즉시 차단한다.
  const savingPolicyRef = useRef(false);
  const unlockingUserIdsRef = useRef<Set<number>>(new Set());
  const submittingUserRef = useRef(false);
  const submittingScheduleRef = useRef(false);
  const submittingEditScheduleRef = useRef(false);
  const loadingMoreAuditsRef = useRef(false);
  /** 감사 로그 추가 페이지 조회 취소용 AbortController 참조. */
  const auditLoadCtrlRef = useRef<AbortController | null>(null);
  // 모달 세대(generation) 카운터 — 비동기 요청 도중 모달을 닫고 다른 대상으로 다시 열었을 때
  // 이전 요청의 늦은 응답이 새 모달을 닫거나 오류 메시지를 덮어쓰지 못하도록 방지한다.
  const userModalGenRef = useRef(0);
  const editScheduleGenRef = useRef(0);

  // 언마운트 시 진행 중인 감사 로그 추가 조회 요청을 정리한다.
  useEffect(() => {
    return () => {
      auditLoadCtrlRef.current?.abort();
    };
  }, []);

  /**
   * 정책 폼(`PolicyForm`)과 권한 매트릭스(`RolePermissionMatrixCard`)가 공유하는 정책 저장 핸들러.
   * 두 카드가 같은 시스템 정책 레코드를 PUT하므로 `savingPolicyRef`로 동시 실행을 직렬화한다.
   */
  const handleUpdatePolicy = useCallback(
    async (next: SystemPolicy): Promise<boolean> => {
      if (savingPolicyRef.current) return false;
      savingPolicyRef.current = true;
      setSavingPolicy(true);
      try {
        return await updatePolicy(next);
      } finally {
        savingPolicyRef.current = false;
        setSavingPolicy(false);
      }
    },
    [updatePolicy],
  );

  /** 로그인 5회 실패로 잠긴 계정의 잠금을 해제한다. 사용자 ID 단위 Set 잠금으로 중복 요청을 막는다. */
  const handleUnlockUser = async (userId: number) => {
    if (unlockingUserIdsRef.current.has(userId)) return;
    unlockingUserIdsRef.current.add(userId);
    setUnlockingUserIds((prev) => {
      const next = new Set(prev);
      next.add(userId);
      return next;
    });
    try {
      await unlockUser(userId);
    } finally {
      unlockingUserIdsRef.current.delete(userId);
      setUnlockingUserIds((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    }
  };

  /**
   * URL 쿼리를 갱신해 활성 탭을 전환한다(`router.replace` + `scroll: false`로 뒤로가기 스택 오염 및 스크롤 점프 방지).
   * 정책/권한 탭에 미저장 변경사항이 있으면 이탈 확인 다이얼로그를 먼저 띄운다.
   */
  const commitTabSwitch = (next: SettingsTab, moveFocus = false, onAfter?: () => void) => {
    const nextUrl = next === "users" ? "/admin/settings" : `/admin/settings?tab=${next}`;
    router.replace(nextUrl, { scroll: false });
    onAfter?.();
    if (moveFocus) {
      window.requestAnimationFrame(() => {
        tabRefs.current[next]?.focus();
      });
    }
  };

  const setTab = (next: SettingsTab, moveFocus = false, onAfter?: () => void) => {
    if (next !== tab && hasUnsavedPolicyEdits) {
      setPendingLeaveAction({ type: "tab", next, moveFocus, onAfter });
      return;
    }
    commitTabSwitch(next, moveFocus, onAfter);
  };

  /** WAI-ARIA / KWCAG 탭 목록 표준 키보드 탐색(좌/우 화살표 순환, Home/End 끝점 이동). */
  const tabOrder: SettingsTab[] = ["users", "content", "policy", "diagnostics"];
  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: SettingsTab) => {
    const idx = tabOrder.indexOf(current);
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setTab(tabOrder[(idx + 1) % tabOrder.length], true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setTab(tabOrder[(idx - 1 + tabOrder.length) % tabOrder.length], true);
    } else if (e.key === "Home") {
      e.preventDefault();
      setTab(tabOrder[0], true);
    } else if (e.key === "End") {
      e.preventDefault();
      setTab(tabOrder[tabOrder.length - 1], true);
    }
  };

  // --------------------------------------------------------------------------
  // 4-3. 사용자 · 입시 일정 · 감사 로그 로컬 상태 및 서버 페이지네이션
  // --------------------------------------------------------------------------

  // 사용자 추가/수정 모달 및 비밀번호 초기화·활성화 확인 다이얼로그 상태
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [uName, setUName] = useState("");
  const [uDept, setUDept] = useState<string>(CNSU_DEPARTMENTS[0]);
  const [uEmail, setUEmail] = useState("");
  const [uRole, setURole] = useState<UserRole>("REQUESTER");
  const [userError, setUserError] = useState<string | null>(null);
  const [userErrorField, setUserErrorField] = useState<"name" | "email" | "role" | null>(null);
  const [submittingUser, setSubmittingUser] = useState(false);

  const [pendingResetUser, setPendingResetUser] = useState<UserSummary | null>(null);
  /** 신규 계정 생성 또는 비밀번호 초기화 직후 단 한 번만 표시하는 1회용 임시 비밀번호 모달 상태. */
  const [issuedTempPassword, setIssuedTempPassword] = useState<{
    tempPassword: string;
    name: string;
    email: string;
  } | null>(null);
  const [tempPwCopied, setTempPwCopied] = useState(false);
  const [pendingToggleUser, setPendingToggleUser] = useState<UserSummary | null>(null);

  // 입시 일정 등록 · 수정 · 삭제 및 과거 날짜 확인 다이얼로그 상태
  const [scName, setScName] = useState("");
  const [scDate, setScDate] = useState("");
  const [scError, setScError] = useState<string | null>(null);
  const [submittingSchedule, setSubmittingSchedule] = useState(false);
  /** 오늘(KST) 이전 날짜를 등록/수정하려 할 때 2차 확인 모달에 넘길 임시 보류 페이로드. */
  const [pendingPastSchedule, setPendingPastSchedule] = useState<
    | { mode: "create"; name: string; date: string }
    | { mode: "edit"; id: number; name: string; date: string }
    | null
  >(null);
  const [editingSchedule, setEditingSchedule] = useState<AdmissionSchedule | null>(null);
  const [editScName, setEditScName] = useState("");
  const [editScDate, setEditScDate] = useState("");
  const [editScError, setEditScError] = useState<string | null>(null);
  const [submittingEditSchedule, setSubmittingEditSchedule] = useState(false);
  const [pendingDeleteSchedule, setPendingDeleteSchedule] = useState<AdmissionSchedule | null>(null);

  // KST 기준 오늘 날짜(YYYY-MM-DD)와 당월 접두사(YYYY-MM) — 브라우저 타임존 차이를 제거하기 위해 유틸 사용
  const todayKst = getTodayKstStr();
  const currentMonthPrefix = getCurrentKstMonthStr();
  const isNewSchedulePast = Boolean(scDate && scDate < todayKst);

  // 감사 로그 검색 · 카테고리 필터 · 클라이언트/서버 이중 페이지네이션
  // (전역 스토어 `audits`는 최신 200건 스냅샷만 유지하고, 200건 초과 이전 이력은 `extraAudits`로 온디맨드 로드)
  const [auditQuery, setAuditQuery] = useState("");
  const [auditCategory, setAuditCategory] = useState<AuditCategory>("ALL");
  const [auditPage, setAuditPage] = useState(1);
  const [extraAudits, setExtraAudits] = useState<AuditLogItem[]>([]);
  const [auditServerPage, setAuditServerPage] = useState(0);
  const [auditServerExhausted, setAuditServerExhausted] = useState(false);
  const [loadingMoreAudits, setLoadingMoreAudits] = useState(false);
  const auditPageSize = 10;

  // [오프셋 드리프트 방지] 관리자가 설정 변경 등을 수행해 스토어 최신 감사 로그 스냅샷(audits[0].id 또는 길이)이
  // 바뀌면, 기존에 이어 붙여 둔 서버 페이지 오프셋이 밀려 중복·누락이 발생할 수 있으므로
  // `topAuditKey` 변화를 감지해 `extraAudits`와 서버 페이지 상태를 즉시 0페이지 기준으로 리셋한다.
  const topAuditKey = audits.length > 0 ? `${audits[0].id}:${audits.length}` : "empty";
  const [prevTopAuditKey, setPrevTopAuditKey] = useState(topAuditKey);
  if (prevTopAuditKey !== topAuditKey) {
    setPrevTopAuditKey(topAuditKey);
    if (extraAudits.length > 0) setExtraAudits([]);
    if (auditServerPage !== 0) setAuditServerPage(0);
    if (auditServerExhausted) setAuditServerExhausted(false);
  }

  // `topAuditKey`가 변경된 시점에 이미 네트워크에 떠 있던 구 페이지 조회 응답이 뒤늦게 도착해 섞이지 않도록 즉시 취소한다.
  useEffect(() => {
    auditLoadCtrlRef.current?.abort();
  }, [topAuditKey]);

  // 스토어 기본 200건과 서버에서 추가 로드한 `extraAudits`를 ID 중복 없이 병합한다.
  const allAudits = useMemo(() => {
    if (extraAudits.length === 0) return audits;
    const seen = new Set(audits.map((a) => a.id));
    const merged = [...audits];
    for (const item of extraAudits) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [audits, extraAudits]);

  // 실서버 모드에서 기본 스냅샷이 200건을 가득 채웠고 아직 끝페이지에 도달하지 않았을 때만 추가 로드 버튼 표시
  const canLoadMoreServerAudits =
    !isMockMode && !auditServerExhausted && audits.length >= 200;

  /** 서버에서 다음 200건 단위의 과거 감사 로그 페이지를 추가 로드한다. */
  const handleLoadMoreAudits = async () => {
    if (loadingMoreAuditsRef.current || isMockMode) return;
    loadingMoreAuditsRef.current = true;
    setLoadingMoreAudits(true);
    auditLoadCtrlRef.current?.abort();
    const ctrl = new AbortController();
    auditLoadCtrlRef.current = ctrl;
    try {
      const nextPage = auditServerPage + 1;
      const chunk = await listAuditLogsApi({ page: nextPage, size: 200 }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (chunk.length > 0) {
        setExtraAudits((prev) => [...prev, ...chunk]);
        setAuditServerPage(nextPage);
      }
      if (chunk.length < 200) {
        setAuditServerExhausted(true);
      }
    } catch {
      if (!ctrl.signal.aborted) {
        showToast("이전 변경 이력을 불러오지 못했습니다.", { type: "error" });
      }
    } finally {
      if (auditLoadCtrlRef.current === ctrl) {
        auditLoadCtrlRef.current = null;
      }
      loadingMoreAuditsRef.current = false;
      setLoadingMoreAudits(false);
    }
  };

  // 카테고리 필터와 통합 키워드 검색(작업자·작업 내용·대상)을 적용한 감사 로그 목록
  const filteredAudits = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return allAudits.filter((a) => {
      if (auditCategory !== "ALL" && classifyAuditCategory(a.action) !== auditCategory) {
        return false;
      }
      if (!q) return true;
      return `${a.actor} ${a.action} ${a.target}`.toLowerCase().includes(q);
    });
  }, [allAudits, auditCategory, auditQuery]);

  // 필터 결과 개수가 줄어들어 기존 `auditPage`가 범위를 벗어나더라도 빈 페이지가 나오지 않도록 클램프한다.
  const auditTotalPages = Math.max(1, Math.ceil(filteredAudits.length / auditPageSize));
  const safeAuditPage = Math.min(auditPage, auditTotalPages);
  const visibleAudits = filteredAudits.slice(
    (safeAuditPage - 1) * auditPageSize,
    safeAuditPage * auditPageSize,
  );

  // 이번 달(KST) 누적 AI 실발생 비용 (실서버는 백엔드 집계 `dashboardSummary` 우선, 모의 모드는 로컬 요청 합산)
  const localTotalSpent = useMemo(
    () =>
      requests
        .filter((r) => (r.createdAt || r.updatedAt || "").startsWith(currentMonthPrefix))
        .reduce((sum, r) => sum + (Number(r.totalCostUsd) || 0), 0),
    [requests, currentMonthPrefix],
  );
  const totalSpent =
    !isMockMode && dashboardSummary
      ? Number(dashboardSummary.monthlySpentUsd) || 0
      : localTotalSpent;

  // 사용자 탭 검색어(이름·이메일·부서) + 역할 + 계정 상태 필터 적용 결과
  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== "ALL" && u.role !== userRoleFilter) return false;
      if (userStatusFilter !== "ALL" && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return `${u.name} ${u.email} ${u.dept}`.toLowerCase().includes(q);
    });
  }, [users, userQuery, userRoleFilter, userStatusFilter]);

  // --------------------------------------------------------------------------
  // 4-4. 관리자 권한 가드 & 파생 지표 계산
  // --------------------------------------------------------------------------

  // 비관리자(요청자/검수자)가 URL 직접 입력으로 진입한 경우 설정 UI를 일절 노출하지 않고 차단한다.
  if (currentUser?.role !== "ADMIN") {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#111827]">관리자 전용 화면입니다</h1>
        <p className="text-sm text-[#4B5563]">
          시스템 설정은 충남도립대학교 관리자 계정에서만 접근할 수 있습니다. 권한이 필요한 경우 관리자에게 문의해 주세요.
        </p>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          홈으로 이동
        </Link>
      </div>
    );
  }

  // 월 예산 집행률(%) 및 상태별 색상 단계: 100% 이상 초과(빨강) · 80% 이상 경고(주황) · 정상(네이비)
  const rawBudgetPct = Math.round((totalSpent / Math.max(1, policy.monthlyBudgetUsd)) * 100);
  const budgetBarPct = Math.min(100, rawBudgetPct);
  const isOverBudget = rawBudgetPct >= 100;
  const isWarnBudget = !isOverBudget && rawBudgetPct >= 80;
  const budgetBarColor = isOverBudget ? "#C81E1E" : isWarnBudget ? "#B45309" : "#0F3D75";

  // --------------------------------------------------------------------------
  // 4-5. 사용자 · 입시 일정 · 감사 로그 · 임시 비밀번호 이벤트 핸들러
  // --------------------------------------------------------------------------

  /** 신규 사용자 등록 모달을 기본값으로 초기화해 연다. */
  const openAddUserModal = () => {
    userModalGenRef.current += 1;
    setEditingUser(null);
    setUName("");
    setUDept(CNSU_DEPARTMENTS[0]);
    setUEmail("");
    setURole("REQUESTER");
    setUserError(null);
    setUserErrorField(null);
    setUserModalOpen(true);
  };

  /**
   * 기존 사용자 정보 수정 모달을 연다.
   * `returnSelector`를 저장해 모달이 닫힐 때 해당 행의 수정 버튼으로 키보드 포커스가 돌아가게 한다.
   */
  const openEditUserModal = (u: UserSummary, returnSelector?: string) => {
    userModalGenRef.current += 1;
    setEditingUser(u);
    setUserModalReturnFocus(returnSelector);
    setUName(u.name);
    setUDept(u.dept);
    setUEmail(u.email);
    setURole(u.role);
    setUserError(null);
    setUserErrorField(null);
    setUserModalOpen(true);
  };

  // [자기 보호 & 최소 관리자 보호 가드]
  // 1) 본인 계정의 역할을 직접 강등/변경해 스스로 권한을 잃는 사고 방지 (`isEditingSelf`)
  // 2) 시스템 전체에 활성 관리자가 1명뿐일 때 역할을 변경해 포털이 관리 불능에 빠지는 사고 방지 (`isEditingLastAdmin`)
  const activeAdminCount = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE").length;
  const isEditingSelf = Boolean(editingUser && editingUser.id === currentUser.id);
  const isEditingLastAdmin = Boolean(
    editingUser &&
      editingUser.role === "ADMIN" &&
      editingUser.status === "ACTIVE" &&
      activeAdminCount <= 1,
  );
  const isRoleLocked = isEditingSelf || isEditingLastAdmin;

  /**
   * 입시 일정 기준일자 유효성 검증.
   * 형식(`YYYY-MM-DD`)과 연도 범위(2000~2100)뿐 아니라 `Date.UTC` 라운드트립 비교로
   * `2026-02-30`처럼 달력에 실제로 존재하지 않는 날짜까지 차단한다.
   */
  const validateScheduleDate = (raw: string): string | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
    if (!m) return "기준일자는 YYYY-MM-DD 형식의 올바른 날짜로 입력해 주세요.";
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y < 2000 || y > 2100) return "기준일자는 2000년~2100년 범위 내에서 입력해 주세요.";
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return "존재하지 않는 달력 날짜입니다.";
    const utc = new Date(Date.UTC(y, mo - 1, d));
    if (utc.getUTCFullYear() !== y || utc.getUTCMonth() + 1 !== mo || utc.getUTCDate() !== d) {
      return "존재하지 않는 달력 날짜입니다.";
    }
    return null;
  };

  /**
   * 사용자 추가 / 수정 모달 제출 핸들러.
   * - 수정 모드: 이름 검증 + 자기 보호/최소 관리자 보호 재확인 후 `updateUser` 호출.
   * - 신규 모드: `@cnsu.ac.kr` 엄격 형식(`..` 금지 포함) 검증 후 `addUser` 호출,
   *   서버가 발급한 1회용 임시 비밀번호가 있으면 확인 모달로 즉시 표시한다.
   */
  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingUserRef.current) return;
    setUserError(null);
    setUserErrorField(null);
    const trimmedName = uName.trim();
    if (!trimmedName) {
      setUserError("이름을 입력해 주세요.");
      setUserErrorField("name");
      return;
    }
    if (trimmedName.length > 60) {
      setUserError("이름은 60자 이내로 입력해 주세요.");
      setUserErrorField("name");
      return;
    }
    const modalGen = userModalGenRef.current;
    if (editingUser) {
      // UI Select가 disabled이더라도 DOM 조작이나 상태 어긋남에 대비해 제출 시점에도 이중 검증한다.
      if (isEditingSelf && uRole !== editingUser.role) {
        setUserError("본인 계정의 역할은 변경할 수 없습니다.");
        setUserErrorField("role");
        return;
      }
      if (isEditingLastAdmin && uRole !== "ADMIN") {
        setUserError("최소 1명의 활성 관리자가 필요합니다.");
        setUserErrorField("role");
        return;
      }
      submittingUserRef.current = true;
      setSubmittingUser(true);
      try {
        const ok = await updateUser(editingUser.id, {
          name: trimmedName,
          dept: uDept,
          role: isRoleLocked ? editingUser.role : uRole,
        });
        if (ok && modalGen === userModalGenRef.current) setUserModalOpen(false);
      } finally {
        submittingUserRef.current = false;
        setSubmittingUser(false);
      }
      return;
    }

    // 신규 사용자 교내 이메일 정규화 및 엄격 형식 검증
    const normEmail = uEmail.trim().toLowerCase();
    if (!normEmail) {
      setUserError("교내 이메일을 입력해 주세요.");
      setUserErrorField("email");
      return;
    }
    if (normEmail.length > 100) {
      setUserError("이메일 주소가 너무 깁니다. 100자 이내로 입력해 주세요.");
      setUserErrorField("email");
      return;
    }
    if (normEmail.includes("..") || !STRICT_CNSU_EMAIL_REGEX.test(normEmail)) {
      setUserError("충남도립대학교 교내 이메일(@cnsu.ac.kr) 형식만 등록할 수 있습니다.");
      setUserErrorField("email");
      return;
    }
    submittingUserRef.current = true;
    setSubmittingUser(true);
    try {
      const res = await addUser({ name: trimmedName, dept: uDept, email: normEmail, role: uRole });
      if (!res.ok) {
        if (modalGen === userModalGenRef.current) {
          setUserError(res.error ?? "사용자를 추가할 수 없습니다.");
          setUserErrorField(res.error?.includes("이메일") ? "email" : null);
        }
        return;
      }
      if (modalGen === userModalGenRef.current) {
        setUserModalOpen(false);
      }
      if (res.tempPassword) {
        // 계정마다 다른 1회용 임시 비밀번호를 비밀번호 초기화와 같은 창으로 한 번만 보여 줌
        setTempPwCopied(false);
        setIssuedTempPassword({ tempPassword: res.tempPassword, name: trimmedName, email: normEmail });
      }
    } finally {
      submittingUserRef.current = false;
      setSubmittingUser(false);
    }
  };

  /**
   * 신규 입시 일정 등록 제출 핸들러.
   * 기준일자가 오늘(KST) 이전이면 바로 저장하지 않고 `pendingPastSchedule` 확인 다이얼로그로 분기해 연도 오타를 방지한다.
   */
  const handleCreateSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingScheduleRef.current) return;
    setScError(null);
    const trimmed = scName.trim();
    if (!trimmed) {
      setScError("일정명을 입력해 주세요.");
      return;
    }
    if (!scDate) {
      setScError("기준일자를 선택해 주세요.");
      return;
    }
    const dateErr = validateScheduleDate(scDate);
    if (dateErr) {
      setScError(dateErr);
      return;
    }
    if (trimmed.length > 100) {
      setScError("일정명은 100자 이내로 입력해 주세요.");
      return;
    }
    if (scDate < todayKst) {
      // 과거 날짜는 즉시 등록하지 않고 2차 확인 모달에서 관리자가 의도한 입력인지 재확인
      setPendingPastSchedule({ mode: "create", name: trimmed, date: scDate });
      return;
    }
    submittingScheduleRef.current = true;
    setSubmittingSchedule(true);
    try {
      const ok = await addSchedule(trimmed, scDate);
      if (ok) {
        setScName("");
        setScDate("");
        setScError(null);
      }
    } finally {
      submittingScheduleRef.current = false;
      setSubmittingSchedule(false);
    }
  };

  /**
   * 기존 입시 일정 수정 제출 핸들러.
   * 신규 등록과 동일하게 과거 날짜 입력 시 2차 확인 다이얼로그(`pendingPastSchedule`)를 경유한다.
   */
  const handleSaveEditSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingEditScheduleRef.current || !editingSchedule) return;
    setEditScError(null);
    const trimmed = editScName.trim();
    if (!trimmed) {
      setEditScError("일정명을 입력해 주세요.");
      return;
    }
    if (!editScDate) {
      setEditScError("기준일자를 선택해 주세요.");
      return;
    }
    const dateErr = validateScheduleDate(editScDate);
    if (dateErr) {
      setEditScError(dateErr);
      return;
    }
    if (trimmed.length > 100) {
      setEditScError("일정명은 100자 이내로 입력해 주세요.");
      return;
    }
    if (editScDate < todayKst) {
      setPendingPastSchedule({
        mode: "edit",
        id: editingSchedule.id,
        name: trimmed,
        date: editScDate,
      });
      return;
    }
    const editGen = editScheduleGenRef.current;
    submittingEditScheduleRef.current = true;
    setSubmittingEditSchedule(true);
    try {
      const ok = await updateSchedule(editingSchedule.id, trimmed, editScDate);
      if (ok && editGen === editScheduleGenRef.current) {
        setEditingSchedule(null);
        setEditScError(null);
      }
    } finally {
      submittingEditScheduleRef.current = false;
      setSubmittingEditSchedule(false);
    }
  };

  /**
   * 현재 화면에 필터링된 감사 로그를 CSV로 내려받는다.
   * 서버에 아직 불러오지 않은 이전 페이지가 남아 있으면 토스트로 그 사실을 함께 안내한다.
   */
  const handleExportAuditCsv = () => {
    downloadCsv(
      "cnsu_audit_logs.csv",
      ["일시", "작업자", "작업 내용", "대상"],
      filteredAudits.map((a) => [a.createdAt, a.actor, a.action, a.target]),
    );
    showToast(
      canLoadMoreServerAudits
        ? `현재 불러온 변경 이력 중 ${filteredAudits.length}건을 CSV로 다운로드했습니다. (이전 이력이 더 있으면 먼저 추가로 불러와 주세요)`
        : `변경 이력 ${filteredAudits.length}건을 CSV로 다운로드했습니다.`,
      { type: "success" },
    );
  };

  /** 1회용 임시 비밀번호 복사 핸들러(HTTP 환경 등에서 클립보드 API 실패 시 수동 복사 안내). */
  const handleCopyTempPassword = async (tempPassword: string) => {
    const ok = await copyToClipboard(tempPassword);
    if (!ok) {
      setTempPwCopied(false);
      showToast("자동 복사에 실패했습니다. 화면의 임시 비밀번호를 직접 복사해 주세요.", {
        type: "warning",
      });
      return;
    }
    setTempPwCopied(true);
    showToast("임시 비밀번호를 복사했습니다.", { type: "success" });
  };

  // 입시 일정 기준일자 오름차순 정렬 및 상단 운영 요약 배너용 집계값
  const sortedSchedules = [...schedules].sort((a, b) => a.baseDate.localeCompare(b.baseDate));
  const lockedUsersCount = users.filter((u) => u.status === "LOCKED").length;
  const topQuotaDisplay = formatKlingQuota(klingQuota);

  // --------------------------------------------------------------------------
  // 4-6. 화면 렌더링 (상단 운영 배너 · 4개 탭 패널 · 모달/확인 다이얼로그)
  // --------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      {/* 상단 간결 운영 요약 배너 (v7.0: 비진단 탭에서 개발자용 Whisper/STUB 배지 제거) */}
      <section
        aria-label="실시간 운영 요약"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border hairline bg-white px-3 py-2 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:gap-2 sm:px-4 sm:py-3"
      >
        <span
          title={
            runtimeStatus?.appVersion
              ? `포털 ${PORTAL_META.version} · 백엔드 API ${runtimeStatus.appVersion}`
              : `포털 ${PORTAL_META.version}`
          }
          className="inline-flex items-center gap-1.5 font-bold text-[#0F172A]"
        >
          <Server className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
          {PORTAL_META.version}
        </span>
        <span className="hidden text-slate-300 sm:inline" aria-hidden="true">|</span>
        <button
          type="button"
          onClick={() => setTab("policy")}
          className={`tnum inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition sm:min-h-0 sm:py-0.5 ${
            isOverBudget
              ? "bg-red-50 text-[#B91C1C] hover:bg-red-100"
              : isWarnBudget
                ? "bg-amber-50 text-[#92400E] hover:bg-amber-100"
                : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]"
          }`}
        >
          <span>월 예산 {rawBudgetPct}%</span>
          <span className="hidden sm:inline">
            ({formatKrwApprox(totalSpent)} / {formatKrwApprox(policy.monthlyBudgetUsd)})
          </span>
        </button>
        {!isMockMode && klingQuota && klingQuota.state === "OK" && (
          <button
            type="button"
            onClick={() => setTab("diagnostics")}
            className={`tnum inline-flex min-h-11 cursor-pointer items-center rounded-full px-2.5 py-1 font-semibold sm:min-h-0 sm:py-0.5 ${
              topQuotaDisplay.tone === "warn"
                ? "bg-amber-50 text-[#92400E]"
                : "bg-emerald-50 text-[#157347]"
            }`}
          >
            <span>잔여 크레딧 {topQuotaDisplay.text}</span>
          </button>
        )}
        {runtimeStatus && runtimeStatus.scheduler.failedJobs > 0 && (
          <Link
            href="/requests?status=FAILED"
            className="tnum inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 font-semibold text-[#B91C1C] hover:bg-red-100 sm:ml-auto sm:min-h-0 sm:py-0.5"
          >
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            실패 작업 {runtimeStatus.scheduler.failedJobs}건 →
          </Link>
        )}
        {lockedUsersCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setTab("users", false, () => {
                setUserQuery("");
                setUserRoleFilter("ALL");
                setUserStatusFilter("LOCKED");
              });
            }}
            className={`inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-[#92400E] hover:bg-amber-100 sm:min-h-0 sm:py-0.5 ${
              !(runtimeStatus && runtimeStatus.scheduler.failedJobs > 0) ? "sm:ml-auto" : ""
            }`}
          >
            <LockOpen className="h-3 w-3" aria-hidden="true" />
            <span>잠금 {lockedUsersCount}건</span>
            <span className="hidden sm:inline">확인</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
      </section>

      {/* 페이지 헤더 & KWCAG 접근성 4탭 목록 (v7.0: 6탭 → 4탭 통합) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-center gap-5 sm:gap-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">시스템 설정</h1>
          <div
            role="tablist"
            aria-label="시스템 설정 탭"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium"
          >
            {(
              [
                { id: "users", label: `사용자 (${users.length})` },
                { id: "content", label: `템플릿 · 공식 사진` },
                { id: "policy", label: "예산 · 정책 · 권한" },
                { id: "diagnostics", label: "시스템 상태 · 일정 · 이력" },
              ] as const
            ).map((t) => {
              const selected = tab === t.id;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  id={`settings-tab-${t.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`settings-panel-${t.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, t.id)}
                  className={`inline-flex min-h-11 cursor-pointer items-center whitespace-nowrap sm:min-h-0 sm:pb-1 ${
                    selected
                      ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                      : "text-[#475569] hover:text-[#0F172A]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab === "users" && (
          <button
            id="add-user-btn"
            type="button"
            onClick={() => {
              setUserModalReturnFocus("#add-user-btn");
              openAddUserModal();
            }}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:min-h-10"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            사용자 추가
          </button>
        )}
      </div>

      {/* ==================== TAB 1: 사용자 계정 관리 ==================== */}
      {tab === "users" && (
        <div
          id="settings-panel-users"
          role="tabpanel"
          aria-labelledby="settings-tab-users"
          className="space-y-4"
        >
          {/* 사용자 검색 · 역할 드롭다운 · 상태 필터 칩 바 */}
          <div className="surface-panel flex flex-col gap-3 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <label htmlFor="user-search-input" className="sr-only">
                  사용자 이름, 이메일, 학과 검색
                </label>
                <input
                  id="user-search-input"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="이름 · 이메일 · 학과 검색"
                  className="h-11 w-full rounded-lg border hairline-strong bg-white pr-3 pl-8 text-xs focus:border-[#0F3D75] sm:h-9"
                />
              </div>
              <div className="w-32">
                <label htmlFor="user-role-filter" className="sr-only">
                  역할 필터
                </label>
                <Select
                  id="user-role-filter"
                  aria-label="역할 필터"
                  compact
                  wrapperClassName="w-full"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as UserRole | "ALL")}
                >
                  <option value="ALL">전체 역할</option>
                  <option value="REQUESTER">요청자</option>
                  <option value="REVIEWER">검수자</option>
                  <option value="ADMIN">관리자</option>
                </Select>
              </div>
            </div>
            <div
              role="group"
              aria-label="사용자 상태 필터"
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              {(
                [
                  { id: "ALL", label: `전체 ${users.length}` },
                  { id: "ACTIVE", label: `활성 ${users.filter((u) => u.status === "ACTIVE").length}` },
                  { id: "LOCKED", label: `잠금됨 ${lockedUsersCount}` },
                  { id: "INACTIVE", label: `비활성 ${users.filter((u) => u.status === "INACTIVE").length}` },
                ] as const
              ).map((st) => {
                const active = userStatusFilter === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUserStatusFilter(st.id)}
                    className={`tnum min-h-11 cursor-pointer rounded-full px-3 font-semibold transition sm:h-8 sm:min-h-0 ${
                      active
                        ? "bg-[#0F3D75] text-white"
                        : st.id === "LOCKED" && lockedUsersCount > 0
                          ? "border border-amber-300 bg-amber-50 text-[#92400E] hover:bg-amber-100"
                          : "border hairline bg-white text-[#475569] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!isMockMode && domainErrors.users && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E]"
            >
              <span>사용자 목록을 불러오지 못했습니다. 다시 시도해 주세요.</span>
              <button
                type="button"
                onClick={() => void refreshServerData(true)}
                className="min-h-11 cursor-pointer rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-8 sm:min-h-0"
              >
                다시 불러오기
              </button>
            </div>
          )}

          {filteredUsers.length === 0 ? (
            <div className="surface-panel space-y-2.5 p-8 text-center text-sm text-[#475569]">
              <p>조건에 맞는 사용자가 없습니다.</p>
              <button
                type="button"
                onClick={() => {
                  setUserQuery("");
                  setUserRoleFilter("ALL");
                  setUserStatusFilter("ALL");
                }}
                className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#F8FAFC] sm:h-9 sm:min-h-0"
              >
                필터 초기화
              </button>
            </div>
          ) : (
            <>
          {/* 모바일·태블릿용 사용자 카드 목록 (< lg: 터치 기기 44px 타깃 보호) */}
          <div className="space-y-3 lg:hidden">
            {filteredUsers.map((u) => {
              const isSelf = u.id === currentUser.id;
              const isLastActiveAdmin =
                u.role === "ADMIN" && u.status === "ACTIVE" && activeAdminCount <= 1;
              return (
                <div key={u.id} className="surface-panel space-y-3 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1 font-bold text-[#0F172A]">
                        <span className="max-w-[200px] truncate" title={u.name}>
                          {u.name}
                        </span>
                        <span className="text-xs font-medium text-[#475569]">· {u.dept}</span>
                        {isSelf && (
                          <span className="rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[0.625rem] font-semibold text-[#0F3D75]">
                            나
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[#64748B]">{u.email}</div>
                    </div>
                    <span className="shrink-0 rounded bg-[#EEF2F6] px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                      {ROLE_LABEL[u.role]}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor:
                            u.status === "ACTIVE"
                              ? "#157347"
                              : u.status === "LOCKED"
                                ? "#C81E1E"
                                : "#64748B",
                        }}
                      />
                      {u.status === "ACTIVE"
                        ? "활성"
                        : u.status === "LOCKED"
                          ? "잠금됨 (5회)"
                          : "비활성"}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        id={`edit-user-mobile-btn-${u.id}`}
                        type="button"
                        aria-label={`${u.name} 정보 수정`}
                        onClick={() => openEditUserModal(u, `#edit-user-mobile-btn-${u.id}`)}
                        className="min-h-11 cursor-pointer rounded-md border hairline-strong px-3 py-1 font-semibold"
                      >
                        수정
                      </button>
                      {u.status === "LOCKED" && (
                        <button
                          type="button"
                          disabled={unlockingUserIds.has(u.id)}
                          aria-label={`${u.name} 계정 잠금 해제`}
                          onClick={() => void handleUnlockUser(u.id)}
                          className="min-h-11 cursor-pointer rounded-md border border-amber-300 bg-amber-50 px-3 py-1 font-semibold text-[#92400E] hover:bg-amber-100 disabled:opacity-45"
                        >
                          {unlockingUserIds.has(u.id) ? "해제 중…" : "잠금 해제"}
                        </button>
                      )}
                      {!isSelf && u.status !== "INACTIVE" && (
                        <button
                          type="button"
                          aria-label={`${u.name} 비밀번호 초기화`}
                          onClick={() => setPendingResetUser(u)}
                          className="min-h-11 cursor-pointer rounded-md border hairline-strong px-3 py-1 font-semibold"
                        >
                          비밀번호 초기화
                        </button>
                      )}
                      {!isSelf && !isLastActiveAdmin && (
                        <button
                          type="button"
                          aria-label={`${u.name} 계정 ${u.status === "INACTIVE" ? "활성화" : "비활성화"}`}
                          onClick={() => setPendingToggleUser(u)}
                          className={`min-h-11 cursor-pointer rounded-md border px-3 py-1 font-semibold ${
                            u.status === "INACTIVE"
                              ? "border-[#157347]/30 text-[#157347]"
                              : "border-red-200 text-[#C81E1E]"
                          }`}
                        >
                          {u.status === "INACTIVE" ? "활성화" : "비활성화"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 데스크톱용 사용자 테이블 (>= lg, 우측 관리 열 고정) */}
          <div className="surface-panel hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">포털 사용자 계정 목록</caption>
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    이름 · 부서
                  </th>
                  <th scope="col" className="hidden px-4 py-3.5 font-medium xl:table-cell">
                    이메일
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">
                    역할
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">
                    상태
                  </th>
                  <th
                    scope="col"
                    className="hidden whitespace-nowrap px-4 py-3.5 font-medium lg:table-cell"
                  >
                    최근 로그인
                  </th>
                  <th
                    scope="col"
                    className="sticky-action-col whitespace-nowrap bg-[#F8FAFC] px-4 py-3.5 text-right font-medium"
                  >
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isLastActiveAdmin =
                    u.role === "ADMIN" && u.status === "ACTIVE" && activeAdminCount <= 1;
                  return (
                    <tr key={u.id} className="group hover:bg-[#F8FAFC]">
                      <td className="max-w-[240px] px-4 py-3.5">
                        <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                          <span className="max-w-[180px] truncate" title={u.name}>
                            {u.name}
                          </span>
                          {isSelf && (
                            <span className="shrink-0 rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[0.625rem] font-semibold text-[#0F3D75]">
                              나
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-[#64748B]">{u.dept}</div>
                        <div className="mt-0.5 truncate text-xs text-[#64748B] xl:hidden">{u.email}</div>
                      </td>
                      <td className="hidden max-w-[15rem] truncate px-4 py-3.5 text-[0.8125rem] text-[#475569] xl:table-cell">
                        {u.email}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[0.8125rem] font-medium">
                        {ROLE_LABEL[u.role]}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[0.8125rem]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor:
                                u.status === "ACTIVE"
                                  ? "#157347"
                                  : u.status === "LOCKED"
                                    ? "#C81E1E"
                                    : "#64748B",
                            }}
                          />
                          {u.status === "ACTIVE"
                            ? "활성"
                            : u.status === "LOCKED"
                              ? "잠금됨 (5회)"
                              : "비활성"}
                        </span>
                      </td>
                      <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569] lg:table-cell">
                        {u.lastLoginAt}
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[0.8125rem] group-hover:bg-[#F8FAFC]">
                        <div className="inline-flex items-center gap-1.5 lg:gap-2">
                          <button
                            id={`edit-user-btn-${u.id}`}
                            type="button"
                            aria-label={`${u.name} 정보 수정`}
                            onClick={() => openEditUserModal(u, `#edit-user-btn-${u.id}`)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            수정
                          </button>
                          {u.status === "LOCKED" && (
                            <button
                              type="button"
                              disabled={unlockingUserIds.has(u.id)}
                              aria-label={`${u.name} 계정 잠금 해제`}
                              onClick={() => void handleUnlockUser(u.id)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 font-semibold text-[#92400E] hover:bg-amber-100 disabled:opacity-45"
                            >
                              <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              {unlockingUserIds.has(u.id) ? "해제 중…" : "잠금 해제"}
                            </button>
                          )}
                          {/* 자기 보호: 본인 계정이나 비활성 계정에는 비밀번호 초기화 버튼을 노출하지 않음 */}
                          {!isSelf && u.status !== "INACTIVE" && (
                            <button
                              type="button"
                              aria-label={`${u.name} 비밀번호 초기화`}
                              onClick={() => setPendingResetUser(u)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                            >
                              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden xl:inline">비밀번호 초기화</span>
                              <span className="xl:hidden">초기화</span>
                            </button>
                          )}
                          {/* 자기 보호 & 최소 관리자 보호: 잠긴 계정도 잠금 해제 없이 즉시 비활성화 가능 */}
                          {!isSelf && !isLastActiveAdmin && (
                            <button
                              type="button"
                              aria-label={`${u.name} 계정 ${u.status === "INACTIVE" ? "활성화" : "비활성화"}`}
                              onClick={() => setPendingToggleUser(u)}
                              className={`inline-flex h-8 cursor-pointer items-center rounded-lg border px-2.5 font-medium transition ${
                                u.status === "INACTIVE"
                                  ? "border-[#157347]/30 bg-white text-[#157347] hover:bg-emerald-50"
                                  : "border-red-200 bg-white text-[#C81E1E] hover:bg-red-50"
                              }`}
                            >
                              <span>{u.status === "INACTIVE" ? "계정 활성화" : "계정 비활성화"}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 2: 템플릿 · 공식 사진함 통합 ==================== */}
      {tab === "content" && (
        <div
          id="settings-panel-content"
          role="tabpanel"
          aria-labelledby="settings-tab-content"
          className="space-y-4"
        >
          <div
            role="group"
            aria-label="콘텐츠 자산 분류"
            className="inline-flex rounded-xl bg-[#EEF2F6] p-1 text-xs font-semibold"
          >
            <button
              type="button"
              aria-pressed={contentSubTab === "presets"}
              onClick={() => setContentSubTab("presets")}
              className={`min-h-10 sm:min-h-0 cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
                contentSubTab === "presets"
                  ? "bg-white text-[#0F3D75] shadow-xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              시나리오 템플릿 ({scenarioPresets.length})
            </button>
            <button
              type="button"
              aria-pressed={contentSubTab === "photos"}
              onClick={() => setContentSubTab("photos")}
              className={`min-h-10 sm:min-h-0 cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
                contentSubTab === "photos"
                  ? "bg-white text-[#0F3D75] shadow-xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              공식 사진함
            </button>
          </div>

          {contentSubTab === "presets" ? (
            <div className="space-y-4">
              {!isMockMode && domainErrors.presets && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
                >
                  <span>시나리오 템플릿 목록을 서버에서 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.</span>
                  <button
                    type="button"
                    onClick={() => void refreshServerData(true)}
                    className="cursor-pointer rounded-lg border border-rose-300 bg-white px-3 py-1 font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    다시 불러오기
                  </button>
                </div>
              )}
              <ScenarioPresetsPanel
                presets={scenarioPresets}
                onAdd={addScenarioPreset}
                onUpdate={updateScenarioPreset}
                onDelete={deleteScenarioPreset}
                onUploadPhoto={uploadPhoto}
              />
            </div>
          ) : (
            <CampusPhotosAdminPanel isMockMode={isMockMode} />
          )}
        </div>
      )}

      {/* ==================== TAB 4 내부 접이식 입시 일정·자동 초안 예약 섹션 (구 ?tab=schedules 호환) ==================== */}
      {tab === "diagnostics" && (
        <section className="surface-panel overflow-hidden">
          <button
            type="button"
            aria-expanded={schedulesSectionOpen}
            onClick={() => setSchedulesSectionOpen((v) => !v)}
            className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 bg-[#F8FAFC] px-5 py-3.5 text-left transition hover:bg-[#F1F5F9]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[#0F172A]">
                입시 일정 · 자동 초안 예약 (선택 관리)
              </span>
              <span className="tnum rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#475569] ring-1 ring-slate-200">
                일정 {schedules.length}건 · 예약 {triggers.length}건
              </span>
            </div>
            <span className="text-xs font-semibold text-[#0F3D75]">
              {schedulesSectionOpen ? "접기 ▴" : "펼치기 ▾"}
            </span>
          </button>
          {schedulesSectionOpen && (
        <div
          id="settings-panel-schedules"
          className="space-y-5 border-t hairline p-5"
        >
          <form
            noValidate
            onSubmit={handleCreateSchedule}
            className="surface-panel space-y-3 p-5 text-sm"
          >
            <h2 className="sr-only">입시 일정 등록</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[200px] flex-1">
                <label
                  htmlFor="new-sc-name"
                  className="mb-1 block text-xs font-medium text-[#475569]"
                >
                  일정명
                </label>
                <input
                  id="new-sc-name"
                  required
                  maxLength={100}
                  value={scName}
                  aria-invalid={Boolean(scError && scError.includes("일정명"))}
                  aria-describedby={scError ? "new-sc-error" : undefined}
                  onChange={(e) => {
                    setScName(e.target.value);
                    if (scError) setScError(null);
                  }}
                  placeholder="예: 2027 정시 추가모집"
                  className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
                />
              </div>
              <div className="w-full sm:w-auto">
                <label
                  htmlFor="new-sc-date"
                  className="mb-1 block text-xs font-medium text-[#475569]"
                >
                  기준일자
                </label>
                <input
                  id="new-sc-date"
                  required
                  type="date"
                  min="2000-01-01"
                  max="2100-12-31"
                  value={scDate}
                  aria-invalid={Boolean(scError && !scError.includes("일정명"))}
                  aria-describedby={scError ? "new-sc-error" : undefined}
                  onChange={(e) => {
                    setScDate(e.target.value);
                    if (scError) setScError(null);
                  }}
                  className={`tnum h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] sm:w-auto ${
                    isNewSchedulePast ? "border-amber-400 bg-amber-50/40" : "hairline-strong bg-white"
                  }`}
                />
              </div>
              <button
                id="add-schedule-btn"
                type="submit"
                disabled={submittingSchedule}
                className="h-10 w-full cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {submittingSchedule ? "등록 중…" : "일정 등록"}
              </button>
            </div>
            {scError && (
              <p id="new-sc-error" role="alert" className="text-xs font-medium text-[#C81E1E]">
                {scError}
              </p>
            )}
            {isNewSchedulePast && (
              <p role="status" className="text-xs font-medium text-[#B45309]">
                {`선택한 기준일자(${scDate})는 오늘(${todayKst})보다 이전 날짜입니다. 등록 시 확인 창이 표시됩니다.`}
              </p>
            )}
          </form>

          {!isMockMode && domainErrors.schedules && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E]"
            >
              <span>입시 일정 목록을 불러오지 못했습니다. 다시 시도해 주세요.</span>
              <button
                type="button"
                onClick={() => void refreshServerData(true)}
                className="min-h-11 cursor-pointer rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-8 sm:min-h-0"
              >
                다시 불러오기
              </button>
            </div>
          )}

          {/* 모바일·태블릿용 입시 일정 카드 목록 (< lg) */}
          <div className="space-y-3 lg:hidden">
            {sortedSchedules.length === 0 ? (
              <div className="surface-panel p-8 text-center text-sm text-[#4B5563]">
                등록된 입시 일정이 없습니다.
              </div>
            ) : (
              sortedSchedules.map((sc) => {
                const linkedActive = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
                const linkedTotal = triggers.filter((t) => t.scheduleId === sc.id).length;
                const isPast = sc.baseDate < todayKst;
                return (
                  <div
                    key={sc.id}
                    className={`surface-panel space-y-2.5 p-4 text-sm ${isPast ? "bg-slate-50/70" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-semibold text-[#0F172A]">
                        <span className={`break-words ${isPast ? "text-[#475569]" : ""}`}>{sc.name}</span>
                        {isPast && (
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#475569]">
                            종료됨
                          </span>
                        )}
                      </div>
                      <span
                        className={`tnum shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                          isPast
                            ? "bg-slate-200 text-[#475569]"
                            : "bg-[#EEF2F6] text-[#0F3D75]"
                        }`}
                      >
                        {sc.baseDate}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t hairline pt-2.5 text-xs">
                      <span className="tnum text-[#475569]">
                        {`연결 규칙: 활성 ${linkedActive}건 (전체 ${linkedTotal}건)`}
                      </span>
                      <div className="inline-flex items-center gap-2">
                        <button
                          id={`edit-schedule-mobile-btn-${sc.id}`}
                          type="button"
                          aria-label={`${sc.name} 일정 수정`}
                          onClick={() => {
                            editScheduleGenRef.current += 1;
                            setEditScheduleReturnFocus(`#edit-schedule-mobile-btn-${sc.id}`);
                            setEditingSchedule(sc);
                            setEditScName(sc.name);
                            setEditScDate(sc.baseDate);
                            setEditScError(null);
                          }}
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border hairline-strong px-3 py-1 font-semibold text-[#0F3D75]"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          수정
                        </button>
                        <button
                          type="button"
                          disabled={linkedTotal > 0}
                          title={
                            linkedTotal > 0
                              ? `연결된 초안 예약 ${linkedTotal}건을 먼저 삭제하거나 다른 일정으로 변경해 주세요.`
                              : undefined
                          }
                          aria-label={`${sc.name} 일정 삭제`}
                          onClick={() => setPendingDeleteSchedule(sc)}
                          className="min-h-11 cursor-pointer rounded-md border border-red-200 px-3 py-1 font-semibold text-[#C81E1E] disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-[#64748B]"
                        >
                          {linkedTotal > 0 ? `예약 ${linkedTotal}건 연결됨` : "삭제"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 데스크톱용 입시 일정 목록 테이블 (>= lg) */}
          <div className="surface-panel hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <caption className="sr-only">입시 주요 일정 목록</caption>
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    일정명
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">
                    기준일자
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">
                    연결 규칙
                  </th>
                  <th
                    scope="col"
                    className="sticky-action-col whitespace-nowrap bg-[#F8FAFC] px-4 py-3.5 text-right font-medium"
                  >
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {sortedSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-10 text-center text-sm text-[#475569]">
                      등록된 입시 일정이 없습니다. 위 입력창에서 주요 일정을 추가해 주세요.
                    </td>
                  </tr>
                ) : (
                  sortedSchedules.map((sc) => {
                  const linkedActive = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
                  const linkedTotal = triggers.filter((t) => t.scheduleId === sc.id).length;
                  const isPast = sc.baseDate < todayKst;
                  return (
                    <tr
                      key={sc.id}
                      className={`group hover:bg-[#F8FAFC] ${isPast ? "bg-slate-50/40" : ""}`}
                    >
                      <td className="px-4 py-3.5 font-semibold text-[#0F172A]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`break-words ${isPast ? "text-[#475569]" : ""}`}>{sc.name}</span>
                          {isPast && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#475569]">
                              종료됨
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                        {sc.baseDate}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                        {`활성 ${linkedActive}건 (전체 ${linkedTotal}건)`}
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[0.8125rem] group-hover:bg-[#F8FAFC]">
                        <div className="inline-flex items-center gap-3">
                          <button
                            id={`edit-schedule-btn-${sc.id}`}
                            type="button"
                            aria-label={`${sc.name} 일정 수정`}
                            onClick={() => {
                              editScheduleGenRef.current += 1;
                              setEditScheduleReturnFocus(`#edit-schedule-btn-${sc.id}`);
                              setEditingSchedule(sc);
                              setEditScName(sc.name);
                              setEditScDate(sc.baseDate);
                              setEditScError(null);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#0F3D75] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            수정
                          </button>
                          <button
                            type="button"
                            disabled={linkedTotal > 0}
                            title={
                              linkedTotal > 0
                                ? `연결된 초안 예약 ${linkedTotal}건을 먼저 삭제하거나 다른 일정으로 변경해 주세요.`
                                : undefined
                            }
                            aria-label={`${sc.name} 일정 삭제`}
                            onClick={() => setPendingDeleteSchedule(sc)}
                            className="cursor-pointer font-medium text-[#C81E1E] hover:underline disabled:cursor-not-allowed disabled:text-[#64748B] disabled:no-underline"
                          >
                            {linkedTotal > 0 ? `예약 ${linkedTotal}건 연결` : "삭제"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>

          <AutoTriggersPanel />
        </div>
          )}
        </section>
      )}

      {/* ==================== TAB 3: 예산 · 정책 · 권한 ==================== */}
      {tab === "policy" && (
        <div
          id="settings-panel-policy"
          role="tabpanel"
          aria-labelledby="settings-tab-policy"
          className="space-y-6"
        >
          {/* 상단 2열 균형 배치 (좌측 5열: 당월 비용 + 정책 폼 / 우측 7열: 역할별 권한 매트릭스) */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-5">
              {/* 당월(KST) AI 실발생 비용 집행률 카드 */}
              <div className="surface-panel space-y-3 p-6 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-[#0F172A]">
                      이번 달 AI 비용 ({currentMonthPrefix})
                    </h2>
                    {isOverBudget && (
                      <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-bold text-[#B91C1C]">
                        예산 초과
                      </span>
                    )}
                    {isWarnBudget && (
                      <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#B45309]">
                        80% 경고
                      </span>
                    )}
                  </div>
                  <div className="tnum text-right">
                    <span
                      className="text-base font-bold"
                      style={{ color: budgetBarColor }}
                    >
                      {formatKrwApprox(totalSpent)}
                    </span>
                    <span className="text-xs font-medium text-[#475569]">
                      {" "}
                      / {formatKrwApprox(policy.monthlyBudgetUsd)} ({rawBudgetPct}%)
                    </span>
                  </div>
                </div>
                <div
                  role="progressbar"
                  aria-label="이번 달 AI 예산 집행률"
                  aria-valuenow={budgetBarPct}
                  aria-valuetext={`${rawBudgetPct}%`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]"
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${budgetBarPct}%`, backgroundColor: budgetBarColor }}
                  />
                </div>
                <div className="tnum flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span>
                    달러 기준 {formatUsd(totalSpent)} / {formatUsd(policy.monthlyBudgetUsd)} (당월 실발생 기준)
                  </span>
                  <span>{EXCHANGE_RATE_LABEL}</span>
                </div>
                <div className="rounded-lg border hairline bg-[#F8FAFC] px-3.5 py-2.5 text-xs leading-relaxed text-[#475569]">
                  대본 상담·한국어 음성·자막 재합성은 <strong className="text-[#157347]">무료(0원)</strong>이며,
                  실제 AI 영상 생성 시에만 요금이 발생합니다.
                  <details className="mt-1.5 text-[0.6875rem] text-[#64748B]">
                    <summary className="cursor-pointer select-none font-semibold text-[#0F3D75] hover:underline">
                      화질별 상세 단가 기준 보기
                    </summary>
                    <p className="mt-1.5 leading-relaxed">
                      일반 화질(720p): 초당 $0.157 (15초 약 3,300원 · 30초 약 6,600원) / 고화질(1080p): 초당 $0.235
                      (15초 약 4,900원 · 30초 약 9,900원) / 초안 테스트(Flash 720p): 초당 $0.094.
                    </p>
                  </details>
                </div>
              </div>

              {/* 서버 정책 로드 실패 시 기본값 덮어쓰기를 차단하고 재시도 패널 표시 */}
              {!isMockMode && !policyLoaded ? (
                <div
                  role="alert"
                  className="surface-panel space-y-3 border-amber-200 bg-amber-50/70 p-6 text-sm text-[#92400E]"
                >
                  <div className="font-bold">서버 정책을 불러오지 못해 수정이 잠겨 있습니다</div>
                  <p className="text-xs leading-relaxed">
                    최신 정책을 불러오지 않은 상태에서 저장하면 운영 예산 한도와 AI 표기 설정이 기본값으로 덮어씌워질 수 있습니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshServerData(true)}
                    className="min-h-11 cursor-pointer rounded-lg border border-amber-300 bg-white px-4 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-9 sm:min-h-0"
                  >
                    서버 정책 다시 불러오기
                  </button>
                </div>
              ) : (
                <>
                  {policyOutdatedByServer && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-[#0F3D75]"
                    >
                      <span>서버 정책이 새로 갱신되었습니다. 편집 중인 값은 보호되고 있습니다.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSyncedPolicyKey(latestPolicyFormKey);
                          setPolicyDirty(false);
                        }}
                        className="cursor-pointer font-bold underline"
                      >
                        최신 서버값 불러오기
                      </button>
                    </div>
                  )}
                  <PolicyForm
                    key={syncedPolicyKey}
                    policy={policy}
                    onSave={handleUpdatePolicy}
                    externalSaving={savingPolicy}
                    onDirtyChange={setPolicyDirty}
                  />
                </>
              )}
            </div>

            <div className="lg:col-span-7">
              {!isMockMode && !policyLoaded ? (
                <div className="surface-panel space-y-2 p-6 text-sm text-[#475569]">
                  <div className="font-bold text-[#0F172A]">역할별 권한 설정 대기 중</div>
                  <p className="text-xs">서버 정책이 정상 로드되면 역할별 권한 매트릭스를 안전하게 편집할 수 있습니다.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {rbacOutdatedByServer && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-[#0F3D75]"
                    >
                      <span>서버 권한 설정이 새로 갱신되었습니다. 편집 중인 체크박스는 보호되고 있습니다.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSyncedRbacKey(latestRbacFormKey);
                          setRbacDirty(false);
                        }}
                        className="cursor-pointer font-bold underline"
                      >
                        최신 서버값 불러오기
                      </button>
                    </div>
                  )}
                  <RolePermissionMatrixCard
                    key={syncedRbacKey}
                    policy={policy}
                    onSave={handleUpdatePolicy}
                    externalSaving={savingPolicy}
                    onDirtyChange={setRbacDirty}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: 서버 진단 · 변경 이력 ==================== */}
      {tab === "diagnostics" && (
        <div
          id="settings-panel-diagnostics"
          role="tabpanel"
          aria-labelledby="settings-tab-diagnostics"
          className="space-y-6"
        >
          {/* 풀폭 AI · 서버 런타임 진단 카드 (부모가 이미 조회한 초기 상태를 넘겨 중복 호출 방지) */}
          <SystemRuntimeCard
            isMockMode={isMockMode}
            initialStatus={runtimeStatus}
            initialQuota={klingQuota}
            initialLoading={runtimeLoading}
            initialError={
              runtimeLoadFailed
                ? "서버 런타임 상태를 불러오지 못했습니다. 백엔드 연결을 확인해 주세요."
                : null
            }
            skipInitialFetch={!isMockMode}
            onRuntimeChange={handleRuntimeChange}
          />

          {/* 풀폭 감사 로그(변경 이력) 탐색기 — 검색 · 카테고리 필터 · 클라이언트/서버 이중 페이지네이션 · CSV 내보내기 */}
          <div className="surface-panel space-y-4 p-6 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F172A]">
                변경 이력 ({filteredAudits.length})
              </h2>
              <button
                type="button"
                disabled={filteredAudits.length === 0}
                onClick={handleExportAuditCsv}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:min-h-0 sm:px-2.5"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                이력 CSV
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <label htmlFor="audit-search" className="sr-only">
                  변경 이력 검색
                </label>
                <input
                  id="audit-search"
                  value={auditQuery}
                  onChange={(e) => {
                    setAuditQuery(e.target.value);
                    setAuditPage(1);
                  }}
                  placeholder="작업자·작업 내용·대상 검색"
                  className="h-11 w-full rounded-lg border hairline-strong px-3 text-[0.8125rem] focus:border-[#0F3D75] sm:h-9"
                />
              </div>
              <div className="sm:w-36">
                <label htmlFor="audit-category" className="sr-only">
                  변경 이력 분류 필터
                </label>
                <Select
                  id="audit-category"
                  aria-label="변경 이력 분류 필터"
                  compact
                  wrapperClassName="w-full"
                  value={auditCategory}
                  onChange={(e) => {
                    setAuditCategory(e.target.value as AuditCategory);
                    setAuditPage(1);
                  }}
                >
                  {AUDIT_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="divide-y divide-hairline text-[0.8125rem]">
              {visibleAudits.length === 0 ? (
                <div className="py-6 text-center text-[#475569]">일치하는 변경 이력이 없습니다.</div>
              ) : (
                visibleAudits.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#0F172A]">{a.action}</span>
                      <span className="ml-1.5 text-[#475569]">· {formatAuditTargetLabel(a.target)}</span>
                    </div>
                    <span className="tnum shrink-0 text-xs text-[#64748B]">
                      {a.actor} · {a.createdAt}
                    </span>
                  </div>
                ))
              )}
            </div>

            {(auditTotalPages > 1 || canLoadMoreServerAudits) && (
              <div className="tnum flex flex-wrap items-center justify-center gap-1.5 pt-1 text-xs">
                {auditTotalPages > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={safeAuditPage <= 1}
                      onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                      className="min-h-11 cursor-pointer rounded-md border hairline-strong bg-white px-3 font-medium disabled:opacity-40 sm:h-8 sm:min-h-0 sm:px-2.5"
                    >
                      이전
                    </button>
                    <span className="px-2 text-[#475569]">
                      {safeAuditPage} / {auditTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeAuditPage >= auditTotalPages}
                      onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                      className="min-h-11 cursor-pointer rounded-md border hairline-strong bg-white px-3 font-medium disabled:opacity-40 sm:h-8 sm:min-h-0 sm:px-2.5"
                    >
                      다음
                    </button>
                  </>
                )}
                {canLoadMoreServerAudits && (
                  <button
                    type="button"
                    disabled={loadingMoreAudits}
                    onClick={() => void handleLoadMoreAudits()}
                    className="min-h-11 cursor-pointer rounded-md border hairline-strong bg-[#F8FAFC] px-3 font-semibold text-[#0F3D75] hover:bg-[#EEF2F6] disabled:opacity-45 sm:h-8 sm:min-h-0 sm:px-2.5"
                  >
                    {loadingMoreAudits ? "불러오는 중…" : "이전 이력 더 불러오기"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 모달 및 보안 확인 다이얼로그 영역 ==================== */}

      {/* 사용자 추가 / 정보 수정 모달 (제출 중 닫힘 차단 + 기존 비표준 학과명 보존 옵션 포함) */}
      <Modal
        open={userModalOpen}
        onClose={() => {
          if (submittingUserRef.current) return;
          userModalGenRef.current += 1;
          setUserModalOpen(false);
        }}
        preventClose={submittingUser}
        title={editingUser ? "사용자 정보 수정" : "사용자 추가"}
        returnFocusSelector={userModalReturnFocus}
      >
        <form noValidate onSubmit={handleSaveUser} className="space-y-4 text-sm">
          <div>
            <label htmlFor="u-name" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              이름
            </label>
            <input
              id="u-name"
              required
              maxLength={60}
              value={uName}
              aria-invalid={Boolean(userError && userErrorField === "name")}
              aria-describedby={userError ? "u-modal-error" : undefined}
              onChange={(e) => {
                setUName(e.target.value);
                if (userError) {
                  setUserError(null);
                  setUserErrorField(null);
                }
              }}
              placeholder="이름"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
          </div>
          <div>
            <label htmlFor="u-dept" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              소속 학과 · 부서
            </label>
            <Select
              id="u-dept"
              aria-label="소속 학과 · 부서"
              wrapperClassName="w-full"
              value={uDept}
              onChange={(e) => setUDept(e.target.value)}
            >
              {uDept && !(CNSU_DEPARTMENTS as readonly string[]).includes(uDept) && (
                <option value={uDept}>{uDept} (기존 소속)</option>
              )}
              {CNSU_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="u-email" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              교내 이메일
            </label>
            <input
              id="u-email"
              required
              maxLength={100}
              type="email"
              disabled={Boolean(editingUser)}
              value={uEmail}
              aria-invalid={Boolean(userError && userErrorField === "email" && !editingUser)}
              aria-describedby={userError ? "u-modal-error" : undefined}
              onChange={(e) => {
                setUEmail(e.target.value);
                setUserError(null);
                setUserErrorField(null);
              }}
              placeholder="name@cnsu.ac.kr"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75] disabled:bg-[#F8FAFC] disabled:text-[#4B5563]"
            />
            {editingUser && (
              <p className="mt-1 text-xs text-[#64748B]">
                계정 식별용 교내 이메일은 생성 후 변경할 수 없습니다.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="u-role" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              역할
            </label>
            <Select
              id="u-role"
              aria-label="역할"
              wrapperClassName="w-full"
              disabled={isRoleLocked}
              aria-invalid={Boolean(userError && userErrorField === "role")}
              aria-describedby={userError ? "u-modal-error" : undefined}
              value={uRole}
              onChange={(e) => {
                setURole(e.target.value as UserRole);
                setUserError(null);
                setUserErrorField(null);
              }}
            >
              <option value="REQUESTER">요청자</option>
              <option value="REVIEWER">검수자</option>
              <option value="ADMIN">관리자</option>
            </Select>
            {isRoleLocked && (
              <p className="mt-1 text-xs text-[#64748B]">
                {isEditingSelf
                  ? "본인 계정의 역할은 보안상 직접 변경할 수 없습니다."
                  : "포털에 활성 관리자가 최소 1명 이상 필요해 역할을 변경할 수 없습니다."}
              </p>
            )}
          </div>
          {userError && (
            <div
              id="u-modal-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#C81E1E]"
            >
              {userError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submittingUser}
              onClick={() => {
                if (submittingUserRef.current) return;
                userModalGenRef.current += 1;
                setUserModalOpen(false);
              }}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submittingUser}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submittingUser ? "처리 중…" : editingUser ? "저장" : "추가"}
            </button>
          </div>
        </form>
      </Modal>

      {/* 입시 일정 수정 모달 (제출 중 닫힘 차단 + 과거 날짜 입력 시 사전 경고 및 2차 확인 연계) */}
      <Modal
        open={Boolean(editingSchedule)}
        onClose={() => {
          if (submittingEditScheduleRef.current) return;
          editScheduleGenRef.current += 1;
          setEditingSchedule(null);
          setEditScError(null);
        }}
        preventClose={submittingEditSchedule}
        title="입시 일정 수정"
        returnFocusSelector={editScheduleReturnFocus}
      >
        <form noValidate onSubmit={handleSaveEditSchedule} className="space-y-4 text-sm">
          <div>
            <label htmlFor="edit-sc-name" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              일정명
            </label>
            <input
              id="edit-sc-name"
              required
              maxLength={100}
              value={editScName}
              aria-invalid={Boolean(editScError && editScError.includes("일정명"))}
              aria-describedby={editScError ? "edit-sc-error" : undefined}
              onChange={(e) => {
                setEditScName(e.target.value);
                if (editScError) setEditScError(null);
              }}
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
          </div>
          <div>
            <label htmlFor="edit-sc-date" className="mb-1.5 block text-[0.8125rem] font-semibold text-[#4B5563]">
              기준일자
            </label>
            <input
              id="edit-sc-date"
              required
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={editScDate}
              aria-invalid={Boolean(editScError && !editScError.includes("일정명"))}
              aria-describedby={editScError ? "edit-sc-error" : undefined}
              onChange={(e) => {
                setEditScDate(e.target.value);
                if (editScError) setEditScError(null);
              }}
              className="tnum h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
            {editScDate && editScDate < todayKst && (
              <p role="status" className="mt-1 text-xs font-medium text-[#B45309]">
                {`선택한 날짜가 오늘(${todayKst})보다 이전입니다. 저장 시 확인 창이 표시됩니다.`}
              </p>
            )}
          </div>
          {editScError && (
            <p id="edit-sc-error" role="alert" className="text-xs font-medium text-[#C81E1E]">
              {editScError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submittingEditSchedule}
              onClick={() => {
                if (submittingEditScheduleRef.current) return;
                editScheduleGenRef.current += 1;
                setEditingSchedule(null);
                setEditScError(null);
              }}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submittingEditSchedule}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submittingEditSchedule ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      </Modal>

      {/* 비밀번호 초기화 1차 확인 다이얼로그 */}
      <ConfirmDialog
        open={Boolean(pendingResetUser)}
        onClose={() => setPendingResetUser(null)}
        title="임시 비밀번호를 발급할까요?"
        message={`${pendingResetUser?.name ?? ""} (${pendingResetUser?.email ?? ""}) 계정의 기존 비밀번호를 무효화하고 1회용 임시 비밀번호를 새로 발급합니다.`}
        confirmLabel="임시 비밀번호 발급"
        danger
        onConfirm={async () => {
          if (pendingResetUser) {
            const res = await resetUserPassword(pendingResetUser.id);
            if (res) {
              setTempPwCopied(false);
              setIssuedTempPassword(res);
            }
          }
          setPendingResetUser(null);
        }}
      />

      {/* 1회용 임시 비밀번호 표시 모달: 보안상 창을 닫으면 재조회 불가하므로 `preventClose`로 ESC/배경 클릭 실수 닫힘 차단 */}
      <Modal
        open={Boolean(issuedTempPassword)}
        preventClose
        returnFocusSelector="#add-user-btn"
        onClose={() => {
          setIssuedTempPassword(null);
          setTempPwCopied(false);
        }}
        title="임시 비밀번호 발급 완료"
        description="보안상 이 창을 닫으면 임시 비밀번호를 다시 확인할 수 없습니다."
      >
        {issuedTempPassword && (
          <div className="space-y-4 text-sm">
            <div className="surface-inset p-4">
              <div className="text-xs text-[#4B5563]">
                대상 계정: {issuedTempPassword.name} ({issuedTempPassword.email})
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <code className="tnum break-all select-all rounded bg-white px-3 py-1.5 text-base font-bold tracking-wider text-[#0F3D75] ring-1 ring-slate-200">
                  {issuedTempPassword.tempPassword}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyTempPassword(issuedTempPassword.tempPassword)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold hover:bg-[#EEF2F6] sm:h-9 sm:min-h-0"
                >
                  {tempPwCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#157347]" aria-hidden="true" />
                      <span className="text-[#157347]">복사됨</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>복사</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <p className="text-xs text-[#4B5563]">
              이 임시 비밀번호를 담당자({issuedTempPassword.email})에게 직접 전달해 주세요.
              사용자는 첫 로그인 후 비밀번호를 반드시 변경해야 합니다.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setIssuedTempPassword(null);
                  setTempPwCopied(false);
                }}
                className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
              >
                확인 후 닫기
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 계정 비활성화 / 재활성화 확인 다이얼로그 (LOCKED 계정도 '비활성화' 경고 문구·위험 톤으로 정확히 분기) */}
      <ConfirmDialog
        open={Boolean(pendingToggleUser)}
        onClose={() => setPendingToggleUser(null)}
        title={
          pendingToggleUser?.status !== "INACTIVE"
            ? "계정을 비활성화할까요?"
            : "계정을 다시 활성화할까요?"
        }
        message={
          pendingToggleUser?.status !== "INACTIVE"
            ? `${pendingToggleUser?.name ?? ""} (${pendingToggleUser?.email ?? ""}) 계정은 즉시 로그인이 차단됩니다.`
            : `${pendingToggleUser?.name ?? ""} 계정의 포털 접속 권한을 다시 허용합니다.`
        }
        confirmLabel={pendingToggleUser?.status !== "INACTIVE" ? "계정 비활성화" : "계정 활성화"}
        danger={pendingToggleUser?.status !== "INACTIVE"}
        onConfirm={async () => {
          if (pendingToggleUser) await toggleUserActive(pendingToggleUser.id);
          setPendingToggleUser(null);
        }}
      />

      {/* 과거 기준일자 입시 일정 2차 확인 다이얼로그 (신규 등록 · 기존 수정 공용 — 연도 오타 방지) */}
      <ConfirmDialog
        open={Boolean(pendingPastSchedule)}
        onClose={() => setPendingPastSchedule(null)}
        title={
          pendingPastSchedule?.mode === "edit"
            ? "이미 지난 날짜입니다. 그대로 수정할까요?"
            : "이미 지난 날짜입니다. 그대로 등록할까요?"
        }
        message={`‘${pendingPastSchedule?.name ?? ""}’의 기준일자(${pendingPastSchedule?.date ?? ""})가 오늘(${todayKst})보다 이전입니다. 연도 오타가 아닌지 확인 후 진행해 주세요.`}
        confirmLabel={pendingPastSchedule?.mode === "edit" ? "그대로 수정" : "그대로 등록"}
        returnFocusSelector={
          pendingPastSchedule?.mode === "create" ? "#add-schedule-btn" : editScheduleReturnFocus
        }
        onConfirm={async () => {
          if (pendingPastSchedule) {
            if (pendingPastSchedule.mode === "create") {
              const ok = await addSchedule(pendingPastSchedule.name, pendingPastSchedule.date);
              if (ok) {
                setScName("");
                setScDate("");
              }
            } else {
              const ok = await updateSchedule(
                pendingPastSchedule.id,
                pendingPastSchedule.name,
                pendingPastSchedule.date,
              );
              if (ok) setEditingSchedule(null);
            }
          }
          setPendingPastSchedule(null);
        }}
      />

      {/* 정책·권한 탭 미저장 변경사항 이탈 보호 확인 다이얼로그 */}
      <ConfirmDialog
        open={Boolean(pendingLeaveAction)}
        onClose={() => setPendingLeaveAction(null)}
        title="저장하지 않은 정책·권한 변경사항이 있습니다"
        message="‘정책 저장’ 또는 ‘권한 저장’을 누르지 않고 이동하면 수정 중인 내용이 사라집니다. 그대로 이동할까요?"
        confirmLabel="변경 버리고 이동"
        danger
        onConfirm={() => {
          const act = pendingLeaveAction;
          setPendingLeaveAction(null);
          setPolicyDirty(false);
          setRbacDirty(false);
          if (!act) return;
          if (act.type === "tab") {
            commitTabSwitch(act.next, act.moveFocus, act.onAfter);
          } else {
            bypassNavGuardRef.current = true;
            router.push(act.href);
            window.setTimeout(() => {
              bypassNavGuardRef.current = false;
            }, 200);
          }
        }}
      />

      {/* 입시 일정 삭제 확인 다이얼로그 (연결된 자동 초안 예약 규칙 선행 정리 안내 포함) */}
      <ConfirmDialog
        open={Boolean(pendingDeleteSchedule)}
        onClose={() => setPendingDeleteSchedule(null)}
        title="입시 일정을 삭제할까요?"
        message={`‘${pendingDeleteSchedule?.name ?? ""}’ (${pendingDeleteSchedule?.baseDate ?? ""}) 일정을 삭제합니다. 연결된 초안 예약 규칙이 있으면 아래 '일정 알림 · 초안 예약' 목록에서 먼저 삭제하거나 기준 일정을 변경해 주세요.`}
        confirmLabel="일정 삭제"
        danger
        onConfirm={async () => {
          if (pendingDeleteSchedule) await deleteSchedule(pendingDeleteSchedule.id);
          setPendingDeleteSchedule(null);
        }}
      />
    </div>
  );
}

// ==========================================================================
// 5. 페이지 엔트리포인트 (Suspense 래퍼)
// ==========================================================================

/**
 * `/admin/settings` 페이지 기본 내보내기.
 * Next.js App Router에서 `useSearchParams()`를 사용하는 클라이언트 컴포넌트를 안전하게
 * 프리렌더/하이드레이션하기 위해 `<Suspense>` 경계로 `AdminSettingsInner`를 감싸고 로딩 스켈레톤을 제공한다.
 */
export default function AdminSettingsPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy="true"
          aria-label="시스템 설정을 불러오는 중"
          className="space-y-4"
        >
          <div className="h-10 w-56 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <AdminSettingsInner />
    </Suspense>
  );
}
