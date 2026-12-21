"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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

export type ToastTone = "default" | "success" | "error" | "warning";

export interface ShowToastOptions {
  type?: ToastTone;
  label?: string;
  onUndo?: () => void;
}

const STORAGE_STATE_KEY = "cnsu_portal_state_v5";
const STORAGE_AUTH_LOCAL = "cnsu_auth_user_local_v5";
const STORAGE_AUTH_SESSION = "cnsu_auth_user_session_v5";

const THUMB_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#1F4252"];
const CAMPUS_IMAGES = CAMPUS_PHOTO_LIBRARY.map((p) => p.imageUrl);

const STEP_KO_NAME: Record<PipelineStep, string> = {
  SCRIPT: "장면별 대본 나누기",
  TTS: "AI 한국어 음성 설정",
  CLIPS: "AI 장면 영상 만들기",
  SUBTITLE: "한글 자막 시간 맞추기",
  COMPOSE: "배경음악·자막 하나로 합치기",
};

let monotonicIdCounter = 0;
function nextUniqueId(existingIds: readonly number[] = []): number {
  const maxExisting = existingIds.length > 0 ? Math.max(...existingIds) : 0;
  monotonicIdCounter = Math.max(Date.now(), monotonicIdCounter + 1, maxExisting + 1);
  return monotonicIdCounter;
}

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

function formatCutRange(idx: number): string {
  const start = String(idx * VIDEO_CUT_SEC).padStart(2, "0");
  const end = String((idx + 1) * VIDEO_CUT_SEC).padStart(2, "0");
  return `00:${start}~00:${end}`;
}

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

export function buildDefaultProposals(
  title: string,
  purpose: string,
  durationSec: VideoDurationSec = 20,
): ProposalVariant[] {
  return buildSmartProposals({ title, purpose, durationSec });
}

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

const INITIAL_PASSWORD_HASHES: Record<string, string> = {
  "admin@cnsu.ac.kr": hashLocalCredential("admin@cnsu.ac.kr", "cnsu2027!"),
  "requester@cnsu.ac.kr": hashLocalCredential("requester@cnsu.ac.kr", "cnsu2027!"),
  "reviewer@cnsu.ac.kr": hashLocalCredential("reviewer@cnsu.ac.kr", "cnsu2027!"),
  "daeun@cnsu.ac.kr": hashLocalCredential("daeun@cnsu.ac.kr", "cnsu2027!"),
};

const INITIAL_SCHEDULES: AdmissionSchedule[] = [
  { id: 1, name: "2027 수시 1차 원서접수", baseDate: "2026-12-10" },
  { id: 2, name: "찾아가는 입시설명회", baseDate: "2026-12-27" },
  { id: 3, name: "2027 수시 2차 모집", baseDate: "2027-01-15" },
  { id: 4, name: "2027 정시 원서접수", baseDate: "2027-02-05" },
];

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

const INITIAL_POLICY: SystemPolicy = {
  costLimitUsd: 10,
  monthlyBudgetUsd: 150,
  aiWatermarkEnabled: true,
  enforceAiWatermark: true,
  aiWatermarkText: "본 영상은 AI 기술을 활용하여 제작되었습니다",
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
};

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

/** 역할·정책·상태별 열람 가능 여부 (ADMIN 또는 검수 권한이 활성화된 REVIEWER는 전체, 그 외는 본인 요청만 열람) */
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

/** 역할·정책·상태별 삭제 가능 여부 */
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

/** 역할·정책·상태별 편집 가능 여부 */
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

export interface RequestUpsertInput {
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
  status: RequestStatus;
}

interface AppStoreValue {
  hydrated: boolean;
  isMockMode: boolean;
  currentUser: UserSummary | null;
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
  dashboardSummary: DashboardSummaryResponse | null;
  domainHydrating: boolean;
  domainSyncError: boolean;
  dismissToast: () => void;
  showToast: (
    message: string,
    opts?: ShowToastOptions | { label: string; onUndo: () => void },
  ) => void;

  // Auth & Account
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

  // Requests & 3-Step Smart Studio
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

