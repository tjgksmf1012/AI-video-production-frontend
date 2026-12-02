"use client";

import { KeyRound, LockOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";
import { CNSU_DEPARTMENTS, ROLE_LABEL, type UserRole } from "@/types/domain";

const PERMISSION_ROWS = [
  { feature: "영상 제작 요청 · 임시저장 (S03)", REQUESTER: true, REVIEWER: false, ADMIN: true },
  { feature: "자동 생성 규칙 관리 (S04)", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "실패 단계 수동 재시도 (S05)", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "검수 승인 · 수정요청 · 부분재생성 (S06)", REQUESTER: false, REVIEWER: true, ADMIN: true },
  { feature: "배포 실행 · 예약 · 취소 (S07)", REQUESTER: false, REVIEWER: false, ADMIN: true },
  { feature: "사용자 · 일정 · 비용 정책 (S08)", REQUESTER: false, REVIEWER: false, ADMIN: true },
];

export default function AdminSettingsPage() {
  const {
    currentUser,
    users,
    schedules,
    triggers,
    requests,
    policy,
    audits,
    addUser,
    unlockUser,
    resetUserPassword,
    toggleUserActive,
    addSchedule,
    deleteSchedule,
    updatePolicy,
  } = useAppStore();

  const [tab, setTab] = useState<"users" | "schedules" | "policy">("users");
  const [userModal, setUserModal] = useState(false);
  const [uName, setUName] = useState("");
  const [uDept, setUDept] = useState<string>(CNSU_DEPARTMENTS[0]);
  const [uEmail, setUEmail] = useState("");
  const [uRole, setURole] = useState<UserRole>("REQUESTER");

  const [scName, setScName] = useState("");
  const [scDate, setScDate] = useState("");

  const [costLimit, setCostLimit] = useState(policy.costLimitUsd);
  const [monthlyBudget, setMonthlyBudget] = useState(policy.monthlyBudgetUsd);
  const [wmEnabled, setWmEnabled] = useState(policy.aiWatermarkEnabled);
  const [wmText, setWmText] = useState(policy.aiWatermarkText);

  if (currentUser?.role !== "ADMIN") {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-3 p-10 text-center">
        <div className="text-base font-bold">관리자 전용 화면이에요</div>
        <p className="text-xs text-[#525866]">
          우측 상단 프로필 메뉴에서 관리자 역할로 전환하거나 홈으로 이동해 주세요.
        </p>
        <Link
          href="/"
          className="inline-block rounded-md bg-[#0F3D75] px-4 py-2 text-xs font-semibold text-white"
        >
          홈으로
        </Link>
      </div>
    );
  }

  const totalSpent = requests.reduce((sum, r) => sum + r.totalCostUsd, 0);
  const budgetPct = Math.min(100, Math.round((totalSpent / Math.max(1, policy.monthlyBudgetUsd)) * 100));

  const handleCreateUser = (e: FormEvent) => {
    e.preventDefault();
    if (!uName.trim() || !uEmail.trim()) return;
    addUser({ name: uName.trim(), dept: uDept, email: uEmail.trim(), role: uRole });
    setUName("");
    setUEmail("");
    setUserModal(false);
  };

  const handleCreateSchedule = (e: FormEvent) => {
    e.preventDefault();
    if (!scName.trim() || !scDate) return;
    addSchedule(scName.trim(), scDate);
    setScName("");
    setScDate("");
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-3">
        <div className="flex items-center gap-5">
          <h1 className="text-lg font-bold tracking-tight">시스템 설정</h1>
          <div className="flex items-center gap-4 text-xs font-semibold">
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
                onClick={() => setTab(t.id)}
                className={`cursor-pointer pb-1 ${
                  tab === t.id
                    ? "border-b-2 border-[#0F3D75] text-[#0F3D75]"
                    : "text-[#525866] hover:text-[#111315]"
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
            onClick={() => setUserModal(true)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0F3D75] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
          >
            <Plus className="h-3.5 w-3.5" />
            사용자 추가
          </button>
        )}
      </div>

      {/* TAB 1: USERS (Unlock + Password Reset!) */}
      {tab === "users" && (
        <div className="surface-panel overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b hairline bg-[#FAFAF8] text-[#525866]">
                <th className="p-3 font-semibold">이름 · 부서</th>
                <th className="p-3 font-semibold">이메일</th>
                <th className="p-3 font-semibold">역할</th>
                <th className="p-3 font-semibold">상태</th>
                <th className="p-3 font-semibold">최근 로그인</th>
                <th className="p-3 text-right font-semibold">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y hairline">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F7F7F5]">
                  <td className="p-3">
                    <div className="font-semibold text-[#111315]">{u.name}</div>
                    <div className="text-[11px] text-[#525866]">{u.dept}</div>
                  </td>
                  <td className="p-3 text-[#525866]">{u.email}</td>
                  <td className="p-3 font-semibold">{ROLE_LABEL[u.role]}</td>
                  <td className="p-3">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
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
                  <td className="tnum p-3 text-[#525866]">{u.lastLoginAt}</td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {u.status === "LOCKED" && (
                        <button
                          type="button"
                          onClick={() => unlockUser(u.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#0F3D75] px-2 py-1 font-semibold text-white"
                        >
                          <LockOpen className="h-3 w-3" />
                          잠금 해제
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => resetUserPassword(u.id)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border hairline-strong bg-white px-2 py-1 font-semibold hover:bg-[#F0EFEA]"
                      >
                        <KeyRound className="h-3 w-3" />
                        초기화
                      </button>
                      {u.id !== currentUser.id && u.status !== "LOCKED" && (
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u.id)}
                          className="cursor-pointer text-[#525866] hover:text-[#C81E1E]"
                        >
                          {u.status === "ACTIVE" ? "비활성" : "활성"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: ADMISSION SCHEDULES */}
      {tab === "schedules" && (
        <div className="space-y-4">
          <form onSubmit={handleCreateSchedule} className="surface-panel flex flex-wrap gap-2 p-4 text-xs">
            <input
              required
              value={scName}
              onChange={(e) => setScName(e.target.value)}
              placeholder="일정명 (예: 2027 정시 추가모집)"
              className="min-w-[220px] flex-1 rounded-md border hairline-strong px-3 py-2 outline-none focus:border-[#0F3D75]"
            />
            <input
              required
              type="date"
              value={scDate}
              onChange={(e) => setScDate(e.target.value)}
              className="tnum rounded-md border hairline-strong px-3 py-2 outline-none"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-2 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              등록
            </button>
          </form>

          <div className="surface-panel overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b hairline bg-[#FAFAF8] text-[#525866]">
                  <th className="p-3 font-semibold">일정명</th>
                  <th className="p-3 font-semibold">기준일자</th>
                  <th className="p-3 font-semibold">연결 규칙</th>
                  <th className="p-3 text-right font-semibold">삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y hairline">
                {schedules.map((sc) => {
                  const linked = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
                  return (
                    <tr key={sc.id} className="hover:bg-[#F7F7F5]">
                      <td className="p-3 font-semibold text-[#111315]">{sc.name}</td>
                      <td className="tnum p-3 text-[#525866]">{sc.baseDate}</td>
                      <td className="tnum p-3 text-[#525866]">{linked}건 활성</td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => deleteSchedule(sc.id)}
                          className="cursor-pointer font-semibold text-[#C81E1E] hover:underline"
                        >
                          삭제
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: POLICY, COST GUARDRAIL, PERMISSIONS & AUDIT LOGS */}
      {tab === "policy" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            {/* Monthly Cost Bar */}
            <div className="surface-panel space-y-2.5 p-5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">이번 달 AI 비용</span>
                <span className="tnum font-bold text-[#0F3D75]">
                  ${totalSpent.toFixed(2)} / ${policy.monthlyBudgetUsd}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEBE6]">
                <div
                  className="h-full rounded-full bg-[#0F3D75]"
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {/* Policy Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updatePolicy({
                  costLimitUsd: costLimit,
                  monthlyBudgetUsd: monthlyBudget,
                  aiWatermarkEnabled: wmEnabled,
                  aiWatermarkText: wmText,
                });
              }}
              className="surface-panel space-y-4 p-5 text-xs"
            >
              <div className="text-sm font-bold">비용 · AI 표기 정책</div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 flex items-center gap-1 font-semibold text-[#525866]">
                    <span>요청당 상한 ($)</span>
                    <InfoTip text="재생성·재시도 포함 1건당 누적 비용이 이 금액을 넘으면 추가 실행을 차단합니다." />
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={2}
                    max={50}
                    value={costLimit}
                    onChange={(e) => setCostLimit(Number(e.target.value))}
                    className="tnum w-full rounded-md border hairline-strong px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#525866]">월 예산 ($)</label>
                  <input
                    type="number"
                    step="10"
                    min={20}
                    max={2000}
                    value={monthlyBudget}
                    onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                    className="tnum w-full rounded-md border hairline-strong px-3 py-2 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t hairline pt-3">
                <label className="flex cursor-pointer items-center justify-between font-semibold">
                  <span>AI 기본법 표기 기본 적용</span>
                  <input
                    type="checkbox"
                    checked={wmEnabled}
                    onChange={(e) => setWmEnabled(e.target.checked)}
                  />
                </label>
                <input
                  value={wmText}
                  onChange={(e) => setWmText(e.target.value)}
                  className="w-full rounded-md border hairline-strong px-3 py-2 outline-none"
                />
              </div>

              <button
                type="submit"
                className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-2 font-semibold text-white hover:bg-[#0A2E5C]"
              >
                정책 저장
              </button>
            </form>
          </div>

          <div className="space-y-4 lg:col-span-6">
            {/* Permission Matrix */}
            <div className="surface-panel p-5 text-xs">
              <div className="mb-3 text-sm font-bold">역할별 권한</div>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b hairline text-[#525866]">
                    <th className="py-2 font-semibold">기능</th>
                    <th className="py-2 text-center font-semibold">요청자</th>
                    <th className="py-2 text-center font-semibold">검수자</th>
                    <th className="py-2 text-center font-semibold">관리자</th>
                  </tr>
                </thead>
                <tbody className="divide-y hairline">
                  {PERMISSION_ROWS.map((row) => (
                    <tr key={row.feature}>
                      <td className="py-2">{row.feature}</td>
                      <td className="py-2 text-center">{row.REQUESTER ? "●" : "—"}</td>
                      <td className="py-2 text-center">{row.REVIEWER ? "●" : "—"}</td>
                      <td className="py-2 text-center text-[#0F3D75]">{row.ADMIN ? "●" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Audit Logs */}
            <div className="surface-panel p-5 text-xs">
              <div className="mb-3 text-sm font-bold">변경 이력</div>
              <div className="divide-y hairline">
                {audits.slice(0, 6).map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-semibold">{a.action}</span>
                      <span className="ml-1.5 text-[#525866]">· {a.target}</span>
                    </div>
                    <span className="tnum text-[11px] text-[#525866]">
                      {a.actor} · {a.createdAt}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add User Modal */}
      {userModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setUserModal(false)}
        >
          <form
            onSubmit={handleCreateUser}
            onClick={(e) => e.stopPropagation()}
            className="surface-panel w-full max-w-sm space-y-3.5 p-6 text-xs shadow-2xl"
          >
            <h3 className="text-base font-bold">사용자 추가</h3>
            <input
              required
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              placeholder="이름"
              className="w-full rounded-md border hairline-strong px-3 py-2 outline-none"
            />
            <select
              value={uDept}
              onChange={(e) => setUDept(e.target.value)}
              className="w-full rounded-md border hairline-strong px-3 py-2 outline-none"
            >
              {CNSU_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <input
              required
              type="email"
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              placeholder="이메일 (name@cnsu.ac.kr)"
              className="w-full rounded-md border hairline-strong px-3 py-2 outline-none"
            />
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as UserRole)}
              className="w-full rounded-md border hairline-strong px-3 py-2 outline-none"
            >
              <option value="REQUESTER">요청자</option>
              <option value="REVIEWER">검수자</option>
              <option value="ADMIN">관리자</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUserModal(false)}
                className="cursor-pointer rounded-md border hairline-strong px-3 py-1.5 font-semibold"
              >
                취소
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-1.5 font-semibold text-white"
              >
                추가
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
