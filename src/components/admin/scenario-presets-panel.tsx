"use client";

/**
 * [화면 S08 하위 컴포넌트] 시나리오 프리셋 관리 패널 (`ScenarioPresetsPanel`)
 *
 * - 관리자 설정(`/admin/settings`)의 '시나리오 프리셋' 탭에서 렌더링된다.
 * - '새 영상 만들기' 스튜디오 상단에 노출되는 학과·스토리·대화형 추천 템플릿을
 *   관리자가 추가·수정·정렬 순서 조정·스튜디오 표시/숨김 토글·영구 삭제할 수 있다.
 * - 데이터 연동: 부모 설정 페이지가 `useAppStore`의 API 액션(`addScenarioPreset`,
 *   `updateScenarioPreset`, `deleteScenarioPreset`)을 `onAdd`/`onUpdate`/`onDelete` 콜백으로 주입한다.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { ScenarioPresetPayload } from "@/lib/api";
import {
  CNSU_DEPARTMENTS,
  SCENARIO_PRESET_CATEGORIES,
  type ScenarioPreset,
  type ScenarioPresetCategory,
  type VideoDurationSec,
} from "@/types/domain";

// ============================================================================
// 1. 카테고리 라벨 매핑 & 신규 프리셋 기본 폼 상태
// ============================================================================

/** 프리셋 분류 코드별 카드 배지 표시용 한글 라벨 */
const CATEGORY_LABEL: Record<ScenarioPresetCategory, string> = {
  STORY: "스토리·대화형",
  ADMISSION: "입시·장학 안내",
  DEPT: "학과 홍보",
  CUSTOM: "사용자 지정",
};

/** '프리셋 추가' 모달을 열 때 사용하는 기본 입력값 */
const EMPTY_FORM: ScenarioPresetPayload = {
  label: "",
  category: "STORY",
  dept: CNSU_DEPARTMENTS[0],
  title: "",
  purpose: "",
  durationSec: 30,
  scriptText: "",
  voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
  charPreset: "대학생(여) · 캐주얼 사복/과잠",
  autoOfficialPhotos: false,
  sortOrder: 100,
  active: true,
};

// ============================================================================
// 2. 시나리오 프리셋 관리 패널 메인 컴포넌트
// ============================================================================

/**
 * 스튜디오용 시나리오 프리셋 목록과 CRUD 모달을 제공하는 관리자 패널
 *
 * @param presets 현재 등록된 전체 시나리오 프리셋 목록 (숨김 항목 포함)
 * @param onAdd 신규 프리셋 생성 콜백 (성공 시 `true` 반환)
 * @param onUpdate 기존 프리셋 수정 및 활성 토글 콜백 (성공 시 `true` 반환)
 * @param onDelete 프리셋 영구 삭제 콜백
 */
