"use client";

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
import { ScenarioPresetsPanel } from "@/components/admin/scenario-presets-panel";
import { formatKlingQuota, SystemRuntimeCard } from "@/components/admin/system-runtime-card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { getAdminSystemStatusApi, getKlingQuotaApi, listAuditLogsApi } from "@/lib/api/admin";
import type { KlingQuota, SystemRuntimeStatus } from "@/lib/api/types";
import { PORTAL_META } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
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

function RolePermissionMatrixCard({
  policy,
  onSave,
  externalSaving = false,
}: {
  policy: SystemPolicy;
  onSave: (next: SystemPolicy) => Promise<boolean>;
  externalSaving?: boolean;
}) {
  const initialMatrix = useMemo(
    () => sanitizeRolePermissions(policy.rolePermissions),
    [policy.rolePermissions],
  );
  const [draft, setDraft] = useState<RolePermissionsMatrix>(initialMatrix);
  const [saving, setSaving] = useState(false);
  const busy = saving || externalSaving;

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(initialMatrix),
    [draft, initialMatrix],
  );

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
        <span className="rounded-full bg-[#E8EFF8] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
          저장 시 서버 반영
        </span>
      </div>

      {/* Mobile Card List (명시적 라벨 토글 칩으로 열 헤더 소실 방지) */}
      <div className="space-y-2.5 md:hidden">
        {PERMISSION_MATRIX_ROWS.map((row) => {
          const locked = Boolean(row.adminOnlyLocked);
          return (
            <div key={row.key} className="rounded-xl border hairline bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div>
                <div className="text-[13px] font-semibold text-[#0F172A]">{row.label}</div>
                <div className="text-xs text-[#64748B]">{row.hint}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(["REQUESTER", "REVIEWER"] as const).map((role) => {
                  const checked = draft[role][row.key];
                  const roleKo = role === "REQUESTER" ? "요청자" : "검수자";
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

      {/* Desktop Matrix Table (고대비 잠금 배지 적용) */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">역할별 시스템 기능 접근 권한 편집표</caption>
          <thead>
            <tr className="border-b hairline text-[13px] text-[#475569]">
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
          <tbody className="divide-y divide-hairline text-[13px]">
            {PERMISSION_MATRIX_ROWS.map((row) => {
              const locked = Boolean(row.adminOnlyLocked);
              return (
                <tr key={row.key} className="hover:bg-[#F8FAFC]">
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-[#0F172A]">{row.label}</div>
                    <div className="text-[11px] text-[#64748B]">{row.hint}</div>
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
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-[#475569]"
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
                      className="inline-flex items-center gap-1 rounded-md border border-[#0F3D75]/25 bg-[#E8EFF8] px-2 py-0.5 text-[11px] font-semibold text-[#0F3D75]"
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
          기본 보안: 원본 MP4 내려받기는 관리자 전용이며 위 체크박스로 선별 허용할 수 있습니다.
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setDraft(sanitizeRolePermissions(DEFAULT_ROLE_PERMISSIONS))}
            className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-8 sm:min-h-0"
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

type SettingsTab = "users" | "schedules" | "presets" | "policy";
type AuditCategory = "ALL" | "USER" | "SCHEDULE" | "POLICY" | "WORKFLOW";

const AUDIT_CATEGORIES: { id: AuditCategory; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "USER", label: "계정" },
  { id: "SCHEDULE", label: "일정·규칙" },
  { id: "POLICY", label: "정책" },
  { id: "WORKFLOW", label: "검수·배포" },
];

const STRICT_CNSU_EMAIL_REGEX = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@cnsu\.ac\.kr$/;

function classifyAuditCategory(action: string): Exclude<AuditCategory, "ALL"> {
  if (/사용자|계정|비밀번호|잠금|로그인|로그아웃/.test(action)) return "USER";
  if (/일정|규칙|트리거/.test(action)) return "SCHEDULE";
  if (/정책|예산|표기|워터마크|프리셋|시나리오/.test(action)) return "POLICY";
  return "WORKFLOW";
}

function hasMaxTwoDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

function PolicyForm({
  policy,
  onSave,
  externalSaving = false,
}: {
  policy: SystemPolicy;
  onSave: (next: SystemPolicy) => Promise<boolean>;
  externalSaving?: boolean;
}) {
  const [costLimitText, setCostLimitText] = useState(String(policy.costLimitUsd));
  const [monthlyBudgetText, setMonthlyBudgetText] = useState(String(policy.monthlyBudgetUsd));
  const [wmEnabled, setWmEnabled] = useState(policy.aiWatermarkEnabled);
  const [wmEnforced, setWmEnforced] = useState(policy.enforceAiWatermark);
  const [wmText, setWmText] = useState(policy.aiWatermarkText);
  const [saving, setSaving] = useState(false);
  const busy = saving || externalSaving;

  const costLimit = Number(costLimitText);
  const monthlyBudget = Number(monthlyBudgetText);
  const effectiveWmEnabled = wmEnforced ? true : wmEnabled;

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
  const isPolicyDirty =
    Number(costLimit.toFixed(2)) !== Number(policy.costLimitUsd.toFixed(2)) ||
    Number(monthlyBudget.toFixed(2)) !== Number(policy.monthlyBudgetUsd.toFixed(2)) ||
    effectiveWmEnabled !== policy.aiWatermarkEnabled ||
    wmEnforced !== policy.enforceAiWatermark ||
    wmText.trim() !== policy.aiWatermarkText.trim();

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
          <div className="mb-1.5 flex min-h-[24px] items-center gap-1.5 text-[13px] font-medium text-[#475569]">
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
          <div className="mb-1.5 flex min-h-[24px] items-center gap-1.5 text-[13px] font-medium text-[#475569]">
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
          <div className="flex min-h-11 items-center justify-between gap-2 text-[13px] font-medium text-[#0F172A] sm:min-h-0">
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
        <button
          type="submit"
          disabled={busy || hasValidationErr || !isPolicyDirty}
          className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {saving ? "저장 중…" : "정책 저장"}
        </button>
        {!isPolicyDirty && !hasValidationErr && (
          <span className="text-xs text-[#64748B]">변경된 설정이 없습니다</span>
        )}
      </div>
    </form>
  );
}

function AdminSettingsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    isMockMode,
    sessionExpired,
    users,
    schedules,
    scenarioPresets,
    triggers,
    requests,
    policy,
    audits,
    dashboardSummary,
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
    updatePolicy,
    showToast,
  } = useAppStore();

  const currentUserId = currentUser?.id;
  const currentUserRole = currentUser?.role;
  useEffect(() => {
    if (isMockMode || currentUserRole !== "ADMIN" || !currentUserId) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, currentUserRole, refreshServerData]);

  const tabParam = searchParams.get("tab");
  const tab: SettingsTab =
    tabParam === "schedules" || tabParam === "presets" || tabParam === "policy"
      ? tabParam
      : "users";

  const tabRefs = useRef<Record<SettingsTab, HTMLButtonElement | null>>({
    users: null,
    schedules: null,
    presets: null,
    policy: null,
  });
  const [unlockingUserIds, setUnlockingUserIds] = useState<Set<number>>(() => new Set());
  const [runtimeStatus, setRuntimeStatus] = useState<SystemRuntimeStatus | null>(null);
  const [klingQuota, setKlingQuota] = useState<KlingQuota | null>(null);
  const [runtimeLoading, setRuntimeLoading] = useState(!isMockMode);
  const [runtimeLoadFailed, setRuntimeLoadFailed] = useState(false);
  const [prevSessionExpired, setPrevSessionExpired] = useState(sessionExpired);
  const [runtimeReloadSeq, setRuntimeReloadSeq] = useState(0);
  const [savingPolicy, setSavingPolicy] = useState(false);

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
  const [userModalReturnFocus, setUserModalReturnFocus] = useState<string | undefined>("#add-user-btn");
  const [editScheduleReturnFocus, setEditScheduleReturnFocus] = useState<string | undefined>(undefined);

  // User search & filter states
  const [userQuery, setUserQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<UserRole | "ALL">("ALL");
  const [userStatusFilter, setUserStatusFilter] = useState<"ALL" | "ACTIVE" | "LOCKED" | "INACTIVE">("ALL");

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

  const savingPolicyRef = useRef(false);
  const unlockingUserIdsRef = useRef<Set<number>>(new Set());
  const submittingUserRef = useRef(false);
  const submittingScheduleRef = useRef(false);
  const submittingEditScheduleRef = useRef(false);
  const loadingMoreAuditsRef = useRef(false);
  const auditLoadCtrlRef = useRef<AbortController | null>(null);
  const userModalGenRef = useRef(0);
  const editScheduleGenRef = useRef(0);

  useEffect(() => {
    return () => {
      auditLoadCtrlRef.current?.abort();
    };
  }, []);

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

  const setTab = (next: SettingsTab, moveFocus = false) => {
    const nextUrl = next === "users" ? "/admin/settings" : `/admin/settings?tab=${next}`;
    router.push(nextUrl, { scroll: false });
    if (moveFocus) {
      window.requestAnimationFrame(() => {
        tabRefs.current[next]?.focus();
      });
    }
  };

  const tabOrder: SettingsTab[] = ["users", "schedules", "presets", "policy"];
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

  // User Add/Edit & Security Confirm Modals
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
  const [issuedTempPassword, setIssuedTempPassword] = useState<{
    tempPassword: string;
    name: string;
    email: string;
  } | null>(null);
  const [tempPwCopied, setTempPwCopied] = useState(false);
  const [pendingToggleUser, setPendingToggleUser] = useState<UserSummary | null>(null);

  // Schedule Add/Edit/Delete states
  const [scName, setScName] = useState("");
  const [scDate, setScDate] = useState("");
  const [scError, setScError] = useState<string | null>(null);
  const [submittingSchedule, setSubmittingSchedule] = useState(false);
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

  const todayKst = getTodayKstStr();
  const currentMonthPrefix = getCurrentKstMonthStr();
  const isNewSchedulePast = Boolean(scDate && scDate < todayKst);

  // Audit Log search, category filter & pagination (서버 200건 초과 시 이전 이력 추가 로드 지원)
  const [auditQuery, setAuditQuery] = useState("");
  const [auditCategory, setAuditCategory] = useState<AuditCategory>("ALL");
  const [auditPage, setAuditPage] = useState(1);
  const [extraAudits, setExtraAudits] = useState<AuditLogItem[]>([]);
  const [auditServerPage, setAuditServerPage] = useState(0);
  const [auditServerExhausted, setAuditServerExhausted] = useState(false);
  const [loadingMoreAudits, setLoadingMoreAudits] = useState(false);
  const auditPageSize = 10;

  // 스토어의 최신 감사 로그 스냅샷이 갱신되면 이전 서버 페이지 오프셋 드리프트를 방지하기 위해 추가 페이지를 초기화 (v2.25)
  const topAuditKey = audits.length > 0 ? `${audits[0].id}:${audits.length}` : "empty";
  const [prevTopAuditKey, setPrevTopAuditKey] = useState(topAuditKey);
  if (prevTopAuditKey !== topAuditKey) {
    setPrevTopAuditKey(topAuditKey);
    if (extraAudits.length > 0) setExtraAudits([]);
    if (auditServerPage !== 0) setAuditServerPage(0);
    if (auditServerExhausted) setAuditServerExhausted(false);
  }

  // topAuditKey 변경 시 진행 중인 구 페이지 추가 로드 요청도 즉시 중단해 오프셋 드리프트 차단 (v2.25)
  useEffect(() => {
    auditLoadCtrlRef.current?.abort();
  }, [topAuditKey]);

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

  const canLoadMoreServerAudits =
    !isMockMode && !auditServerExhausted && audits.length >= 200;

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

  const auditTotalPages = Math.max(1, Math.ceil(filteredAudits.length / auditPageSize));
  const safeAuditPage = Math.min(auditPage, auditTotalPages);
  const visibleAudits = filteredAudits.slice(
    (safeAuditPage - 1) * auditPageSize,
    safeAuditPage * auditPageSize,
  );

  // 이번 달(KST) 누적 AI 실발생 비용 (실서버는 dashboardSummary 기준, 모의 모드는 로컬 합산)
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

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== "ALL" && u.role !== userRoleFilter) return false;
      if (userStatusFilter !== "ALL" && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return `${u.name} ${u.email} ${u.dept}`.toLowerCase().includes(q);
    });
  }, [users, userQuery, userRoleFilter, userStatusFilter]);

  if (currentUser?.role !== "ADMIN") {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#111827]">관리자 전용 화면입니다</h1>
        <p className="text-sm text-[#4B5563]">
          시스템 설정은 입학홍보처 관리자 계정에서만 접근할 수 있습니다. 권한이 필요한 경우 관리자에게 문의해 주세요.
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

  const rawBudgetPct = Math.round((totalSpent / Math.max(1, policy.monthlyBudgetUsd)) * 100);
  const budgetBarPct = Math.min(100, rawBudgetPct);
  const isOverBudget = rawBudgetPct >= 100;
  const isWarnBudget = !isOverBudget && rawBudgetPct >= 80;
  const budgetBarColor = isOverBudget ? "#C81E1E" : isWarnBudget ? "#B45309" : "#0F3D75";

  const policyFormKey = `${policy.costLimitUsd}|${policy.monthlyBudgetUsd}|${policy.aiWatermarkEnabled}|${policy.enforceAiWatermark}|${policy.aiWatermarkText}`;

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

  const activeAdminCount = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE").length;
  const isEditingSelf = Boolean(editingUser && editingUser.id === currentUser.id);
  const isEditingLastAdmin = Boolean(
    editingUser &&
      editingUser.role === "ADMIN" &&
      editingUser.status === "ACTIVE" &&
      activeAdminCount <= 1,
  );
  const isRoleLocked = isEditingSelf || isEditingLastAdmin;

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

  const sortedSchedules = [...schedules].sort((a, b) => a.baseDate.localeCompare(b.baseDate));
  const lockedUsersCount = users.filter((u) => u.status === "LOCKED").length;
  const topQuotaDisplay = formatKlingQuota(klingQuota);

  return (
    <div className="space-y-6">
      {/* Permanent Top Operational & Budget Alert Strip */}
      <section
        aria-label="실시간 운영 요약"
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border hairline bg-white px-4 py-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#0F172A]">
            <Server className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
            {runtimeStatus?.appVersion ?? PORTAL_META.version}
          </span>
          <span className="hidden text-slate-300 sm:inline" aria-hidden="true">|</span>
          {runtimeStatus ? (
            <span
              className={`rounded-full px-2 py-0.5 font-semibold ${
                runtimeStatus.aiMode === "live"
                  ? "bg-emerald-50 text-[#157347]"
                  : "bg-teal-50 text-teal-800"
              }`}
            >
              {runtimeStatus.aiMode === "live"
                ? "영상 LIVE (실과금)"
                : runtimeStatus.providers.llmMode === "live"
                  ? "LLM 실연동 · 영상 STUB (과금 없음)"
                  : "STUB 테스트 (과금 없음)"}
            </span>
          ) : runtimeLoadFailed ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-[#92400E]">
              서버 상태 조회 실패
            </span>
          ) : (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-[#475569]">
              {isMockMode ? "로컬 목업 모드" : "서버 상태 확인 중…"}
            </span>
          )}
          <button
            type="button"
            onClick={() => setTab("policy")}
            className={`tnum inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full px-3 py-1 font-semibold transition sm:min-h-0 sm:px-2.5 sm:py-0.5 ${
              isOverBudget
                ? "bg-red-50 text-[#B91C1C] hover:bg-red-100"
                : isWarnBudget
                  ? "bg-amber-50 text-[#92400E] hover:bg-amber-100"
                  : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]"
            }`}
          >
            월 예산 {rawBudgetPct}% ({formatKrwApprox(totalSpent)} / {formatKrwApprox(policy.monthlyBudgetUsd)})
          </button>
          {!isMockMode && klingQuota && klingQuota.state === "OK" && (
            <button
              type="button"
              onClick={() => setTab("policy")}
              className={`tnum inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 py-1 font-semibold sm:min-h-0 sm:px-2.5 sm:py-0.5 ${
                topQuotaDisplay.tone === "warn"
                  ? "bg-amber-50 text-[#92400E]"
                  : "bg-emerald-50 text-[#157347]"
              }`}
            >
              Kling {topQuotaDisplay.text}
            </button>
          )}
          {runtimeStatus && (() => {
            const alignMode = runtimeStatus.ffmpeg.subtitleAlignMode;
            const alignLabel =
              alignMode === "whisper-gpu"
                ? "GPU 자동 정렬"
                : alignMode === "whisper-cpu"
                  ? "CPU 자동 정렬"
                  : alignMode === "ffmpeg-silencedetect"
                    ? "음성 구간 정렬"
                    : "균등 분배";
            const isSmartAlign =
              alignMode === "whisper-gpu" ||
              alignMode === "whisper-cpu" ||
              alignMode === "ffmpeg-silencedetect";
            return (
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 font-medium ${
                  isSmartAlign
                    ? "bg-emerald-50 text-[#157347]"
                    : "bg-slate-100 text-[#475569]"
                }`}
              >
                자막 정렬: {alignLabel}
              </span>
            );
          })()}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {runtimeStatus && runtimeStatus.scheduler.failedJobs > 0 && (
            <Link
              href="/requests?status=FAILED"
              className="tnum inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-red-50 px-3 py-1 font-semibold text-[#B91C1C] hover:bg-red-100 sm:min-h-0 sm:px-2.5 sm:py-0.5"
            >
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              실패 작업 {runtimeStatus.scheduler.failedJobs}건 →
            </Link>
          )}
          {lockedUsersCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setTab("users");
                setUserQuery("");
                setUserRoleFilter("ALL");
                setUserStatusFilter("LOCKED");
              }}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 font-semibold text-[#92400E] hover:bg-amber-100 sm:min-h-0 sm:px-2.5 sm:py-0.5"
            >
              <LockOpen className="h-3 w-3" aria-hidden="true" />
              잠금 계정 {lockedUsersCount}건 확인 →
            </button>
          )}
        </div>
      </section>

      {/* Header & KWCAG Tabs */}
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
                { id: "schedules", label: `입시 일정 · 예약 (${schedules.length})` },
                { id: "presets", label: `시나리오 프리셋 (${scenarioPresets.length})` },
                { id: "policy", label: "비용 · 정책 · 권한" },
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
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            사용자 추가
          </button>
        )}
      </div>

      {/* TAB 1: USERS */}
      {tab === "users" && (
        <div
          id="settings-panel-users"
          role="tabpanel"
          aria-labelledby="settings-tab-users"
          className="space-y-4"
        >
          {/* User Search & Filter Bar */}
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
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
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
                          <span className="rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F3D75]">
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
                      {!isSelf && u.status !== "LOCKED" && !isLastActiveAdmin && (
                        <button
                          type="button"
                          aria-label={`${u.name} 계정 ${u.status === "ACTIVE" ? "비활성화" : "활성화"}`}
                          onClick={() => setPendingToggleUser(u)}
                          className={`min-h-11 cursor-pointer rounded-md border px-3 py-1 font-semibold ${
                            u.status === "ACTIVE"
                              ? "border-red-200 text-[#C81E1E]"
                              : "border-[#157347]/30 text-[#157347]"
                          }`}
                        >
                          {u.status === "ACTIVE" ? "비활성화" : "활성화"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (반화면 768~1024px에서도 열 잘림 없이 깔끔하게 수용) */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">포털 사용자 계정 목록</caption>
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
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
                            <span className="shrink-0 rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F3D75]">
                              나
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-[#64748B]">{u.dept}</div>
                        <div className="mt-0.5 truncate text-xs text-[#64748B] xl:hidden">{u.email}</div>
                      </td>
                      <td className="hidden px-4 py-3.5 text-[13px] text-[#475569] xl:table-cell">
                        {u.email}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[13px] font-medium">
                        {ROLE_LABEL[u.role]}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[13px]">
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
                      <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569] lg:table-cell">
                        {u.lastLoginAt}
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[13px] group-hover:bg-[#F8FAFC]">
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
                          {!isSelf && u.status !== "INACTIVE" && (
                            <button
                              type="button"
                              aria-label={`${u.name} 비밀번호 초기화`}
                              onClick={() => setPendingResetUser(u)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                            >
                              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden lg:inline">비밀번호 초기화</span>
                              <span className="lg:hidden">초기화</span>
                            </button>
                          )}
                          {!isSelf && u.status !== "LOCKED" && !isLastActiveAdmin && (
                            <button
                              type="button"
                              aria-label={`${u.name} 계정 ${u.status === "ACTIVE" ? "비활성화" : "활성화"}`}
                              onClick={() => setPendingToggleUser(u)}
                              className={`inline-flex h-8 cursor-pointer items-center rounded-lg border px-2.5 font-medium transition ${
                                u.status === "ACTIVE"
                                  ? "border-red-200 bg-white text-[#C81E1E] hover:bg-red-50"
                                  : "border-[#157347]/30 bg-white text-[#157347] hover:bg-emerald-50"
                              }`}
                            >
                              <span className="hidden lg:inline">
                                {u.status === "ACTIVE" ? "계정 비활성화" : "계정 활성화"}
                              </span>
                              <span className="lg:hidden">
                                {u.status === "ACTIVE" ? "비활성화" : "활성화"}
                              </span>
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

      {/* TAB 2: ADMISSION SCHEDULES */}
      {tab === "schedules" && (
        <div
          id="settings-panel-schedules"
          role="tabpanel"
          aria-labelledby="settings-tab-schedules"
          className="space-y-5"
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
              <p className="text-xs font-medium text-[#B45309]">
                선택한 기준일자({scDate})는 오늘({todayKst})보다 이전 날짜입니다. 등록 시 확인 창이
                표시됩니다.
              </p>
            )}
          </form>

          {/* Mobile Schedule Cards (Zero Horizontal Overflow on 375px) */}
          <div className="space-y-3 md:hidden">
            {sortedSchedules.length === 0 ? (
              <div className="surface-panel p-8 text-center text-sm text-[#4B5563]">
                등록된 입시 일정이 없습니다.
              </div>
            ) : (
              sortedSchedules.map((sc) => {
                const linkedActive = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
                const linkedTotal = triggers.filter((t) => t.scheduleId === sc.id).length;
                return (
                  <div key={sc.id} className="surface-panel space-y-2.5 p-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-[#0F172A]">{sc.name}</div>
                      <span className="tnum shrink-0 rounded bg-[#EEF2F6] px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                        {sc.baseDate}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t hairline pt-2.5 text-xs">
                      <span className="tnum text-[#475569]">
                        연결 규칙: 활성 {linkedActive}건 (전체 {linkedTotal}건)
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
                          aria-label={`${sc.name} 일정 삭제`}
                          onClick={() => setPendingDeleteSchedule(sc)}
                          className="min-h-11 cursor-pointer rounded-md border border-red-200 px-3 py-1 font-semibold text-[#C81E1E]"
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Schedule Table */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <caption className="sr-only">입시 주요 일정 목록</caption>
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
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
                  return (
                    <tr key={sc.id} className="group hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3.5 font-semibold text-[#0F172A]">{sc.name}</td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569]">
                        {sc.baseDate}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569]">
                        활성 {linkedActive}건 (전체 {linkedTotal}건)
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[13px] group-hover:bg-[#F8FAFC]">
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
                            aria-label={`${sc.name} 일정 삭제`}
                            onClick={() => setPendingDeleteSchedule(sc)}
                            className="cursor-pointer font-medium text-[#C81E1E] hover:underline"
                          >
                            삭제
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

      {/* TAB 3: SCENARIO PRESETS (v2.31 V9 DB CRUD) */}
      {tab === "presets" && (
        <div
          id="settings-panel-presets"
          role="tabpanel"
          aria-labelledby="settings-tab-presets"
        >
          <ScenarioPresetsPanel
            presets={scenarioPresets}
            onAdd={addScenarioPreset}
            onUpdate={updateScenarioPreset}
            onDelete={deleteScenarioPreset}
          />
        </div>
      )}

      {/* TAB 4: POLICY, COST GUARDRAIL, PERMISSIONS & FULL AUDIT LOGS */}
      {tab === "policy" && (
        <div
          id="settings-panel-policy"
          role="tabpanel"
          aria-labelledby="settings-tab-policy"
          className="space-y-6"
        >
          {/* Top Balanced 2-Col Row (좌하단 공백 제거: 좌측 비용+정책 / 우측 역할별 권한) */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-5">
              {/* Monthly Cost Bar (Current KST Month, Actual Incurred Spend) */}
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
                  <details className="mt-1.5 text-[11px] text-[#64748B]">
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

              {/* Keyed Policy Form */}
              <PolicyForm
                key={policyFormKey}
                policy={policy}
                onSave={handleUpdatePolicy}
                externalSaving={savingPolicy}
              />
            </div>

            <div className="lg:col-span-7">
              {/* Interactive Role Permission Matrix (v2.14 — DB 영속화 + 백엔드 권한 연동) */}
              <RolePermissionMatrixCard
                key={JSON.stringify(sanitizeRolePermissions(policy.rolePermissions))}
                policy={policy}
                onSave={handleUpdatePolicy}
                externalSaving={savingPolicy}
              />
            </div>
          </div>

          {/* Full-width AI · Server Runtime Diagnostics */}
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

          {/* Full-width Audit Log Explorer */}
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
                  className="h-11 w-full rounded-lg border hairline-strong px-3 text-[13px] focus:border-[#0F3D75] sm:h-9"
                />
              </div>
              <div className="sm:w-36">
                <label htmlFor="audit-category" className="sr-only">
                  변경 이력 분류 필터
                </label>
                <Select
                  id="audit-category"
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

            <div className="divide-y divide-hairline text-[13px]">
              {visibleAudits.length === 0 ? (
                <div className="py-6 text-center text-[#475569]">일치하는 변경 이력이 없습니다.</div>
              ) : (
                visibleAudits.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#0F172A]">{a.action}</span>
                      <span className="ml-1.5 text-[#475569]">· {a.target}</span>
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

      {/* Add / Edit User Modal */}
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
            <label htmlFor="u-name" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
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
            <label htmlFor="u-dept" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
              소속 학과 · 부서
            </label>
            <Select
              id="u-dept"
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
            <label htmlFor="u-email" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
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
          </div>
          <div>
            <label htmlFor="u-role" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
              역할
            </label>
            <Select
              id="u-role"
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
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]"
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

      {/* Edit Schedule Modal */}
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
            <label htmlFor="edit-sc-name" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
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
            <label htmlFor="edit-sc-date" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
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
              <p className="mt-1 text-xs font-medium text-[#B45309]">
                선택한 날짜가 오늘({todayKst})보다 이전입니다. 저장 시 확인 창이 표시됩니다.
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

      {/* Confirm Password Reset */}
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

      {/* One-Time Temp Password Display Modal (Honest HTTP-Safe Copy · preventClose guards accidental backdrop/ESC dismiss) */}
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

      {/* Confirm User Active Toggle */}
      <ConfirmDialog
        open={Boolean(pendingToggleUser)}
        onClose={() => setPendingToggleUser(null)}
        title={
          pendingToggleUser?.status === "ACTIVE"
            ? "계정을 비활성화할까요?"
            : "계정을 다시 활성화할까요?"
        }
        message={
          pendingToggleUser?.status === "ACTIVE"
            ? `${pendingToggleUser.name} (${pendingToggleUser.email}) 계정은 즉시 로그인이 차단됩니다.`
            : `${pendingToggleUser?.name ?? ""} 계정의 포털 접속 권한을 다시 허용합니다.`
        }
        confirmLabel={pendingToggleUser?.status === "ACTIVE" ? "계정 비활성화" : "계정 활성화"}
        danger={pendingToggleUser?.status === "ACTIVE"}
        onConfirm={async () => {
          if (pendingToggleUser) await toggleUserActive(pendingToggleUser.id);
          setPendingToggleUser(null);
        }}
      />

      {/* Confirm Past Admission Schedule (신규 등록 및 수정 공통) */}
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

      {/* Confirm Schedule Delete */}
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
