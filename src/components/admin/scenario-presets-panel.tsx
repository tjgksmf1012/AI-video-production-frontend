"use client";

/**
 * [화면 S08 하위 컴포넌트] 시나리오 프리셋 관리 패널 (`ScenarioPresetsPanel`)
 *
 * - 관리자 설정(`/admin/settings`)의 '시나리오 프리셋' 탭에서 렌더링된다.
 * - '새 영상 만들기' 스튜디오 상단에 노출되는 학과·스토리·대화형 추천 템플릿을
 *   관리자가 추가·수정·정렬 순서 조정·스튜디오 표시/숨김 토글·영구 삭제할 수 있다.
 * - V11: 프리셋마다 개별 맞춤 사진(공식 캠퍼스 사진 선택 + 내 PC 직접 업로드, 최대 6장)을
 *   장면 역할·설명·순서와 함께 지정할 수 있다.
 */

import {
  ArrowDown,
  ArrowUp,
  Check,
  ImagePlus,
  Images,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { ScenarioPresetPayload } from "@/lib/api";
import { resolveMediaUrl } from "@/lib/config";
import {
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  PHOTO_SCENE_TAGS,
  SCENARIO_PRESET_CATEGORIES,
  type AspectRatioCode,
  type BgmPresetCode,
  type CinemaColorLookCode,
  type PhotoSceneTag,
  type ScenarioPreset,
  type ScenarioPresetCategory,
  type ScenarioPresetPhoto,
  type SubtitleStyleCode,
  type TvcfTemplateCode,
  type VideoDurationSec,
} from "@/types/domain";

// ============================================================================
// 1. 카테고리 라벨 매핑 & 신규 프리셋 기본 폼 상태
// ============================================================================

const CATEGORY_LABEL: Record<ScenarioPresetCategory, string> = {
  STORY: "스토리·대화형",
  ADMISSION: "입시·장학 안내",
  DEPT: "학과 홍보",
  CUSTOM: "사용자 지정",
};

const MAX_PRESET_PHOTOS = 6;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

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
  photos: [],
  sortOrder: 100,
  active: true,
  tvcfTemplate: null,
  subtitleStyle: null,
  aspectRatio: null,
  bgmPreset: null,
  colorLook: null,
};

// ============================================================================
// 2. 시나리오 프리셋 관리 패널 메인 컴포넌트
// ============================================================================