export function ScenarioPresetsPanel({
  presets,
  onAdd,
  onUpdate,
  onDelete,
}: {
  presets: ScenarioPreset[];
  onAdd: (payload: ScenarioPresetPayload) => Promise<boolean>;
  onUpdate: (id: number, payload: ScenarioPresetPayload) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScenarioPreset | null>(null);
  const [form, setForm] = useState<ScenarioPresetPayload>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ScenarioPreset | null>(null);
  // 모달을 닫을 때 원래 눌렀던 추가/수정 버튼으로 키보드 포커스를 복원하기 위한 CSS 셀렉터
  const [returnFocus, setReturnFocus] = useState<string | undefined>("#add-preset-btn");
  // 빠른 연타 제출로 인한 중복 생성/수정 요청 차단용 동기 가드
  const submittingRef = useRef(false);

  // ============================================================================
  // 3. 모달 열기 · 저장 · 스튜디오 노출 토글 핸들러
  // ============================================================================

  /** 신규 프리셋 생성 모달을 연다. 정렬 순서는 기존 최댓값 + 10으로 자동 제안해 중간 삽입 여지를 남긴다. */
  const openCreate = () => {
    setEditing(null);
    const maxSort = presets.reduce((m, p) => Math.max(m, p.sortOrder), 0);
    setForm({ ...EMPTY_FORM, sortOrder: Math.min(9999, maxSort + 10) });
    setFormError(null);
    setReturnFocus("#add-preset-btn");
    setModalOpen(true);
  };

  /** 기존 프리셋 값을 폼에 채워 수정 모달을 연다. */
  const openEdit = (p: ScenarioPreset, selector?: string) => {
    setEditing(p);
    setForm({
      label: p.label,
      category: p.category,
      dept: p.dept,
      title: p.title,
      purpose: p.purpose,
      durationSec: p.durationSec,
      scriptText: p.scriptText ?? "",
      voicePreset: p.voicePreset ?? "",
      charPreset: p.charPreset ?? "",
      autoOfficialPhotos: p.autoOfficialPhotos,
      sortOrder: p.sortOrder,
      active: p.active,
    });
    setFormError(null);
    setReturnFocus(selector);
    setModalOpen(true);
  };

  /** 입력값 트림·필수 항목 검증 후 프리셋 생성 또는 수정을 요청한다. */
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setFormError(null);

    const payload: ScenarioPresetPayload = {
      ...form,
      label: form.label.trim(),
      dept: form.dept.trim(),
      title: form.title.trim(),
      purpose: form.purpose.trim(),
      scriptText: form.scriptText.trim(),
      voicePreset: form.voicePreset?.trim() || null,
      charPreset: form.charPreset?.trim() || null,
      sortOrder: Math.max(0, Math.min(9999, Math.round(Number(form.sortOrder) || 0))),
    };

    if (!payload.label) {
      setFormError("프리셋 이름을 입력해 주세요.");
      document.getElementById("preset-label")?.focus();
      return;
    }
    if (!payload.title) {
      setFormError("영상 제목 예시를 입력해 주세요.");
      document.getElementById("preset-title")?.focus();
      return;
    }
    if (!payload.purpose) {
      setFormError("기획 의도·시나리오 구성을 입력해 주세요.");
      document.getElementById("preset-purpose")?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const ok = editing ? await onUpdate(editing.id, payload) : await onAdd(payload);
      if (ok) {
        setModalOpen(false);
        setEditing(null);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  /** 프리셋의 스튜디오 노출 여부(`active`)만 반전해 즉시 저장한다. */
  const handleToggleActive = async (p: ScenarioPreset) => {
    if (togglingId !== null) return;
    setTogglingId(p.id);
    try {
      await onUpdate(p.id, {
        label: p.label,
        category: p.category,
        dept: p.dept,
        title: p.title,
        purpose: p.purpose,
        durationSec: p.durationSec,
        scriptText: p.scriptText ?? "",
        voicePreset: p.voicePreset ?? null,
        charPreset: p.charPreset ?? null,
        autoOfficialPhotos: p.autoOfficialPhotos,
        sortOrder: p.sortOrder,
        active: !p.active,
      });
    } finally {
      setTogglingId(null);
    }
  };

  // 스튜디오 표시 순서와 동일하게 sortOrder 오름차순 → id 오름차순으로 정렬
  const sorted = [...presets].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  // ============================================================================
  // 4. 렌더링 (상단 헤더 · 프리셋 카드 그리드 · 추가/수정 모달 · 삭제 확인)
  // ============================================================================

  return (
    <div className="space-y-4">
      {/* 상단 안내 헤더 및 '프리셋 추가' 버튼 */}
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-[#0F172A]">시나리오 프리셋 관리</h2>
          <p className="text-xs text-[#475569]">
            새 영상 만들기 화면에 표시되는 학과·스토리·대화형 시나리오 템플릿을 추가·수정하거나 숨길 수 있습니다.
          </p>
        </div>
        <button
          id="add-preset-btn"
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          프리셋 추가
        </button>
      </div>

      {/* 프리셋 목록 (빈 상태 안내 또는 2열 반응형 카드 그리드) */}
      {sorted.length === 0 ? (
        <div className="surface-panel p-10 text-center text-sm text-[#475569]">
          등록된 시나리오 프리셋이 없습니다. 우측 상단의 &lsquo;프리셋 추가&rsquo; 버튼으로 새 프리셋을 만들어 보세요.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sorted.map((p) => (
            <div
              key={p.id}
              className={`surface-panel flex flex-col justify-between gap-3 p-4 transition ${
                p.active ? "" : "opacity-65"
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#E8EFF8] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
                        {CATEGORY_LABEL[p.category] ?? p.category}
                      </span>
                      <span className="tnum rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#334155]">
                        {`${p.durationSec}초`}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-medium text-[#475569]">
                        {p.dept}
                      </span>
                      {p.autoOfficialPhotos && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#157347]">
                          공식 사진 4장 자동
                        </span>
                      )}
                      {!p.active && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#92400E]">
                          스튜디오 숨김
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#0F172A]">{p.label}</h3>
                  </div>
                  <span className="tnum shrink-0 text-[0.6875rem] text-[#475569]">
                    {`순서 ${p.sortOrder}`}
                  </span>
                </div>

                <div className="text-xs font-semibold text-[#1E293B]">{p.title}</div>
                <p className="line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-[#475569]">
                  {p.purpose}
                </p>
                {(p.voicePreset || p.charPreset) && (
                  <div className="flex flex-wrap gap-1.5 text-[0.6875rem] text-[#475569]">
                    {p.voicePreset && (
                      <span className="rounded bg-[#F8FAFC] px-2 py-0.5 ring-1 ring-slate-200">
                        화자: {p.voicePreset}
                      </span>
                    )}
                    {p.charPreset && (
                      <span className="rounded bg-[#F8FAFC] px-2 py-0.5 ring-1 ring-slate-200">
                        인물: {p.charPreset}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs">
                <button
                  type="button"
                  disabled={togglingId === p.id}
                  aria-pressed={p.active}
                  aria-label={`${p.label} ${p.active ? "스튜디오 숨기기" : "스튜디오에 표시"}`}
                  onClick={() => void handleToggleActive(p)}
                  className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border hairline-strong bg-white px-3 py-1.5 font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 sm:min-h-8"
                >
                  {p.active ? "스튜디오 숨기기" : "스튜디오에 표시"}
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    id={`edit-preset-${p.id}`}
                    type="button"
                    aria-label={`${p.label} 프리셋 수정`}
                    onClick={() => openEdit(p, `#edit-preset-${p.id}`)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-3 py-1.5 font-semibold text-[#0F3D75] hover:bg-[#F8FAFC] sm:min-h-8"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    수정
                  </button>
                  <button
                    type="button"
                    aria-label={`${p.label} 프리셋 삭제`}
                    onClick={() => setPendingDelete(p)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-semibold text-[#B91C1C] hover:bg-red-50 sm:min-h-8"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    삭제
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 시나리오 프리셋 추가 / 수정 모달 */}
      <Modal
        open={modalOpen}
        preventClose={submitting}
        onClose={() => {
          if (!submitting) setModalOpen(false);
        }}
        title={editing ? "시나리오 프리셋 수정" : "새 시나리오 프리셋 추가"}
        description="스튜디오에서 클릭 한 번으로 불러올 제목·기획 의도·대본·화자 설정을 지정합니다."
        returnFocusSelector={returnFocus}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-3 text-sm">
          {formError && (
            <div
              id="preset-form-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-[#991B1B]"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="preset-label" className="mb-1 block text-xs font-semibold text-[#334155]">
                프리셋 버튼 이름 <span className="text-[#C81E1E]">*</span>
              </label>
              <input
                id="preset-label"
                data-autofocus
                type="text"
                maxLength={60}
                required
                aria-required="true"
                aria-invalid={Boolean(formError && !form.label.trim())}
                aria-describedby={formError ? "preset-form-error" : undefined}
                value={form.label}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, label: e.target.value }));
                  if (formError) setFormError(null);
                }}
                placeholder="예: 소방안전관리학과 체험형 (30초)"
                className="h-10 w-full rounded-lg border hairline-strong bg-white px-3 text-sm focus:border-[#0F3D75]"
              />
            </div>

            <div>
              <label htmlFor="preset-category" className="mb-1 block text-xs font-semibold text-[#334155]">
                분류
              </label>
              <Select
                id="preset-category"
                aria-label="분류"
                value={form.category}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, category: e.target.value as ScenarioPresetCategory }))
                }
              >
                {SCENARIO_PRESET_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label htmlFor="preset-dept" className="mb-1 block text-xs font-semibold text-[#334155]">
                담당 학과·부서
              </label>
              <Select
                id="preset-dept"
                aria-label="담당 학과·부서"
                value={form.dept}
                onChange={(e) => setForm((prev) => ({ ...prev, dept: e.target.value }))}
              >
                {form.dept && !(CNSU_DEPARTMENTS as readonly string[]).includes(form.dept) && (
                  <option value={form.dept}>{form.dept}</option>
                )}
                {CNSU_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="preset-duration" className="mb-1 block text-xs font-semibold text-[#334155]">
                  영상 길이
                </label>
                <Select
                  id="preset-duration"
                  aria-label="영상 길이"
                  value={String(form.durationSec)}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      durationSec: Number(e.target.value) as VideoDurationSec,
                    }))
                  }
                >
                  <option value="10">10초 (2장면)</option>
                  <option value="15">15초 (3장면)</option>
                  <option value="20">20초 (4장면)</option>
                  <option value="25">25초 (5장면)</option>
                  <option value="30">30초 (6장면)</option>
                </Select>
              </div>
              <div>
                <label htmlFor="preset-sort" className="mb-1 block text-xs font-semibold text-[#334155]">
                  정렬 순서
                </label>
                <input
                  id="preset-sort"
                  type="number"
                  min={0}
                  max={9999}
                  value={form.sortOrder}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, sortOrder: Number(e.target.value) || 0 }))
                  }
                  className="h-10 w-full rounded-lg border hairline-strong bg-white px-3 text-sm focus:border-[#0F3D75]"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="preset-title" className="mb-1 block text-xs font-semibold text-[#334155]">
              영상 제목 예시 <span className="text-[#C81E1E]">*</span>
            </label>
            <input
              id="preset-title"
              type="text"
              maxLength={120}
              required
              aria-required="true"
              aria-invalid={Boolean(formError && !form.title.trim())}
              aria-describedby={formError ? "preset-form-error" : undefined}
              value={form.title}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, title: e.target.value }));
                if (formError) setFormError(null);
              }}
              placeholder="예: 선배, 여기 진짜 전액장학금이에요? — 30초 캠퍼스 체험"
              className="h-10 w-full rounded-lg border hairline-strong bg-white px-3 text-sm focus:border-[#0F3D75]"
            />
          </div>

          <div>
            <label htmlFor="preset-purpose" className="mb-1 block text-xs font-semibold text-[#334155]">
              기획 의도 · 시나리오 흐름 <span className="text-[#C81E1E]">*</span>
            </label>
            <textarea
              id="preset-purpose"
              rows={3}
              maxLength={2000}
              required
              aria-required="true"
              aria-invalid={Boolean(formError && !form.purpose.trim())}
              aria-describedby={formError ? "preset-form-error" : undefined}
              value={form.purpose}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, purpose: e.target.value }));
                if (formError) setFormError(null);
              }}
              placeholder="1. 도입 → 2. 실습실 체험 → 3. 전액장학금 핵심 → 4. 2027 수시 지원 마무리"
              className="w-full rounded-lg border hairline-strong bg-white p-3 text-sm leading-relaxed focus:border-[#0F3D75]"
            />
          </div>

          <div>
            <label htmlFor="preset-script" className="mb-1 block text-xs font-semibold text-[#334155]">
              추천 대본 (직접 작성 모드 선택 시 자동 채움)
            </label>
            <textarea
              id="preset-script"
              rows={2}
              maxLength={2000}
              value={form.scriptText}
              onChange={(e) => setForm((prev) => ({ ...prev, scriptText: e.target.value }))}
              placeholder="선택 입력: 직접 대본 모드로 전환했을 때 미리 채워 넣을 예시 대본"
              className="w-full rounded-lg border hairline-strong bg-white p-3 text-sm leading-relaxed focus:border-[#0F3D75]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="preset-voice" className="mb-1 block text-xs font-semibold text-[#334155]">
                말투 · 화자 방식 (AI 코치 자동 반영)
              </label>
              <input
                id="preset-voice"
                type="text"
                maxLength={160}
                value={form.voicePreset ?? ""}
                onChange={(e) => setForm((prev) => ({ ...prev, voicePreset: e.target.value }))}
                placeholder="예: 2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤"
                className="h-10 w-full rounded-lg border hairline-strong bg-white px-3 text-sm focus:border-[#0F3D75]"
              />
            </div>
            <div>
              <label htmlFor="preset-char" className="mb-1 block text-xs font-semibold text-[#334155]">
                등장인물 · 복장 안내 (AI 코치 자동 반영)
              </label>
              <input
                id="preset-char"
                type="text"
                maxLength={160}
                value={form.charPreset ?? ""}
                onChange={(e) => setForm((prev) => ({ ...prev, charPreset: e.target.value }))}
                placeholder="예: 수험생+선배 2인 대화 · 캐주얼 사복/과잠"
                className="h-10 w-full rounded-lg border hairline-strong bg-white px-3 text-sm focus:border-[#0F3D75]"
              />
            </div>
          </div>

          <div className="mb-1 flex flex-wrap items-center gap-5 rounded-xl border hairline bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium text-[#1E293B] sm:min-h-0">
              <input
                type="checkbox"
                checked={form.autoOfficialPhotos}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, autoOfficialPhotos: e.target.checked }))
                }
                className="h-4 w-4 accent-[#0F3D75]"
              />
              <span>충남도립대 공식 캠퍼스·실습실 사진 4장 자동 첨부</span>
            </label>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium text-[#1E293B] sm:min-h-0">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm((prev) => ({ ...prev, active: e.target.checked }))}
                className="h-4 w-4 accent-[#0F3D75]"
              />
              <span>스튜디오에 표시 (활성)</span>
            </label>
          </div>

          <div className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-2 flex justify-end gap-2 border-t hairline bg-white/95 px-6 py-3 backdrop-blur-xs [@media(orientation:landscape)_and_(max-height:500px)]:-mx-4 [@media(orientation:landscape)_and_(max-height:500px)]:-mb-4 [@media(orientation:landscape)_and_(max-height:500px)]:px-4">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50 sm:h-10 sm:min-h-0"
            >
              {submitting ? "저장 중…" : editing ? "변경사항 저장" : "프리셋 등록"}
            </button>
          </div>
        </form>
      </Modal>

      {/* 시나리오 프리셋 영구 삭제 확인 다이얼로그 */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        returnFocusSelector="#add-preset-btn"
        title="시나리오 프리셋을 삭제할까요?"
        message={`‘${pendingDelete?.label ?? ""}’ 프리셋을 영구 삭제합니다. 이미 작성된 영상 요청에는 영향을 주지 않습니다.`}
        confirmLabel="프리셋 삭제"
        danger
        onConfirm={async () => {
          if (pendingDelete) await onDelete(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