  // Triggers
  toggleTrigger: (id: number) => Promise<void>;
  addTrigger: (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => Promise<boolean>;
  updateTrigger: (id: number, patch: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => Promise<boolean>;
  deleteTrigger: (id: number) => Promise<void>;

  // Publications
  publishRequest: (
    requestId: number,
    mode: "IMMEDIATE" | "SCHEDULED",
    scheduledAt: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  cancelPublication: (pubId: number) => Promise<void>;
  unpublishPublication: (pubId: number) => Promise<void>;

  // Notifications
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  // Admin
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

const AppStoreContext = createContext<AppStoreValue | null>(null);

const INITIAL_REQUESTS_SEED = createInitialRequests();
const INITIAL_PUBLICATIONS_SEED = createInitialPublications(INITIAL_REQUESTS_SEED);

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
  const requestsRef = useRef<ContentRequestItem[]>(requests);
  const currentUserRef = useRef<UserSummary | null>(currentUser);
  const lastHydratedRef = useRef<{ userId: number; role: UserRole; at: number } | null>(null);
  const hydrationGenRef = useRef(0);
  const sessionGenRef = useRef(0);
  const hydratingPromiseRef = useRef<{
    userId: number;
    role: UserRole;
    mustChangePassword: boolean;
    promise: Promise<boolean>;
  } | null>(null);
  const notifMutationGenRef = useRef(0);
  const notifInFlightRef = useRef(0);
  const quotaWarnedRef = useRef(false);

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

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

  const clearDomainState = useCallback(() => {
    setDashboardSummary(null);
    setDomainSyncError(false);
    setRequests([]);
    setUsers([]);
    setSchedules([]);
    setScenarioPresets(DEFAULT_SCENARIO_PRESETS);
    setTriggers([]);
    setPublications([]);
    setNotifications([]);
    setAudits([]);
  }, []);

  /** 실백엔드 연동 시 로그인 직후/새로고침 시 필요한 도메인 데이터를 병렬 조회 (교차 사용자 상태 잔류 및 로그아웃 부활·중복 요청 원천 차단 — v2.24) */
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
        if (
          notifRes.status === "fulfilled" &&
          notifInFlightRef.current === 0 &&
          notifMutationGenRef.current === notifGenAtStart
        ) {
          setNotifications(notifRes.value);
        }
        if (schedRes.status === "fulfilled") setSchedules(schedRes.value);
        if (policyRes.status === "fulfilled") setPolicy(policyRes.value);
        if (dashRes.status === "fulfilled") setDashboardSummary(dashRes.value);
        if (presetsRes.status === "fulfilled") setScenarioPresets(presetsRes.value);
        setDomainHydrating(false);
        setDomainSyncError(reqRes.status === "rejected" && dashRes.status === "rejected");

        // 핵심 목록·대시보드 조회가 모두 성공했을 때만 신선도 스탬프를 기록해 일시 장애 시 재시도가 막히지 않도록 보장
        if (reqRes.status === "fulfilled" && dashRes.status === "fulfilled") {
          lastHydratedRef.current = { userId: user.id, role: user.role, at: Date.now() };
        }

        const resolvedPolicy = policyRes.status === "fulfilled" ? policyRes.value : INITIAL_POLICY;
        const canReadPublications =
          user.role === "ADMIN" ||
          (user.role === "REVIEWER" && hasRolePermission("REVIEWER", "reviewVideo", resolvedPolicy));

        if (user.role === "ADMIN") {
          const [trigRes, pubRes, usersRes, auditRes] = await Promise.allSettled([
            listTriggersApi(),
            listPublicationsApi(),
            listUsersApi(),
            listAuditLogsApi(),
          ]);
          if (gen !== hydrationGenRef.current || sessionGen !== sessionGenRef.current) return false;
          if (trigRes.status === "fulfilled") setTriggers(trigRes.value);
          if (pubRes.status === "fulfilled") setPublications(pubRes.value);
          if (usersRes.status === "fulfilled") setUsers(usersRes.value);
          if (auditRes.status === "fulfilled") setAudits(auditRes.value);
        } else if (canReadPublications) {
          setTriggers([]);
          setUsers([]);
          setAudits([]);
          const pubRes = await Promise.allSettled([listPublicationsApi()]);
          if (gen !== hydrationGenRef.current || sessionGen !== sessionGenRef.current) return false;
          if (pubRes[0].status === "fulfilled") setPublications(pubRes[0].value);
          else setPublications([]);
        } else {
          setTriggers([]);
          setPublications([]);
          setUsers([]);
          setAudits([]);
        }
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

  const invalidateServerFreshness = useCallback(() => {
    lastHydratedRef.current = null;
  }, []);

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

  // 클라이언트 마운트 시 세션 및 데이터 복원 (모드 자동 분기)
  useEffect(() => {
    if (!USE_MOCK_API) {
      const pathname = typeof window !== "undefined" ? window.location.pathname : "";
      const isPublicOrLoginPath =
        pathname === "/login" || pathname === "/shorts" || pathname.startsWith("/shorts/");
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

  // API 401 세션 만료 커스텀 이벤트 수신
  useEffect(() => {
    const onExpired = () => setSessionExpired(true);
    window.addEventListener("cnsu:session-expired", onExpired);
    return () => window.removeEventListener("cnsu:session-expired", onExpired);
  }, []);

  // 멀티탭 스토리지 동기화 (타 탭 로그아웃/토큰 변경 및 Mock 상태 변경 반영)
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

  const dismissToast = useCallback(() => {
    sonnerToast.dismiss();
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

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

  const upsertRequestInState = useCallback((item: ContentRequestItem) => {
    setRequests((prev) => {
      const exists = prev.some((r) => r.id === item.id);
      return exists ? prev.map((r) => (r.id === item.id ? item : r)) : [item, ...prev];
    });
  }, []);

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
      await logoutApi().catch(() => {});
      // logoutApi 대기 중 실행된 백그라운드 hydration이 clearDomainState 이후 상태를 복원하지 못하도록 세대 재증가 (v2.24)
      sessionGenRef.current += 1;
      hydrationGenRef.current += 1;
      hydratingPromiseRef.current = null;
      lastHydratedRef.current = null;
      setCurrentUser(null);
      setSessionExpired(false);
      clearDomainState();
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
          : "수정된 자막만 다시 입혔습니다. (추가 비용 0원)",
        { type: "success" },
      );
      return true;
    },
    [currentUser, policy, requests, appendAudit, showToast, upsertRequestInState],
  );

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

  const toggleUserActive = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 계정 상태를 변경할 수 있습니다.", { type: "warning" });
        return;
      }
      const target = users.find((u) => u.id === id);
      const nextStatus = target?.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
      if (target && nextStatus === "INACTIVE") {
        if (currentUser.id === id) {
          showToast("본인 계정은 비활성화할 수 없습니다.", { type: "warning" });
          return;
        }
        const activeAdmins = users.filter((u) => u.role === "ADMIN" && u.status === "ACTIVE");
        if (target.role === "ADMIN" && activeAdmins.length <= 1) {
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

  // 역할·소유권 기반 알림 필터링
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

  const value = useMemo<AppStoreValue>(
    () => ({
      hydrated,
      isMockMode: USE_MOCK_API,
      currentUser,
      sessionExpired,
      clearSessionExpired,
      users,
      requests,
      schedules,
      scenarioPresets,
      triggers,
      publications,
      notifications: scopedNotifications,
      policy,
      audits,
      dashboardSummary,
      domainHydrating,
      domainSyncError,
      dismissToast,
      showToast,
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
    }),
    [
      hydrated,
      currentUser,
      sessionExpired,
      clearSessionExpired,
      users,
      requests,
      schedules,
      scenarioPresets,
      triggers,
      publications,
      scopedNotifications,
      policy,
      audits,
      dashboardSummary,
      domainHydrating,
      domainSyncError,
      dismissToast,
      showToast,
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
    ],
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error("useAppStore must be used inside AppStoreProvider");
  return ctx;
}