export function ScenarioPresetsPanel({
  presets,
  onAdd,
  onUpdate,
  onDelete,
  onUploadPhoto,
}: {
  presets: ScenarioPreset[];
  onAdd: (payload: ScenarioPresetPayload) => Promise<boolean>;
  onUpdate: (id: number, payload: ScenarioPresetPayload) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
  onUploadPhoto?: (
    file: File,
    portraitConsentConfirmed?: boolean,
  ) => Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }>;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScenarioPreset | null>(null);
  const [form, setForm] = useState<ScenarioPresetPayload>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ScenarioPreset | null>(null);
  const [returnFocus, setReturnFocus] = useState<string | undefined>("#add-preset-btn");
  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const formPhotos: ScenarioPresetPhoto[] = form.photos ?? [];

  // ============================================================================
  // 3. 모달 열기 · 사진 추가/업로드/순서 변경 · 저장 · 활성 토글 핸들러
  // ============================================================================

  const openCreate = () => {
    setEditing(null);
    const maxSort = presets.reduce((m, p) => Math.max(m, p.sortOrder), 0);
    setForm({ ...EMPTY_FORM, photos: [], sortOrder: Math.min(9999, maxSort + 10) });
    setFormError(null);
    setPhotoError(null);
    setLibraryOpen(false);
    setReturnFocus("#add-preset-btn");
    setModalOpen(true);
  };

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
      autoOfficialPhotos: Boolean(p.autoOfficialPhotos),
      photos: (p.photos ?? []).map((ph) => ({ ...ph })),
      sortOrder: p.sortOrder,
      active: p.active,
      tvcfTemplate: p.tvcfTemplate ?? null,
      subtitleStyle: p.subtitleStyle ?? null,
      aspectRatio: p.aspectRatio ?? null,
      bgmPreset: String(p.bgmPreset ?? "") === "warm_piano" ? "acoustic_calm" : (p.bgmPreset ?? null),
      colorLook: p.colorLook ?? null,
    });
    setFormError(null);
    setPhotoError(null);
    setLibraryOpen(false);
    setReturnFocus(selector);
    setModalOpen(true);
  };

  /** 공식 캠퍼스 사진함 항목 토글 (선택 시 추가, 재클릭 시 제거) */
  const toggleLibraryPhoto = (item: (typeof CAMPUS_PHOTO_LIBRARY)[number]) => {
    setPhotoError(null);
    setForm((prev) => {
      const current = prev.photos ?? [];
      const exists = current.some((ph) => ph.imageUrl === item.imageUrl);
      if (exists) {
        return { ...prev, photos: current.filter((ph) => ph.imageUrl !== item.imageUrl) };
      }
      if (current.length >= MAX_PRESET_PHOTOS) {
        setPhotoError(`프리셋 사진은 최대 ${MAX_PRESET_PHOTOS}장까지 등록할 수 있습니다.`);
        return prev;
      }
      return {
        ...prev,
        photos: [
          ...current,
          {
            name: item.name,
            imageUrl: item.imageUrl,
            sceneTag: item.sceneTag,
            description: item.description,
            color: item.color,
          },
        ],
      };
    });
  };

  /** 관리자 PC에서 학과·현장 사진을 직접 업로드해 이 프리셋에 첨부 */
  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0 || !onUploadPhoto) return;
    setPhotoError(null);

    const remaining = MAX_PRESET_PHOTOS - formPhotos.length;
    if (remaining <= 0) {
      setPhotoError(`프리셋 사진은 최대 ${MAX_PRESET_PHOTOS}장까지 등록할 수 있습니다.`);
      return;
    }

    const targets = files.slice(0, remaining);
    if (files.length > remaining) {
      setPhotoError(`최대 ${MAX_PRESET_PHOTOS}장 한도로 앞의 ${remaining}장만 업로드합니다.`);
    }

    setUploadingPhoto(true);
    try {
      const uploaded: ScenarioPresetPhoto[] = [];
      for (const file of targets) {
        const extAllowed = /\.(jpe?g|png|webp)$/i.test(file.name);
        if (!ALLOWED_IMAGE_MIME.has(file.type) && !(file.type === "" && extAllowed)) {
          setPhotoError(`‘${file.name}’은(는) JPG·PNG·WebP 이미지만 업로드할 수 있습니다.`);
          continue;
        }
        if (file.size <= 0) {
          setPhotoError(`‘${file.name}’ 파일이 비어 있습니다(0바이트).`);
          continue;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          setPhotoError(`‘${file.name}’은(는) 10MB 이하 파일만 업로드할 수 있습니다.`);
          continue;
        }
        const res = await onUploadPhoto(file, true);
        if (!res.ok) {
          setPhotoError(res.error || `‘${file.name}’ 업로드에 실패했습니다.`);
          continue;
        }
        const safeName = file.name.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]+/g, "_").trim().slice(0, 120) || "campus-photo.jpg";
        uploaded.push({
          name: safeName,
          imageUrl: res.publicUrl,
          sceneTag: "CLASSROOM_LAB",
          description: "",
          color: "#1B365D",
        });
      }
      if (uploaded.length > 0) {
        setForm((prev) => ({
          ...prev,
          photos: [...(prev.photos ?? []), ...uploaded].slice(0, MAX_PRESET_PHOTOS),
        }));
      }
    } finally {
      setUploadingPhoto(false);
    }
  };

  const updatePhotoAt = (idx: number, patch: Partial<ScenarioPresetPhoto>) => {
    setForm((prev) => ({
      ...prev,
      photos: (prev.photos ?? []).map((ph, i) => (i === idx ? { ...ph, ...patch } : ph)),
    }));
  };

  const movePhoto = (idx: number, delta: -1 | 1) => {
    setForm((prev) => {
      const list = [...(prev.photos ?? [])];
      const target = idx + delta;
      if (target < 0 || target >= list.length) return prev;
      [list[idx], list[target]] = [list[target], list[idx]];
      return { ...prev, photos: list };
    });
  };

  const removePhotoAt = (idx: number) => {
    setPhotoError(null);
    setForm((prev) => ({
      ...prev,
      photos: (prev.photos ?? []).filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || uploadingPhoto) return;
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
      autoOfficialPhotos: Boolean(form.autoOfficialPhotos),
      tvcfTemplate: form.tvcfTemplate || null,
      subtitleStyle: form.subtitleStyle || null,
      aspectRatio: form.aspectRatio || null,
      bgmPreset: form.bgmPreset || null,
      colorLook: form.colorLook || null,
      photos: (form.photos ?? []).map((ph) => ({
        name: ph.name.trim().slice(0, 120) || "campus-photo.jpg",
        imageUrl: ph.imageUrl.trim(),
        sceneTag: ph.sceneTag,
        description: (ph.description ?? "").trim().slice(0, 240),
        color: ph.color || "#1B365D",
      })),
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
        tvcfTemplate: p.tvcfTemplate ?? null,
        subtitleStyle: p.subtitleStyle ?? null,
        aspectRatio: p.aspectRatio ?? null,
        bgmPreset: String(p.bgmPreset ?? "") === "warm_piano" ? "acoustic_calm" : (p.bgmPreset ?? null),
        colorLook: p.colorLook ?? null,
        photos: p.photos ?? [],
        sortOrder: p.sortOrder,
        active: !p.active,
      });
    } finally {
      setTogglingId(null);
    }
  };

  const sorted = [...presets].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  // ============================================================================
  // 4. 렌더링 (상단 헤더 · 프리셋 카드 그리드 · 추가/수정 모달 · 삭제 확인)
  // ============================================================================

  return (
    <div className="space-y-4">
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-[#0F172A]">시나리오 프리셋 관리</h2>
          <p className="text-xs text-[#475569]">
            새 영상 만들기 화면에 표시되는 학과·스토리 템플릿과 프리셋별 맞춤 사진을 추가·수정할 수 있습니다.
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

      {sorted.length === 0 ? (
        <div className="surface-panel p-10 text-center text-sm text-[#475569]">
          등록된 시나리오 프리셋이 없습니다. 우측 상단의 &lsquo;프리셋 추가&rsquo; 버튼으로 새 프리셋을 만들어 보세요.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sorted.map((p) => {
            const presetPhotos = p.photos ?? [];
            return (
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
                        {presetPhotos.length > 0 ? (
                          <span className="tnum rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#157347]">
                            {`맞춤 사진 ${presetPhotos.length}장`}
                          </span>
                        ) : p.autoOfficialPhotos ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#157347]">
                            공식 사진 자동
                          </span>
                        ) : null}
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

                  {/* 프리셋에 연결된 맞춤 사진 미리보기 스트립 */}
                  {presetPhotos.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {presetPhotos.slice(0, 4).map((ph, idx) => {
                        const src = resolveMediaUrl(ph.imageUrl);
                        return (
                          <div
                            key={`${ph.imageUrl}-${idx}`}
                            title={`${ph.name}${ph.description ? ` — ${ph.description}` : ""}`}
                            className="h-9 w-14 overflow-hidden rounded-md border hairline bg-[#0B0F17]"
                          >
                            {src && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={src}
                                alt={ph.name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                        );
                      })}
                      {presetPhotos.length > 4 && (
                        <span className="tnum rounded-md bg-[#F1F5F9] px-2 py-1 text-[0.6875rem] font-semibold text-[#475569]">
                          +{presetPhotos.length - 4}
                        </span>
                      )}
                    </div>
                  )}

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
            );
          })}
        </div>
      )}

      {/* 시나리오 프리셋 추가 / 수정 모달 */}
      <Modal
        open={modalOpen}
        preventClose={submitting || uploadingPhoto}
        onClose={() => {
          if (!submitting && !uploadingPhoto) setModalOpen(false);
        }}
        title={editing ? "시나리오 프리셋 수정" : "새 시나리오 프리셋 추가"}
        description="스튜디오에서 클릭 한 번으로 불러올 제목·시나리오·대본·화자 및 프리셋별 맞춤 사진을 지정합니다."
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

          {/* V11: 프리셋별 맞춤 참조 사진 (공식 사진 선택 + 내 PC 직접 업로드, 최대 6장) */}
          <div className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#0F172A]">
                  프리셋 맞춤 사진 <span className="tnum font-semibold text-[#0F3D75]">({formPhotos.length} / {MAX_PRESET_PHOTOS}장)</span>
                </div>
                <p className="text-[0.6875rem] text-[#475569]">
                  이 프리셋에 어울리는 학과·캠퍼스 사진만 골라 넣을 수 있습니다. 비워두면 글·시나리오만 채워집니다.
                  현수막·표지판 글자가 없는 깔끔한 사진을 쓰면 AI 영상 깨짐을 방지할 수 있습니다.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {onUploadPhoto && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto || formPhotos.length >= MAX_PRESET_PHOTOS}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:min-h-0"
                    >
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{uploadingPhoto ? "업로드 중…" : "내 PC 사진 업로드"}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-expanded={libraryOpen}
                  onClick={() => setLibraryOpen((v) => !v)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] sm:h-8 sm:min-h-0"
                >
                  <Images className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
                  <span>{libraryOpen ? "공식 사진함 닫기" : "공식 사진 고르기"}</span>
                </button>
              </div>
            </div>

            {photoError && (
              <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-[#92400E]">
                {photoError}
              </div>
            )}

            {/* 공식 캠퍼스 사진함 빠른 선택 그리드 */}
            {libraryOpen && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border hairline bg-white p-2.5 sm:grid-cols-3">
                {CAMPUS_PHOTO_LIBRARY.map((item) => {
                  const selected = formPhotos.some((ph) => ph.imageUrl === item.imageUrl);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleLibraryPhoto(item)}
                      className={`group relative cursor-pointer overflow-hidden rounded-lg border text-left transition ${
                        selected
                          ? "border-[#0F3D75] ring-2 ring-[#0F3D75]/25"
                          : "hairline hover:border-[#0F3D75]/60"
                      }`}
                    >
                      <div className="relative h-20 w-full bg-[#0B0F17]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                        {selected && (
                          <span className="absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0F3D75] text-white shadow-xs">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <div className="p-1.5">
                        <div className="line-clamp-1 text-[0.6875rem] font-semibold text-[#0F172A]">
                          {item.name.replace(/\.(jpg|jpeg|png|webp)$/i, "")}
                        </div>
                        <div className="text-[0.625rem] text-[#64748B]">{item.category}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 첨부된 프리셋 사진 목록 (장면 역할 · 설명 · 순서 · 삭제) */}
            {formPhotos.length > 0 && (
              <div className="space-y-2">
                {formPhotos.map((ph, idx) => {
                  const previewSrc = resolveMediaUrl(ph.imageUrl);
                  return (
                    <div
                      key={`${ph.imageUrl}-${idx}`}
                      className="flex flex-col gap-2 rounded-lg border hairline bg-white p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-12 w-16 shrink-0 overflow-hidden rounded-md border hairline bg-[#0B0F17]">
                          {previewSrc && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={previewSrc}
                              alt={ph.name}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 sm:hidden">
                          <div className="truncate text-xs font-semibold text-[#0F172A]">{ph.name}</div>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="hidden truncate text-xs font-semibold text-[#0F172A] sm:block">
                          {ph.name}
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                          <Select
                            aria-label={`${ph.name} 장면 역할`}
                            compact
                            wrapperClassName="sm:col-span-5"
                            value={ph.sceneTag}
                            onChange={(e) =>
                              updatePhotoAt(idx, { sceneTag: e.target.value as PhotoSceneTag })
                            }
                          >
                            {PHOTO_SCENE_TAGS.map((t) => (
                              <option key={t.code} value={t.code}>
                                {t.label}
                              </option>
                            ))}
                          </Select>
                          <input
                            type="text"
                            maxLength={240}
                            aria-label={`${ph.name} 설명`}
                            value={ph.description ?? ""}
                            onChange={(e) => updatePhotoAt(idx, { description: e.target.value })}
                            placeholder="AI에게 알려줄 사진 한 줄 설명 (선택)"
                            className="h-11 rounded-lg border hairline-strong bg-white px-2.5 text-xs focus:border-[#0F3D75] sm:col-span-7 sm:h-9"
                          />
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label={`${ph.name} 위로 이동`}
                          onClick={() => movePhoto(idx, -1)}
                          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border hairline text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-35 sm:h-9 sm:w-9"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === formPhotos.length - 1}
                          aria-label={`${ph.name} 아래로 이동`}
                          onClick={() => movePhoto(idx, 1)}
                          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border hairline text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-35 sm:h-9 sm:w-9"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${ph.name} 삭제`}
                          onClick={() => removePhotoAt(idx)}
                          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-red-200 text-[#B91C1C] hover:bg-red-50 sm:h-9 sm:w-9"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* v6.2: V16 스튜디오 풀번들 기본값(템플릿·자막·비율·BGM·색보정) 관리 */}
          <div className="space-y-3 rounded-xl border hairline bg-[#F8FAFC] p-3.5">
            <div className="text-xs font-semibold text-[#111827]">
              스튜디오 기본 연출 번들 (선택 · 비우면 사용자 설정 유지)
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="preset-tvcf-tpl" className="mb-1 block text-[0.6875rem] font-semibold text-[#475569]">
                  TVCF 모션 템플릿
                </label>
                <Select
                  id="preset-tvcf-tpl"
                  compact
                  value={form.tvcfTemplate ?? ""}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      tvcfTemplate: (e.target.value || null) as TvcfTemplateCode | null,
                    }))
                  }
                >
                  <option value="">사용자 기본값 유지</option>
                  <option value="studio_frame">스튜디오 프레임 (공모전 추천)</option>
                  <option value="neon_pop">네온 팝 (역동적 숏폼)</option>
                  <option value="cinema_trailer">시네마 트레일러</option>
                  <option value="relay_game">릴레이 챌린지</option>
                  <option value="none">모션 없음</option>
                </Select>
              </div>
              <div>
                <label htmlFor="preset-aspect" className="mb-1 block text-[0.6875rem] font-semibold text-[#475569]">
                  화면 비율
                </label>
                <Select
                  id="preset-aspect"
                  compact
                  value={form.aspectRatio ?? ""}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      aspectRatio: (e.target.value || null) as AspectRatioCode | null,
                    }))
                  }
                >
                  <option value="">사용자 기본값 유지</option>
                  <option value="16:9">가로 16:9 (유튜브·홈페이지)</option>
                  <option value="9:16">세로 9:16 (쇼츠·릴스)</option>
                </Select>
              </div>
              <div>
                <label htmlFor="preset-bgm" className="mb-1 block text-[0.6875rem] font-semibold text-[#475569]">
                  배경음악 (BGM)
                </label>
                <Select
                  id="preset-bgm"
                  compact
                  value={form.bgmPreset ?? ""}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      bgmPreset: (e.target.value || null) as BgmPresetCode | null,
                    }))
                  }
                >
                  <option value="">사용자 기본값 유지</option>
                  <option value="none">배경음악 없음 (Kling 원음)</option>
                  <option value="campus_bright">밝은 캠퍼스</option>
                  <option value="acoustic_calm">따뜻한 어쿠스틱·피아노</option>
                  <option value="trendy_beat">경쾌한 트렌디 비트</option>
                </Select>
              </div>
              <div>
                <label htmlFor="preset-subtitle" className="mb-1 block text-[0.6875rem] font-semibold text-[#475569]">
                  자막 스타일
                </label>
                <Select
                  id="preset-subtitle"
                  compact
                  value={form.subtitleStyle ?? ""}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      subtitleStyle: (e.target.value || null) as SubtitleStyleCode | null,
                    }))
                  }
                >
                  <option value="">사용자 기본값 유지</option>
                  <option value="cinema_white">시네마 화이트</option>
                  <option value="cinema_gradient">시네마 그라데이션</option>
                  <option value="cinema_serif">시네마 세리프</option>
                  <option value="glass_pill">글래스 필</option>
                  <option value="cnsu_badge">충남도립대 블루</option>
                  <option value="shorts_pop">쇼츠 팝</option>
                </Select>
              </div>
              <div>
                <label htmlFor="preset-color-look" className="mb-1 block text-[0.6875rem] font-semibold text-[#475569]">
                  시네마 색보정 룩
                </label>
                <Select
                  id="preset-color-look"
                  compact
                  value={form.colorLook ?? ""}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      colorLook: (e.target.value || null) as CinemaColorLookCode | null,
                    }))
                  }
                >
                  <option value="">사용자 기본값 유지</option>
                  <option value="auto">자동 추천</option>
                  <option value="clean_campus">클린 캠퍼스</option>
                  <option value="warm_golden">웜 골든아워</option>
                  <option value="cinema_2383">시네마 2383 필름</option>
                  <option value="vibrant_pop">바이브런트 팝</option>
                  <option value="none">원본 색감</option>
                </Select>
              </div>
            </div>
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-5 rounded-xl border hairline bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium text-[#1E293B] sm:min-h-0">
              <input
                type="checkbox"
                checked={Boolean(form.autoOfficialPhotos)}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, autoOfficialPhotos: e.target.checked }))
                }
                className="h-4 w-4 accent-[#0F3D75]"
              />
              <span>학과 공식 DSLR 화보 자동 매칭</span>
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
              disabled={submitting || uploadingPhoto}
              onClick={() => setModalOpen(false)}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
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
