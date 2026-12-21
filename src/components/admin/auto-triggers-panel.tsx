"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { useAppStore } from "@/lib/mock-store";
import { getTodayKstStr, subtractDays } from "@/lib/utils/date";
import { TTS_VOICES, type AutoTrigger, type VideoDurationSec } from "@/types/domain";

const TRIGGER_TOPIC_PRESETS = [
  "원서접수 일정 안내",
  "학과·실습실 소개",
  "면접 장소·전형 안내",
  "캠퍼스·기숙사 이용방법",
] as const;

export function AutoTriggersPanel() {
  const {
    schedules,
    triggers,
    toggleTrigger,
    addTrigger,
    updateTrigger,
    deleteTrigger,
    showToast,
  } = useAppStore();

  const [togglingTriggerIds, setTogglingTriggerIds] = useState<Set<number>>(() => new Set());
  const togglingTriggerIdsRef = useRef<Set<number>>(new Set());

  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [editingTriggerId, setEditingTriggerId] = useState<number | null>(null);
  const [trigName, setTrigName] = useState("");
  const [trigScheduleId, setTrigScheduleId] = useState<number>(schedules[0]?.id ?? 0);
  const [trigOffsetText, setTrigOffsetText] = useState<string>("7");
  const [trigDur, setTrigDur] = useState<VideoDurationSec>(20);
  const [trigVoice, setTrigVoice] = useState<string>("ko_female_bright");
  const [trigError, setTrigError] = useState<string | null>(null);
  const [trigSubmitting, setTrigSubmitting] = useState(false);
  const trigSubmittingRef = useRef(false);
  const [pendingDeleteTrigger, setPendingDeleteTrigger] = useState<AutoTrigger | null>(null);

  const trimmedOffset = trigOffsetText.trim();
  const parsedTrigOffset = /^\d+$/.test(trimmedOffset) ? Number(trimmedOffset) : Number.NaN;
  const isTrigOffsetInvalid =
    !Number.isInteger(parsedTrigOffset) || parsedTrigOffset < 0 || parsedTrigOffset > 90;

  const selectedSchedule = schedules.find((s) => s.id === trigScheduleId);
  const computedTriggerRunDate =
    selectedSchedule && !isTrigOffsetInvalid
      ? subtractDays(selectedSchedule.baseDate, parsedTrigOffset)
      : null;
  const isComputedRunDatePast =
    Boolean(computedTriggerRunDate) &&
    computedTriggerRunDate !== "-" &&
    computedTriggerRunDate! < getTodayKstStr();

  const handleToggleTrigger = async (id: number) => {
    if (togglingTriggerIdsRef.current.has(id)) return;
    togglingTriggerIdsRef.current.add(id);
    setTogglingTriggerIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      await toggleTrigger(id);
    } finally {
      togglingTriggerIdsRef.current.delete(id);
      setTogglingTriggerIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const openNewTriggerModal = () => {
    if (schedules.length === 0) {
      showToast("먼저 위에서 기준 입시 일정을 1건 이상 등록해 주세요.", {
        type: "warning",
      });
      return;
    }
    const today = getTodayKstStr();
    const upcomingForD7 = schedules.find((s) => {
      const runDate = subtractDays(s.baseDate, 7);
      return runDate !== "-" && runDate >= today;
    });
    const upcomingAny = schedules.find((s) => s.baseDate >= today);
    const defaultSched = upcomingForD7 ?? upcomingAny ?? schedules[0];
    setEditingTriggerId(null);
    setTrigName("");
    setTrigScheduleId(defaultSched.id);
    setTrigOffsetText(upcomingForD7 ? "7" : upcomingAny ? "0" : "7");
    setTrigDur(20);
    setTrigVoice("ko_female_bright");
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const openEditTriggerModal = (t: AutoTrigger) => {
    setEditingTriggerId(t.id);
    setTrigName(t.name);
    const hasSchedule = schedules.some((s) => s.id === t.scheduleId);
    const today = getTodayKstStr();
    const fallbackSched = schedules.find((s) => s.baseDate >= today) ?? schedules[0];
    setTrigScheduleId(hasSchedule ? t.scheduleId : (fallbackSched?.id ?? 0));
    setTrigOffsetText(String(t.offsetDays));
    setTrigDur(t.durationSec);
    setTrigVoice(t.ttsVoice);
    setTrigError(
      hasSchedule
        ? null
        : "기존에 연결된 입시 일정이 삭제되었습니다. 새 기준 입시 일정을 확인해 주세요.",
    );
    setTriggerModalOpen(true);
  };

  const handleSaveTrigger = async (e: FormEvent) => {
    e.preventDefault();
    if (trigSubmittingRef.current || trigSubmitting) return;
    if (!trigName.trim()) {
      setTrigError("일정 알림명을 입력해 주세요.");
      document.getElementById("trig-name")?.focus();
      return;
    }
    if (!schedules.some((s) => s.id === trigScheduleId)) {
      setTrigError("기준 입시 일정을 선택해 주세요.");
      document.getElementById("trig-schedule")?.focus();
      return;
    }
    if (isTrigOffsetInvalid) {
      setTrigError(null);
      document.getElementById("trig-offset")?.focus();
      return;
    }
    if (isComputedRunDatePast) {
      setTrigError("예정 생성일이 오늘 이전입니다. 기준 입시일정 또는 며칠 전 값을 조정해 주세요.");
      document.getElementById("trig-offset")?.focus();
      return;
    }
    trigSubmittingRef.current = true;
    setTrigSubmitting(true);
    try {
      const payload = {
        name: trigName.trim(),
        scheduleId: trigScheduleId,
        offsetDays: parsedTrigOffset,
        durationSec: trigDur,
        ttsVoice: trigVoice,
        active: editingTriggerId
          ? (triggers.find((x) => x.id === editingTriggerId)?.active ?? true)
          : true,
      };
      const ok = editingTriggerId
        ? await updateTrigger(editingTriggerId, payload)
        : await addTrigger(payload);
      if (ok) {
        setTrigError(null);
        setTriggerModalOpen(false);
      }
    } finally {
      trigSubmittingRef.current = false;
      setTrigSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="auto-triggers-heading" className="space-y-4 pt-2">
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <h2 id="auto-triggers-heading" className="text-base font-bold text-[#0F172A]">
              일정 알림 · 초안 예약 ({triggers.length})
            </h2>
            <InfoTip
              label="일정 알림 · 초안 예약 안내"
              text="입시 일정 기준일 D-n 전에 담당자에게 알림을 보내고 홍보영상 임시저장 초안을 자동 준비합니다. 상세 대본·등장인물·장면 구성은 생성된 초안을 ‘새 영상 만들기’ 스튜디오에서 편집할 수 있습니다."
            />
          </div>
          <p className="text-xs text-[#475569]">
            위 입시 일정에 연결된 초안 예약 규칙을 관리합니다. 일정을 삭제하려면 연결된 규칙을 먼저 정리해 주세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/requests/new"
            className="hidden text-xs font-semibold text-[#0F3D75] hover:underline sm:inline"
          >
            상세 대본 구성은 스튜디오에서 →
          </Link>
          <button
            id="add-trigger-btn"
            type="button"
            onClick={openNewTriggerModal}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            초안 예약 추가
          </button>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="space-y-3 md:hidden">
        {triggers.length === 0 ? (
          <div className="surface-panel p-8 text-center text-sm text-[#475569]">
            등록된 일정 알림 · 초안 예약이 없습니다.
          </div>
        ) : (
          triggers.map((t) => {
            const sc = schedules.find((s) => s.id === t.scheduleId);
            const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
            return (
              <div key={t.id} className="surface-panel space-y-2.5 p-4 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[#111827]">{t.name}</div>
                    <div className="tnum mt-0.5 text-xs text-[#475569]">
                      {sc?.name ?? "-"} · {t.offsetDays}일 전 · {t.durationSec}초
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={togglingTriggerIds.has(t.id)}
                    aria-label={`${t.name} 규칙 활성화 토글 (현재 ${t.active ? "ON" : "OFF"})`}
                    aria-pressed={t.active}
                    onClick={() => void handleToggleTrigger(t.id)}
                    className={`min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-bold disabled:opacity-45 sm:min-h-[32px] sm:min-w-0 ${
                      t.active ? "bg-[#E7F5EE] text-[#065F46]" : "bg-slate-200 text-[#334155]"
                    }`}
                  >
                    {t.active ? "ON" : "OFF"}
                  </button>
                </div>
                <div className="flex items-center justify-between border-t hairline pt-2.5 text-xs">
                  <span className="tnum text-[#475569]">
                    실행 예정일 <strong className="text-[#0F3D75]">{runDate}</strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label={`${t.name} 규칙 수정`}
                      onClick={() => openEditTriggerModal(t)}
                      className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] sm:min-h-[32px]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      수정
                    </button>
                    <button
                      type="button"
                      aria-label={`${t.name} 규칙 삭제`}
                      onClick={() => setPendingDeleteTrigger(t)}
                      className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-[#C81E1E] sm:min-h-[32px]"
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

      {/* Desktop Table (>= md) */}
      <div className="surface-panel hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">일정 알림 · 초안 예약 목록</caption>
          <thead>
            <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
              <th scope="col" className="px-4 py-3.5 font-semibold">
                예약명
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                기준 일정
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                실행 예정일
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                길이
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                활성
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5 text-right font-semibold">
                관리
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {triggers.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-10 text-center text-sm text-[#475569]">
                  등록된 일정 알림 · 초안 예약이 없습니다.
                </td>
              </tr>
            ) : (
              triggers.map((t) => {
                const sc = schedules.find((s) => s.id === t.scheduleId);
                const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
                return (
                  <tr key={t.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5 font-semibold text-[#111827]">{t.name}</td>
                    <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                      {sc?.name ?? "-"} ({t.offsetDays}일 전)
                    </td>
                    <td className="tnum whitespace-nowrap px-4 py-3.5 font-semibold text-[#0F3D75]">
                      {runDate}
                    </td>
                    <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                      {t.durationSec}초
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <button
                        type="button"
                        disabled={togglingTriggerIds.has(t.id)}
                        aria-label={`${t.name} 규칙 활성화 토글 (현재 ${t.active ? "ON" : "OFF"})`}
                        onClick={() => void handleToggleTrigger(t.id)}
                        aria-pressed={t.active}
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold disabled:opacity-45 ${
                          t.active ? "bg-[#E7F5EE] text-[#065F46]" : "bg-slate-200 text-[#334155]"
                        }`}
                      >
                        {t.active ? "ON" : "OFF"}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right text-[0.8125rem]">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          aria-label={`${t.name} 규칙 수정`}
                          onClick={() => openEditTriggerModal(t)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/8 hover:underline"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          수정
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.name} 규칙 삭제`}
                          onClick={() => setPendingDeleteTrigger(t)}
                          className="inline-flex h-8 cursor-pointer items-center rounded-md px-2 font-semibold text-[#C81E1E] hover:bg-red-50 hover:underline"
                        >
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Auto-Trigger Modal */}
      <Modal
        open={triggerModalOpen}
        preventClose={trigSubmitting}
        onClose={() => {
          if (trigSubmittingRef.current) return;
          setTrigError(null);
          setTriggerModalOpen(false);
        }}
        returnFocusSelector="#add-trigger-btn"
        title={editingTriggerId ? "입시 일정 알림 · 초안 예약 수정" : "입시 일정 알림 · 초안 예약 추가"}
      >
        <form onSubmit={handleSaveTrigger} noValidate className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="trig-name"
              className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
            >
              일정 알림 · 초안 예약명 (포함 주제) <span className="text-[#C81E1E]">*</span>
            </label>
            <input
              id="trig-name"
              required
              aria-required="true"
              maxLength={120}
              aria-invalid={Boolean(trigError && !trigName.trim())}
              aria-describedby={trigError ? "trig-form-error trig-name-hint" : "trig-name-hint"}
              value={trigName}
              onChange={(e) => {
                setTrigName(e.target.value);
                if (trigError) setTrigError(null);
              }}
              placeholder="예: 2027 정시 원서접수 7일 전 · 면접 장소·전형 안내"
              className={`h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
                trigError && !trigName.trim()
                  ? "border-[#C81E1E] bg-red-50/40"
                  : "hairline-strong bg-white"
              }`}
            />
            <p id="trig-name-hint" className="mt-1 text-xs text-[#475569]">
              필수 입력 — 아래 빠른 주제 칩을 눌러 자동으로 채울 수도 있습니다.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#64748B]">포함 주제 빠른 입력:</span>
              {TRIGGER_TOPIC_PRESETS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    const schedPrefix = selectedSchedule ? `${selectedSchedule.name} · ` : "";
                    setTrigName(`${schedPrefix}${topic}`.slice(0, 120));
                    if (trigError) setTrigError(null);
                  }}
                  className="cursor-pointer rounded-full border hairline-strong bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#334155] hover:border-[#0F3D75] hover:text-[#0F3D75]"
                >
                  + {topic}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="trig-schedule"
              className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
            >
              기준 입시일정
            </label>
            <Select
              id="trig-schedule"
              wrapperClassName="w-full"
              value={trigScheduleId}
              aria-invalid={Boolean(trigError && !schedules.some((s) => s.id === trigScheduleId))}
              aria-describedby={trigError ? "trig-form-error" : undefined}
              onChange={(e) => {
                setTrigScheduleId(Number(e.target.value));
                if (trigError) setTrigError(null);
              }}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.baseDate})
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="trig-offset"
                  className="mb-1.5 block whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]"
                >
                  기준일 D-n (0~90일)
                </label>
                <input
                  id="trig-offset"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={trigOffsetText}
                  aria-invalid={isTrigOffsetInvalid}
                  aria-describedby={isTrigOffsetInvalid ? "trig-offset-error" : undefined}
                  onChange={(e) => {
                    setTrigOffsetText(e.target.value);
                    if (trigError) setTrigError(null);
                  }}
                  className={`tnum h-10 w-full rounded-lg border px-3 focus:border-[#0F3D75] ${
                    isTrigOffsetInvalid ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
                  }`}
                />
              </div>
              {selectedSchedule && (
                <div className="flex flex-col justify-end sm:col-span-2">
                  <div className="tnum flex h-10 items-center justify-between rounded-lg bg-[#EEF2F6] px-3.5 text-[0.8125rem] text-[#0F172A]">
                    <span className="text-[#475569]">실행 예정일</span>
                    <strong className={isComputedRunDatePast ? "text-[#92400E]" : "text-[#0F3D75]"}>
                      {isTrigOffsetInvalid ? "범위 확인 필요" : computedTriggerRunDate}
                    </strong>
                  </div>
                </div>
              )}
            </div>
            {isTrigOffsetInvalid && (
              <p
                id="trig-offset-error"
                role="alert"
                className="text-xs font-medium text-[#991B1B]"
              >
                0~90 사이의 정수만 입력해 주세요. (음수·소수·90일 초과는 설정할 수 없습니다)
              </p>
            )}
            {isComputedRunDatePast && (
              <p
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#92400E]"
              >
                계산된 실행 예정일({computedTriggerRunDate})은 이미 지난 날짜이므로 올해는 자동
                준비되지 않습니다. 일수 또는 기준 일정을 확인해 주세요.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="trig-dur"
                className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
              >
                길이
              </label>
              <Select
                id="trig-dur"
                wrapperClassName="w-full"
                value={trigDur}
                onChange={(e) => setTrigDur(Number(e.target.value) as VideoDurationSec)}
              >
                <option value={10}>10초</option>
                <option value={15}>15초</option>
                <option value={20}>20초</option>
                <option value={25}>25초</option>
                <option value={30}>30초</option>
              </Select>
            </div>
            <div>
              <label
                htmlFor="trig-voice"
                className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
              >
                목소리
              </label>
              <Select
                id="trig-voice"
                wrapperClassName="w-full"
                value={trigVoice}
                onChange={(e) => setTrigVoice(e.target.value)}
              >
                {TTS_VOICES.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {trigError && (
            <div
              id="trig-form-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#991B1B]"
            >
              {trigError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={trigSubmitting}
              onClick={() => {
                if (trigSubmittingRef.current) return;
                setTrigError(null);
                setTriggerModalOpen(false);
              }}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#F8FAFC] disabled:opacity-45"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={trigSubmitting || isTrigOffsetInvalid || isComputedRunDatePast}
              title={
                isComputedRunDatePast
                  ? "이미 지난 실행 예정일로는 규칙을 등록할 수 없습니다."
                  : undefined
              }
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {trigSubmitting ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Trigger Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteTrigger)}
        onClose={() => setPendingDeleteTrigger(null)}
        returnFocusSelector="#add-trigger-btn"
        title="초안 예약 규칙을 삭제하시겠습니까?"
        message={`‘${pendingDeleteTrigger?.name ?? ""}’ 규칙을 삭제하면 예정일에 홍보영상 초안이 자동 준비되지 않습니다.`}
        confirmLabel="규칙 삭제"
        danger
        onConfirm={async () => {
          if (pendingDeleteTrigger) await deleteTrigger(pendingDeleteTrigger.id);
          setPendingDeleteTrigger(null);
        }}
      />
    </section>
  );
}
