"use client";

import { Check, Copy, Download, KeyRound, LockOpen, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { useAppStore } from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { downloadCsv } from "@/lib/utils/csv";
import { EXCHANGE_RATE_LABEL, formatKrwApprox, formatUsd, getTodayKstStr } from "@/lib/utils/date";
import {
  CNSU_DEPARTMENTS,
  ROLE_LABEL,
  type AdmissionSchedule,
  type SystemPolicy,
  type UserRole,
  type UserSummary,
} from "@/types/domain";

const PERMISSION_ROWS = [
  { feature: "영상 제작 요청 · 임시저장", REQUESTER: true, REVIEWER: false, ADMIN: true },
  { feature: "자동 생성 규칙 관리", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "실패 단계 수동 재시도", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "검수 승인 · 수정요청 · 부분재생성", REQUESTER: false, REVIEWER: true, ADMIN: true },
  { feature: "배포 실행 · 예약 · 취소", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "사용자 · 일정 · 비용 정책 관리", REQUESTER: false, REVIEWER: false, ADMIN: true },
];

function PolicyForm({
  policy,
  onSave,
}: {
  policy: SystemPolicy;
  onSave: (next: SystemPolicy) => Promise<boolean>;
}) {
  const [costLimitText, setCostLimitText] = useState(String(policy.costLimitUsd));
  const [monthlyBudgetText, setMonthlyBudgetText] = useState(String(policy.monthlyBudgetUsd));
  const [wmEnabled, setWmEnabled] = useState(policy.aiWatermarkEnabled);
  const [wmEnforced, setWmEnforced] = useState(policy.enforceAiWatermark);
  const [wmText, setWmText] = useState(policy.aiWatermarkText);
  const [saving, setSaving] = useState(false);

  const costLimit = Number(costLimitText);
  const monthlyBudget = Number(monthlyBudgetText);
  const effectiveWmEnabled = wmEnforced ? true : wmEnabled;
  const costLimitErr =
    costLimitText.trim() === "" || !Number.isFinite(costLimit) || costLimit < 2 || costLimit > 50
      ? "요청당 상한은 $2 ~ $50 사이로 입력해 주세요."
      : null;
  const monthlyBudgetErr =
    monthlyBudgetText.trim() === "" ||
    !Number.isFinite(monthlyBudget) ||
    monthlyBudget < 20 ||
    monthlyBudget > 2000
      ? "월 예산은 $20 ~ $2,000 사이로 입력해 주세요."
      : null;
  const crossBudgetErr =
    !costLimitErr && !monthlyBudgetErr && costLimit > monthlyBudget
      ? "요청당 상한은 월 전체 예산보다 클 수 없습니다."
      : null;
  const wmTextErr =
    effectiveWmEnabled && !wmText.trim()
      ? "AI 기본법 표기가 켜져 있을 때는 표기 문구를 반드시 입력해 주세요."
      : null;
  const hasValidationErr = Boolean(
    costLimitErr || monthlyBudgetErr || crossBudgetErr || wmTextErr,
  );

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving || hasValidationErr) return;
        setSaving(true);
        try {
          await onSave({
            costLimitUsd: costLimit,
            monthlyBudgetUsd: monthlyBudget,
            aiWatermarkEnabled: effectiveWmEnabled,
            enforceAiWatermark: wmEnforced,
            aiWatermarkText: wmText.trim(),
          });
        } finally {
          setSaving(false);
        }
      }}
      className="surface-panel space-y-5 p-6 text-sm"
    >
      <div className="text-base font-bold text-[#0F172A]">비용 · AI 기본법 표기 정책</div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="policy-cost-limit"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#475569]"
          >
            <span>요청당 상한 ($)</span>
            <InfoTip text="재생성·재시도 포함 1건당 누적 비용이 이 금액을 넘으면 추가 실행을 차단합니다. ($2~$50)" />
          </label>
          <input
            id="policy-cost-limit"
            type="number"
            step="0.5"
            min={2}
            max={50}
            value={costLimitText}
            aria-invalid={Boolean(costLimitErr || crossBudgetErr)}
            onChange={(e) => setCostLimitText(e.target.value)}
            className={`tnum h-10 w-full rounded-lg border px-3.5 outline-none focus:border-[#0F3D75] ${
              costLimitErr || crossBudgetErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {costLimitErr || crossBudgetErr ? (
            <p role="alert" className="mt-1 text-xs font-medium text-[#C81E1E]">
              {costLimitErr ?? crossBudgetErr}
            </p>
          ) : (
            <p className="tnum mt-1 text-xs text-[#64748B]">
              원화 환산 {formatKrwApprox(costLimit)}
            </p>
          )}
        </div>
        <div>
          <label
            htmlFor="policy-monthly-budget"
            className="mb-1.5 block text-[13px] font-medium text-[#475569]"
          >
            월 예산 ($)
          </label>
          <input
            id="policy-monthly-budget"
            type="number"
            step="10"
            min={20}
            max={2000}
            value={monthlyBudgetText}
            aria-invalid={Boolean(monthlyBudgetErr)}
            onChange={(e) => setMonthlyBudgetText(e.target.value)}
            className={`tnum h-10 w-full rounded-lg border px-3.5 outline-none focus:border-[#0F3D75] ${
              monthlyBudgetErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {monthlyBudgetErr ? (
            <p role="alert" className="mt-1 text-xs font-medium text-[#C81E1E]">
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
            className={`flex items-center justify-between font-medium ${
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
              필수 고정 정책에 의해 자동 적용됨 (해제하려면 아래 필수 고정을 먼저 꺼주세요)
            </p>
          )}
        </div>

        {/* 하위 종속 정책으로 시각적 들여쓰기 */}
        <div className="ml-3 rounded-lg border-l-2 border-[#0F3D75]/35 bg-[#F8FAFC] py-2.5 pr-3 pl-3.5">
          <label
            htmlFor="policy-wm-enforce"
            className="flex cursor-pointer items-center justify-between gap-2 text-[13px] font-medium text-[#0F172A]"
          >
            <span className="flex items-center gap-1.5">
              <span>요청자 임의 해제 금지 (필수 고정)</span>
              <InfoTip text="공공기관 AI 기본법 제31조 준수를 위해 제작 화면에서 AI 생성 표기를 해제하지 못하도록 잠급니다." />
            </span>
            <input
              id="policy-wm-enforce"
              type="checkbox"
              checked={wmEnforced}
              onChange={(e) => {
                setWmEnforced(e.target.checked);
                if (e.target.checked) setWmEnabled(true);
              }}
              className="h-4 w-4 shrink-0 accent-[#0F3D75]"
            />
          </label>
        </div>

        <div>
          <label
            htmlFor="policy-wm-text"
            className="mb-1 block text-xs font-medium text-[#475569]"
          >
            표기 문구
          </label>
          <input
            id="policy-wm-text"
            value={wmText}
            aria-invalid={Boolean(wmTextErr)}
            onChange={(e) => setWmText(e.target.value)}
            placeholder="예: 본 영상은 AI 기술을 활용하여 제작되었습니다"
            className={`h-10 w-full rounded-lg border px-3.5 outline-none focus:border-[#0F3D75] ${
              wmTextErr ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
            }`}
          />
          {wmTextErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#C81E1E]">
              {wmTextErr}
            </p>
          )}
        </div>
      </div>

      <button
        type="submit"
        disabled={saving || hasValidationErr}
        className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? "저장 중…" : "정책 저장"}
      </button>
    </form>
  );
}

function AdminSettingsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    users,
    schedules,
    triggers,
    requests,
    policy,
    audits,
    addUser,
    updateUser,
    unlockUser,
    resetUserPassword,
    toggleUserActive,
    addSchedule,
    updateSchedule,
    deleteSchedule,
    updatePolicy,
    showToast,
  } = useAppStore();

  const tabParam = searchParams.get("tab");
  const tab: "users" | "schedules" | "policy" =
    tabParam === "schedules" || tabParam === "policy" ? tabParam : "users";

  const setTab = (next: "users" | "schedules" | "policy") => {
    const nextUrl = next === "users" ? "/admin/settings" : `/admin/settings?tab=${next}`;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", nextUrl);
    } else {
      router.replace(nextUrl, { scroll: false });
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
  const [pendingPastSchedule, setPendingPastSchedule] = useState<
    | { mode: "create"; name: string; date: string }
    | { mode: "edit"; id: number; name: string; date: string }
    | null
  >(null);
  const [editingSchedule, setEditingSchedule] = useState<AdmissionSchedule | null>(null);
  const [editScName, setEditScName] = useState("");
  const [editScDate, setEditScDate] = useState("");
  const [pendingDeleteSchedule, setPendingDeleteSchedule] = useState<AdmissionSchedule | null>(null);

  const todayKst = getTodayKstStr();
  const isNewSchedulePast = Boolean(scDate && scDate < todayKst);

  // Audit Log search & pagination
  const [auditQuery, setAuditQuery] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const auditPageSize = 10;

  const filteredAudits = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return audits;
    return audits.filter((a) => `${a.actor} ${a.action} ${a.target}`.toLowerCase().includes(q));
  }, [audits, auditQuery]);

  const auditTotalPages = Math.max(1, Math.ceil(filteredAudits.length / auditPageSize));
  const safeAuditPage = Math.min(auditPage, auditTotalPages);
  const visibleAudits = filteredAudits.slice(
    (safeAuditPage - 1) * auditPageSize,
    safeAuditPage * auditPageSize,
  );

  if (currentUser?.role !== "ADMIN") {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <div className="text-lg font-bold text-[#111827]">관리자 전용 화면입니다</div>
        <p className="text-sm text-[#4B5563]">
          시스템 설정은 입학홍보처 관리자 계정에서만 접근할 수 있습니다. 권한이 필요한 경우 관리자에게 문의해 주세요.
        </p>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white"
        >
          홈으로 이동
        </Link>
      </div>
    );
  }

  const totalSpent = requests.reduce((sum, r) => sum + r.totalCostUsd, 0);
  const rawBudgetPct = Math.round((totalSpent / Math.max(1, policy.monthlyBudgetUsd)) * 100);
  const budgetBarPct = Math.min(100, rawBudgetPct);
  const isOverBudget = rawBudgetPct >= 100;
  const isWarnBudget = !isOverBudget && rawBudgetPct >= 80;
  const budgetBarColor = isOverBudget ? "#C81E1E" : isWarnBudget ? "#B45309" : "#0F3D75";

  const policyFormKey = `${policy.costLimitUsd}|${policy.monthlyBudgetUsd}|${policy.aiWatermarkEnabled}|${policy.enforceAiWatermark}|${policy.aiWatermarkText}`;

  const openAddUserModal = () => {
    setEditingUser(null);
    setUName("");
    setUDept(CNSU_DEPARTMENTS[0]);
    setUEmail("");
    setURole("REQUESTER");
    setUserError(null);
    setUserModalOpen(true);
  };

  const openEditUserModal = (u: UserSummary) => {
    setEditingUser(u);
    setUName(u.name);
    setUDept(u.dept);
    setUEmail(u.email);
    setURole(u.role);
    setUserError(null);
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

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setUserError(null);
    if (!uName.trim()) {
      setUserError("이름을 입력해 주세요.");
      return;
    }
    if (editingUser) {
      if (isEditingSelf && uRole !== editingUser.role) {
        setUserError("본인 계정의 역할은 변경할 수 없습니다.");
        return;
      }
      if (isEditingLastAdmin && uRole !== "ADMIN") {
        setUserError("최소 1명의 활성 관리자가 필요합니다.");
        return;
      }
      const ok = await updateUser(editingUser.id, {
        name: uName.trim(),
        dept: uDept,
        role: isRoleLocked ? editingUser.role : uRole,
      });
      if (ok) setUserModalOpen(false);
      return;
    }
    const normEmail = uEmail.trim().toLowerCase();
    if (!normEmail) {
      setUserError("교내 이메일을 입력해 주세요.");
      return;
    }
    if (!/^[a-z0-9._%+-]+@cnsu\.ac\.kr$/.test(normEmail)) {
      setUserError("충남도립대학교 교내 이메일(@cnsu.ac.kr) 형식만 등록할 수 있습니다.");
      return;
    }
    const res = await addUser({ name: uName.trim(), dept: uDept, email: normEmail, role: uRole });
    if (!res.ok) {
      setUserError(res.error ?? "사용자를 추가할 수 없습니다.");
      return;
    }
    setUserModalOpen(false);
  };

  const handleCreateSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!scName.trim() || !scDate) return;
    if (scDate < todayKst) {
      setPendingPastSchedule({ mode: "create", name: scName.trim(), date: scDate });
      return;
    }
    const ok = await addSchedule(scName.trim(), scDate);
    if (ok) {
      setScName("");
      setScDate("");
    }
  };

  const handleSaveEditSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSchedule || !editScName.trim() || !editScDate) return;
    if (editScDate < todayKst) {
      setPendingPastSchedule({
        mode: "edit",
        id: editingSchedule.id,
        name: editScName.trim(),
        date: editScDate,
      });
      return;
    }
    const ok = await updateSchedule(editingSchedule.id, editScName.trim(), editScDate);
    if (ok) setEditingSchedule(null);
  };

  const handleExportAuditCsv = () => {
    downloadCsv(
      "cnsu_audit_logs.csv",
      ["일시", "작업자", "작업 내용", "대상"],
      filteredAudits.map((a) => [a.createdAt, a.actor, a.action, a.target]),
    );
    showToast("변경 이력 CSV를 다운로드했어요.", { type: "success" });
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
    showToast("임시 비밀번호를 복사했어요.", { type: "success" });
  };

  const sortedSchedules = [...schedules].sort((a, b) => a.baseDate.localeCompare(b.baseDate));

  return (
    <div className="space-y-6">
      {/* Header & KWCAG Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-center gap-5 sm:gap-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">시스템 설정</h1>
          <div
            role="tablist"
            aria-label="시스템 설정 탭"
            className="flex items-center gap-5 text-sm font-medium"
          >
            {(
              [
                { id: "users", label: `사용자 (${users.length})` },
                { id: "schedules", label: `입시 일정 (${schedules.length})` },
                { id: "policy", label: "비용 · 정책 · 권한" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`cursor-pointer whitespace-nowrap pb-1 ${
                  tab === t.id
                    ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {tab === "users" && (
          <button
            type="button"
            onClick={openAddUserModal}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
          >
            <Plus className="h-4 w-4" />
            사용자 추가
          </button>
        )}
      </div>

      {/* TAB 1: USERS */}
      {tab === "users" && (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {users.map((u) => (
              <div key={u.id} className="surface-panel space-y-3 p-4 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#111827]">
                      {u.name} <span className="text-xs font-medium text-[#4B5563]">· {u.dept}</span>
                    </div>
                    <div className="text-xs text-[#4B5563]">{u.email}</div>
                  </div>
                  <span className="rounded bg-[#EEF2F6] px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                    {ROLE_LABEL[u.role]}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor:
                          u.status === "ACTIVE"
                            ? "#157347"
                            : u.status === "LOCKED"
                              ? "#C81E1E"
                              : "#9CA3AF",
                      }}
                    />
                    {u.status === "ACTIVE" ? "활성" : u.status === "LOCKED" ? "잠금됨 (5회)" : "비활성"}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditUserModal(u)}
                      className="rounded-md border hairline-strong px-2.5 py-1 font-semibold"
                    >
                      수정
                    </button>
                    {u.status === "LOCKED" && (
                      <button
                        type="button"
                        onClick={() => unlockUser(u.id)}
                        className="rounded-md bg-[#0F3D75] px-2.5 py-1 font-semibold text-white"
                      >
                        잠금 해제
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingResetUser(u)}
                      className="rounded-md border hairline-strong px-2.5 py-1 font-semibold"
                    >
                      비밀번호 초기화
                    </button>
                    {u.id !== currentUser.id && u.status !== "LOCKED" && (
                      <button
                        type="button"
                        onClick={() => setPendingToggleUser(u)}
                        className="rounded-md border hairline-strong px-2.5 py-1 font-semibold text-[#C81E1E]"
                      >
                        {u.status === "ACTIVE" ? "비활성화" : "활성화"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (반화면 768~1024px에서도 열 잘림 없이 깔끔하게 수용) */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
                  <th className="px-4 py-3.5 font-medium">이름 · 부서</th>
                  <th className="hidden px-4 py-3.5 font-medium xl:table-cell">이메일</th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">역할</th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">상태</th>
                  <th className="hidden px-4 py-3.5 font-medium whitespace-nowrap lg:table-cell">
                    최근 로그인
                  </th>
                  <th className="sticky-action-col bg-[#F8FAFC] px-4 py-3.5 text-right font-medium whitespace-nowrap">
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {users.map((u) => (
                  <tr key={u.id} className="group hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#0F172A]">{u.name}</div>
                      <div className="text-xs text-[#64748B]">{u.dept}</div>
                      <div className="mt-0.5 text-xs text-[#64748B] xl:hidden">{u.email}</div>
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
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              u.status === "ACTIVE"
                                ? "#157347"
                                : u.status === "LOCKED"
                                  ? "#C81E1E"
                                  : "#9CA3AF",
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
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          수정
                        </button>
                        {u.status === "LOCKED" && (
                          <button
                            type="button"
                            onClick={() => unlockUser(u.id)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-2.5 font-semibold text-white hover:bg-[#0A2E5C]"
                          >
                            <LockOpen className="h-3.5 w-3.5" />
                            잠금 해제
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingResetUser(u)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span className="hidden lg:inline">비밀번호 초기화</span>
                          <span className="lg:hidden">초기화</span>
                        </button>
                        {u.id !== currentUser.id &&
                          u.status !== "LOCKED" &&
                          !(u.role === "ADMIN" && u.status === "ACTIVE" && activeAdminCount <= 1) && (
                            <button
                              type="button"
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
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* TAB 2: ADMISSION SCHEDULES */}
      {tab === "schedules" && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateSchedule}
            className="surface-panel space-y-3 p-5 text-sm"
          >
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <label
                  htmlFor="new-sc-name"
                  className="mb-1 block text-xs font-medium text-[#475569]"
                >
                  일정명
                </label>
                <input
                  id="new-sc-name"
                  required
                  value={scName}
                  onChange={(e) => setScName(e.target.value)}
                  placeholder="예: 2027 정시 추가모집"
                  className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
                />
              </div>
              <div>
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
                  value={scDate}
                  onChange={(e) => setScDate(e.target.value)}
                  className={`tnum h-10 rounded-lg border px-3.5 outline-none focus:border-[#0F3D75] ${
                    isNewSchedulePast ? "border-amber-400 bg-amber-50/40" : "hairline-strong bg-white"
                  }`}
                />
              </div>
              <button
                type="submit"
                className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
              >
                일정 등록
              </button>
            </div>
            {isNewSchedulePast && (
              <p className="text-xs font-medium text-[#B45309]">
                선택한 기준일자({scDate})는 오늘({todayKst})보다 이전 날짜입니다. 등록 시 확인 창이
                표시됩니다.
              </p>
            )}
          </form>

          <div className="surface-panel overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
                  <th className="px-4 py-3.5 font-medium">일정명</th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">기준일자</th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">연결 규칙</th>
                  <th className="sticky-action-col bg-[#F8FAFC] px-4 py-3.5 text-right font-medium whitespace-nowrap">
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {sortedSchedules.map((sc) => {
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
                            type="button"
                            onClick={() => {
                              setEditingSchedule(sc);
                              setEditScName(sc.name);
                              setEditScDate(sc.baseDate);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#0F3D75] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            수정
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteSchedule(sc)}
                            className="cursor-pointer font-medium text-[#C81E1E] hover:underline"
                          >
                            삭제
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: POLICY, COST GUARDRAIL, PERMISSIONS & FULL AUDIT LOGS */}
      {tab === "policy" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            {/* Monthly Cost Bar (KRW-first + 80% / 100% Budget Warnings) */}
            <div className="surface-panel space-y-3 p-6 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-[#111827]">이번 달 AI 비용</span>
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
                  <span className="text-xs font-medium text-[#4B5563]">
                    {" "}
                    / {formatKrwApprox(policy.monthlyBudgetUsd)} ({rawBudgetPct}%)
                  </span>
                </div>
              </div>
              <div
                role="progressbar"
                aria-label="이번 달 AI 예산 집행률"
                aria-valuenow={budgetBarPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]"
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${budgetBarPct}%`, backgroundColor: budgetBarColor }}
                />
              </div>
              <div className="tnum flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
                <span>
                  달러 기준 {formatUsd(totalSpent)} / {formatUsd(policy.monthlyBudgetUsd)}
                </span>
                <span>{EXCHANGE_RATE_LABEL}</span>
              </div>
            </div>

            {/* Keyed Policy Form */}
            <PolicyForm key={policyFormKey} policy={policy} onSave={updatePolicy} />
          </div>

          <div className="space-y-5 lg:col-span-6">
            {/* Permission Matrix (Accessible SR-Only Labels) */}
            <div className="surface-panel p-6 text-sm">
              <div className="mb-4 text-base font-bold text-[#111827]">역할별 권한</div>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b hairline text-[13px] text-[#4B5563]">
                    <th className="py-2.5 font-semibold">기능</th>
                    <th className="py-2.5 text-center font-semibold">요청자</th>
                    <th className="py-2.5 text-center font-semibold">검수자</th>
                    <th className="py-2.5 text-center font-semibold">관리자</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline text-[13px]">
                  {PERMISSION_ROWS.map((row) => (
                    <tr key={row.feature}>
                      <td className="py-2.5 font-medium text-[#111827]">{row.feature}</td>
                      <td
                        className="py-2.5 text-center"
                        title={row.REQUESTER ? "허용" : "미허용"}
                      >
                        <span aria-hidden="true">{row.REQUESTER ? "●" : "—"}</span>
                        <span className="sr-only">{row.REQUESTER ? "허용" : "미허용"}</span>
                      </td>
                      <td
                        className="py-2.5 text-center"
                        title={row.REVIEWER ? "허용" : "미허용"}
                      >
                        <span aria-hidden="true">{row.REVIEWER ? "●" : "—"}</span>
                        <span className="sr-only">{row.REVIEWER ? "허용" : "미허용"}</span>
                      </td>
                      <td
                        className="py-2.5 text-center text-[#0F3D75]"
                        title={row.ADMIN ? "허용" : "미허용"}
                      >
                        <span aria-hidden="true">{row.ADMIN ? "●" : "—"}</span>
                        <span className="sr-only">{row.ADMIN ? "허용" : "미허용"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Full Audit Log Explorer */}
            <div className="surface-panel space-y-4 p-6 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-base font-bold text-[#111827]">
                  변경 이력 ({filteredAudits.length})
                </div>
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 text-xs font-semibold hover:bg-[#EEF2F6]"
                >
                  <Download className="h-3.5 w-3.5" />
                  이력 CSV
                </button>
              </div>

              <div>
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
                  className="h-9 w-full rounded-lg border hairline-strong px-3 text-[13px] outline-none focus:border-[#0F3D75]"
                />
              </div>

              <div className="divide-y divide-hairline text-[13px]">
                {visibleAudits.length === 0 ? (
                  <div className="py-6 text-center text-[#4B5563]">일치하는 변경 이력이 없습니다.</div>
                ) : (
                  visibleAudits.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <span className="font-semibold text-[#111827]">{a.action}</span>
                        <span className="ml-1.5 text-[#4B5563]">· {a.target}</span>
                      </div>
                      <span className="tnum text-xs text-[#4B5563]">
                        {a.actor} · {a.createdAt}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {auditTotalPages > 1 && (
                <div className="tnum flex items-center justify-center gap-1.5 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={safeAuditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="h-8 cursor-pointer rounded-md border hairline-strong bg-white px-2.5 font-medium disabled:opacity-40"
                  >
                    이전
                  </button>
                  <span className="px-2 text-[#4B5563]">
                    {safeAuditPage} / {auditTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeAuditPage >= auditTotalPages}
                    onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                    className="h-8 cursor-pointer rounded-md border hairline-strong bg-white px-2.5 font-medium disabled:opacity-40"
                  >
                    다음
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit User Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? "사용자 정보 수정" : "사용자 추가"}
      >
        <form noValidate onSubmit={handleSaveUser} className="space-y-4 text-sm">
          <div>
            <label htmlFor="u-name" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
              이름
            </label>
            <input
              id="u-name"
              required
              value={uName}
              onChange={(e) => {
                setUName(e.target.value);
                if (userError) setUserError(null);
              }}
              placeholder="이름"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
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
              type="email"
              disabled={Boolean(editingUser)}
              value={uEmail}
              onChange={(e) => {
                setUEmail(e.target.value);
                setUserError(null);
              }}
              placeholder="name@cnsu.ac.kr"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75] disabled:bg-[#F8FAFC] disabled:text-[#4B5563]"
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
              value={uRole}
              onChange={(e) => {
                setURole(e.target.value as UserRole);
                setUserError(null);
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
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]"
            >
              {userError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold"
            >
              취소
            </button>
            <button
              type="submit"
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              {editingUser ? "저장" : "추가"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Schedule Modal */}
      <Modal
        open={Boolean(editingSchedule)}
        onClose={() => setEditingSchedule(null)}
        title="입시 일정 수정"
      >
        <form onSubmit={handleSaveEditSchedule} className="space-y-4 text-sm">
          <div>
            <label htmlFor="edit-sc-name" className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]">
              일정명
            </label>
            <input
              id="edit-sc-name"
              required
              value={editScName}
              onChange={(e) => setEditScName(e.target.value)}
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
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
              value={editScDate}
              onChange={(e) => setEditScDate(e.target.value)}
              className="tnum h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
            {editScDate && editScDate < todayKst && (
              <p className="mt-1 text-xs font-medium text-[#B45309]">
                선택한 날짜가 오늘({todayKst})보다 이전입니다. 저장 시 확인 창이 표시됩니다.
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingSchedule(null)}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold"
            >
              취소
            </button>
            <button
              type="submit"
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white"
            >
              저장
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

      {/* One-Time Temp Password Display Modal (Honest HTTP-Safe Copy) */}
      <Modal
        open={Boolean(issuedTempPassword)}
        onClose={() => setIssuedTempPassword(null)}
        title="임시 비밀번호 발급 완료"
        description="보안상 이 창을 닫으면 임시 비밀번호를 다시 확인할 수 없습니다."
      >
        {issuedTempPassword && (
          <div className="space-y-4 text-sm">
            <div className="surface-inset p-4">
              <div className="text-xs text-[#4B5563]">
                대상 계정: {issuedTempPassword.name} ({issuedTempPassword.email})
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <code className="tnum select-all rounded bg-white px-3 py-1.5 text-base font-bold tracking-wider text-[#0F3D75] ring-1 ring-slate-200">
                  {issuedTempPassword.tempPassword}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyTempPassword(issuedTempPassword.tempPassword)}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold hover:bg-[#EEF2F6]"
                >
                  {tempPwCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#157347]" />
                      <span className="text-[#157347]">복사됨</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>복사</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <p className="text-xs text-[#4B5563]">
              발급된 임시 비밀번호는 교내 이메일({issuedTempPassword.email})로도 자동 발송되며,
              사용자는 첫 로그인 후 비밀번호를 반드시 변경해야 합니다.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedTempPassword(null)}
                className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white"
              >
                확인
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
          pendingToggleUser?.status === "ACTIVE" ? "계정을 비활성화할까요?" : "계정을 다시 활성화할까요?"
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
        message={`‘${pendingDeleteSchedule?.name ?? ""}’ (${pendingDeleteSchedule?.baseDate ?? ""}) 일정을 삭제합니다. 연결된 자동 생성 규칙이 있으면 삭제가 차단됩니다.`}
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
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <AdminSettingsInner />
    </Suspense>
  );
}
