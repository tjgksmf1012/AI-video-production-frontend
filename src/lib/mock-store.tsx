"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast as sonnerToast } from "sonner";

import {
  ApiError,
  cancelPublicationApi,
  cancelRequestApi,
  changePasswordApi,
  createPublicationApi,
  createRequestApi,
  createScheduleApi,
  createTriggerApi,
  createUserApi,
  deleteRequestDocumentApi,
  deleteRequestsBulkApi,
  deleteScheduleApi,
  deleteTriggerApi,
  duplicateRequestApi,
  extractErrorMessage,
  generateClarifyQuestionsApi,
  generateProposalsApi,
  getMeApi,
  getPolicyApi,
  getRequestApi,
  getRequestProgressApi,
  getVideoDownloadUrlApi,
  listAuditLogsApi,
  listNotificationsApi,
  listPublicationsApi,
  listRequestsApi,
  listSchedulesApi,
  listTriggersApi,
  listUsersApi,
  loginApi,
  logoutApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  requestPartialRegenApi,
  requestPasswordResetApi,
  resetUserPasswordApi,
  retryFailedRequestApi,
  selectProposalApi,
  submitReviewApi,
  toggleTriggerApi,
  toggleUserStatusApi,
  unlockUserApi,
  updatePolicyApi,
  updateProposalApi,
  updateRequestApi,
  updateScheduleApi,
  updateSubtitlesApi,
  updateTriggerApi,
  updateUserApi,
  uploadPhotoAssetApi,
  uploadRequestDocumentApi,
  type ClarifyRequestPayload,
  type ClarifyResponse,
  type GenerateProposalsPayload,
} from "@/lib/api";
import { USE_MOCK_API } from "@/lib/config";
import { formatKstNow, getNowKstDateTimeLocal } from "@/lib/utils/date";
import {
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  PIPELINE_STEPS,
  type AdmissionSchedule,
  type AuditLogItem,
  type AutoTrigger,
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
  type ScriptMode,
  type StepState,
  type SubtitleCue,
  type SubtitleStyleCode,
  type SystemPolicy,
  type UserRole,
  type UserSummary,
  type VideoDurationSec,
  type VideoVersion,
} from "@/types/domain";

export type ToastTone = "default" | "success" | "error" | "warning";

export interface ShowToastOptions {
  type?: ToastTone;
  label?: string;
  onUndo?: () => void;
}

const STORAGE_STATE_KEY = "cnsu_portal_state_v3";
const STORAGE_AUTH_LOCAL = "cnsu_auth_user_local_v3";
const STORAGE_AUTH_SESSION = "cnsu_auth_user_session_v3";

const THUMB_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#1F4252"];
const CAMPUS_IMAGES = CAMPUS_PHOTO_LIBRARY.map((p) => p.imageUrl);

const STEP_KO_NAME: Record<PipelineStep, string> = {
  SCRIPT: "대본 작성",
  TTS: "음성 합성",
  CLIPS: "영상 클립",
  SUBTITLE: "자막 정렬",
  COMPOSE: "최종 합성",
};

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

function makeSteps(activeIdx: number, durationSec: VideoDurationSec = 20, failedAt?: number): StepState[] {
  const keys: PipelineStep[] = ["SCRIPT", "TTS", "CLIPS", "SUBTITLE", "COMPOSE"];
  const clipCost = +(durationSec * 0.084).toFixed(2);
  const previews: Record<PipelineStep, string> = {
    SCRIPT: `${durationSec}초 기준 장면별 대본 및 화면 구성안 생성 완료`,
    TTS: `한국어 안내 음성 합성 완료 · 약 ${(durationSec - 0.6).toFixed(1)}초`,
    CLIPS: "AI 영상 클립 생성 및 대학 스토리지 이관 완료",
    SUBTITLE: "음성 길이 기반 자막 자동 정렬 완료 (±0.15초)",
    COMPOSE: "16:9 1080p MP4 · 자막 · AI 표기 워터마크 최종 합성 완료",
  };
  return keys.map((step, i) => {
    const ko = STEP_KO_NAME[step];
    if (failedAt === i) {
      return {
        step,
        status: "FAILED",
        attempts: 2,
        costUsd: step === "CLIPS" ? +(clipCost * 0.5).toFixed(2) : 0,
        log: `${ko} 단계 1회 자동 재시도 후 응답 시간 초과`,
        error: "외부 영상 엔진 응답이 지연되었습니다. 관리자 재시도가 필요합니다.",
      };
    }
    if (i < activeIdx) {
      return {
        step,
        status: "DONE",
        attempts: 1,
        costUsd: step === "CLIPS" ? clipCost : step === "SCRIPT" ? 0.003 : 0,
        durationSec: step === "CLIPS" ? 48 : 4,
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
        previewText: step === "CLIPS" ? "장면 렌더링 진행 중 · 약 35초 남음" : undefined,
      };
    }
    return { step, status: "PENDING", attempts: 0, costUsd: 0, log: "대기 중" };
  });
}

function splitManualScript(scriptText: string, count: number): string[] {
  const clean = scriptText.trim();
  if (!clean) return [];
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length >= count) {
    const res: string[] = [];
    const per = Math.ceil(sentences.length / count);
    for (let i = 0; i < count; i++) {
      const slice = sentences.slice(i * per, (i + 1) * per).join(" ").trim();
      if (slice) res.push(slice);
    }
    return res;
  }
  const chunkLen = Math.ceil(clean.length / count);
  return Array.from({ length: count }, (_, i) =>
    clean.slice(i * chunkLen, (i + 1) * chunkLen).trim(),
  ).filter(Boolean);
}

/**
 * 1단계 입력(제목·학과·목적·직접 대본) + 2단계 추출 정보·AI 질문 답변(다중 강점 포함)을
 * 실제 3단계 3가지 시안에 반영해 생성합니다.
 */
export function buildSmartProposals(params: {
  title: string;
  dept?: string;
  purpose: string;
  durationSec?: VideoDurationSec;
  scriptMode?: ScriptMode;
  scriptText?: string;
  selectedFacts?: string[];
  qaSelected?: Record<string, string[]>;
}): ProposalVariant[] {
  const safeTitle = params.title.trim() || "입시 홍보영상";
  const dept = params.dept?.trim() || "충남도립대학교";
  const purpose = params.purpose.trim();
  const facts = params.selectedFacts?.filter(Boolean) ?? [];
  const q1 = params.qaSelected?.q1 ?? [];
  const q2 = params.qaSelected?.q2 ?? [];
  const q3 = params.qaSelected?.q3 ?? [];

  const highlightPrimary =
    q1.length > 0 ? q1.slice(0, 2).join(" · ") : facts[0] || "전국 최초 전액장학금과 실무 중심 교육";
  const factLine =
    facts.length > 0 ? facts.slice(0, 2).join(" · ") : purpose || `${dept} 핵심 입학 혜택`;
  const ctaLine =
    q3[0] === "입시설명회 신청"
      ? "지금 충남도립대학교 입시설명회를 신청하고 캠퍼스를 직접 만나보세요."
      : q3[0] === "수시 원서접수 일정 강조"
        ? "2027학년도 수시 원서접수 일정을 놓치지 말고 지금 지원하세요."
        : "2027학년도 신입생 모집, 충남도립대학교 입학처 홈페이지에서 확인하세요.";

  const titleEnding = safeTitle.endsWith("안내") ? `${safeTitle}입니다.` : `${safeTitle} 안내입니다.`;

  const manualParts =
    params.scriptMode === "MANUAL" && params.scriptText?.trim()
      ? splitManualScript(params.scriptText, 3)
      : [];

  const toneTag = q2[0] ? ` (${q2[0]})` : "";

  return [
    {
      id: "prop-a",
      code: "A",
      name: manualParts.length > 0 ? "입력 대본 반영 · 공식형" : "공식 · 신뢰형",
      tone: `명확하고 차분한 입시 안내${toneTag}`,
      scenes: [
        {
          sceneNo: 1,
          label: `${dept} 캠퍼스 오프닝`,
          bg: "#1B365D",
          imageUrl: "/samples/campus/campus-autumn.jpg",
          narrationKo: manualParts[0] || `충청남도가 설립한 공립대학, ${dept} ${titleEnding}`,
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "핵심 혜택 · 문서 정보",
          bg: "#264653",
          imageUrl: "/samples/campus/lecture-hall.jpg",
          narrationKo: manualParts[1] || `${highlightPrimary}! ${factLine.slice(0, 48)}`,
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "지원 안내 엔딩",
          bg: "#0F3D75",
          imageUrl: "/samples/campus/dormitory.jpg",
          narrationKo: manualParts[2] || ctaLine,
          photoId: null,
        },
      ],
    },
    {
      id: "prop-b",
      code: "B",
      name: "핵심 혜택 · 임팩트",
      tone: `첫 3초 시선 집중 숏폼${toneTag}`,
      scenes: [
        {
          sceneNo: 1,
          label: "핵심 키워드 타이포",
          bg: "#14532D",
          imageUrl: "/samples/campus/ai-lab.jpg",
          narrationKo: `${highlightPrimary}, 충남도립대학교 ${dept}에서 시작하세요!`,
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "실습 · 취업 성과",
          bg: "#1E3A5F",
          imageUrl: "/samples/campus/culinary-lab.jpg",
          narrationKo: manualParts[1] || `${factLine.slice(0, 44)} — 현장 실무와 취업까지 한 번에!`,
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "마감 · 행동 유도",
          bg: "#0F3D75",
          imageUrl: "/samples/campus/campus-autumn.jpg",
          narrationKo: `${safeTitle} — ${ctaLine}`,
          photoId: null,
        },
      ],
    },
    {
      id: "prop-c",
      code: "C",
      name: "캠퍼스 감성 · 스토리",
      tone: `따뜻한 대학 일상 톤${toneTag}`,
      scenes: [
        {
          sceneNo: 1,
          label: "칠갑산 캠퍼스 일상",
          bg: "#4A3F35",
          imageUrl: "/samples/campus/campus-autumn.jpg",
          narrationKo: `계절이 아름다운 칠갑산 캠퍼스, ${dept}에서 열리는 나의 스무 살.`,
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "학생 성장 스토리",
          bg: "#374151",
          imageUrl: "/samples/campus/library.jpg",
          narrationKo: `${highlightPrimary} 속에서 ${purpose ? purpose.slice(0, 36) : "꿈에만 집중하는 하루"}.`,
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "충남도립대 시그니처",
          bg: "#0F3D75",
          imageUrl: "/samples/campus/dormitory.jpg",
          narrationKo: ctaLine,
          photoId: null,
        },
      ],
    },
  ];
}

export function buildDefaultProposals(title: string, purpose: string): ProposalVariant[] {
  return buildSmartProposals({ title, purpose });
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
  const count = durationSec === 15 ? 3 : durationSec === 20 ? 4 : 5;
  const stepSec = durationSec / count;

  const manualParts = scriptText?.trim() ? splitManualScript(scriptText, count) : [];

  const sceneLabels = [
    `장면 1 · ${dept} 오프닝`,
    "장면 2 · 핵심 강점",
    "장면 3 · 교육·실습 현장",
    "장면 4 · 모집 일정 안내",
    "장면 5 · 충남도립대 엔딩",
  ];

  const fallbackTexts = [
    `${dept}과 함께하는 미래! ${title}`,
    purpose.slice(0, 46) || "전국 최초 전액장학금과 실무 중심 교육으로 꿈을 키웁니다.",
    withV1Typo
      ? `${title} — 9월 9일부터 원서접수가 시작됩니다.`
      : `${title} — 9월 8일부터 원서접수가 시작됩니다.`,
    "쾌적한 신축 기숙사와 체계적인 취업·공직 지원 프로그램을 만나보세요.",
    "등록금 걱정 없이 충남도립대학교에서 빛나는 내일을 시작하세요.",
  ];

  return Array.from({ length: count }, (_, idx) => {
    const startSec = Math.round(idx * stepSec);
    const endSec = Math.round((idx + 1) * stepSec);
    let text = manualParts[idx] || fallbackTexts[idx] || fallbackTexts[fallbackTexts.length - 1];
    if (withV1Typo && idx === Math.min(2, count - 1)) {
      text = text.includes("9월 8일")
        ? text.replace("9월 8일", "9월 9일")
        : `${title} — 9월 9일부터 원서접수가 시작됩니다.`;
    }
    return {
      index: idx,
      startSec,
      endSec,
      sceneLabel: sceneLabels[idx] ?? `장면 ${idx + 1}`,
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
      scriptMode: "AI",
      scriptText:
        "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 현장 중심 실무 교육으로 취업과 공직 진출까지 한 번에. 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 당신의 빛나는 내일을 시작하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-10",
      status: "REVIEW_PENDING",
      currentVersion: 2,
      totalCostUsd: 1.69,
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
          comment: "3번 자막 날짜 오타(9월 9일 → 9월 8일) 수정 부탁드립니다.",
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
      scriptMode: "AI",
      scriptText:
        "충청남도가 설립한 공립대학의 힘! 자치행정학과는 체계적인 공무원 시험 지원과 장학 혜택을 제공합니다. 선배들의 생생한 공직 합격 로드맵을 확인하세요. 자치행정학과에서 공직의 꿈을 이루세요.",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-12",
      status: "GENERATING",
      currentVersion: 1,
      totalCostUsd: 1.68,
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
      scriptMode: "MANUAL",
      scriptText:
        "실무 중심 코딩과 AI 프로젝트! 최신 GPU 실습실에서 현장형 개발자로 성장합니다. 충남도립대학교 컴퓨터공학과에서 지금 도전하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "highlight_yellow",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-11",
      status: "REJECTED",
      currentVersion: 1,
      totalCostUsd: 1.26,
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
      scriptMode: "AI",
      scriptText:
        "내신보다 열정과 가능성으로 평가받는 기회! 충남도립대학교 호텔조리제빵학과는 면접 80%로 여러분의 잠재력을 봅니다. 최신 베이커리·조리 실습실에서 매일 실전 감각을 키웁니다. 전액장학금과 신축 기숙사까지 든든하게 지원합니다. 칠갑산 캠퍼스에서 셰프의 꿈을 시작하세요.",
      ttsVoice: "ko_female_anchor",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-14",
      status: "FAILED",
      currentVersion: 1,
      totalCostUsd: 1.26,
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
      scriptMode: "AI",
      scriptText:
        "경찰의 꿈을 현실로, 충남도립대학교 경찰행정학과! 실무 중심 형사법·체력 특강으로 합격을 앞당깁니다. 공립대 전액장학금 혜택과 함께 준비하세요. 2027 신입생 모집, 지금 확인하세요.",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-13",
      status: "PROPOSAL_READY",
      currentVersion: 1,
      totalCostUsd: 0.03,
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
      scriptMode: "AI",
      scriptText:
        "쾌적한 신축 기숙사와 장학 혜택이 함께하는 충남도립대학교! 타지역 학생도 걱정 없는 최신 생활관과 통학버스를 지원합니다. 공부와 휴식이 조화로운 칠갑산 캠퍼스. 지금 입학처에서 자세히 확인하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-09",
      status: "PUBLISH_PENDING",
      currentVersion: 1,
      totalCostUsd: 1.68,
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
      scriptMode: "AI",
      scriptText,
      ttsVoice: i % 2 === 0 ? "ko_female_bright" : "ko_male_trust",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: `2026-12-${String(10 + (i % 15)).padStart(2, "0")}`,
      status,
      currentVersion: 1,
      totalCostUsd: status === "DRAFT" || status === "CANCELED" ? 0 : +(durationSec * 0.084).toFixed(2),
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
    records.push({
      id: pubId--,
      requestId: r.id,
      requestTitle: r.title,
      dept: r.dept,
      channel: "HOMEPAGE",
      mode: "SCHEDULED",
      scheduledAt: `2026-12-${String(12 + idx).padStart(2, "0")} 09:00`,
      publishedAt: null,
      status: "SCHEDULED",
      externalUrl: `https://ipsi.cnsu.ac.kr/shorts/v/${pubId + 1}`,
    });
  });

  published.forEach((r, idx) => {
    records.push({
      id: pubId--,
      requestId: r.id,
      requestTitle: r.title,
      dept: r.dept,
      channel: "HOMEPAGE",
      mode: "IMMEDIATE",
      scheduledAt: null,
      publishedAt: `2026-12-0${Math.max(1, 3 - (idx % 3))} 15:${String(10 + idx * 5).padStart(2, "0")}`,
      status: "PUBLISHED",
      externalUrl: `https://ipsi.cnsu.ac.kr/shorts/v/${pubId + 1}`,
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

/** 역할·상태별 열람 가능 여부 (REQUESTER는 본인 요청만 열람) */
export function canViewRequest(req: ContentRequestItem, user: UserSummary | null): boolean {
  if (!user) return false;
  if (user.role === "ADMIN" || user.role === "REVIEWER") return true;
  return req.requesterId === user.id;
}

/** 역할·상태별 삭제 가능 여부 */
export function canDeleteRequest(req: ContentRequestItem, user: UserSummary | null): boolean {
  if (!user) return false;
  if (user.role === "REVIEWER") return false;
  if (
    req.status === "GENERATING" ||
    req.status === "PUBLISHED" ||
    req.status === "PUBLISH_SCHEDULED"
  ) {
    return false;
  }
  if (user.role === "ADMIN") return true;
  return (
    req.requesterId === user.id &&
    (req.status === "DRAFT" || req.status === "PROPOSAL_READY" || req.status === "CANCELED")
  );
}

/** 역할·상태별 편집 가능 여부 */
export function canEditRequest(req: ContentRequestItem, user: UserSummary | null): boolean {
  if (!user) return false;
  if (user.role === "REVIEWER") return false;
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
  triggers: AutoTrigger[];
  publications: PublicationRecord[];
  notifications: NotificationItem[];
  policy: SystemPolicy;
  audits: AuditLogItem[];
}

function sanitizeRequestsForStorage(requests: ContentRequestItem[]): ContentRequestItem[] {
  return requests.map((r) => ({
    ...r,
    photos: r.photos.map((p) => {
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
    return {
      users: parsed.users,
      passwordHashes: parsed.passwordHashes ?? INITIAL_PASSWORD_HASHES,
      requests: parsed.requests,
      schedules: parsed.schedules ?? INITIAL_SCHEDULES,
      triggers: parsed.triggers ?? INITIAL_TRIGGERS,
      publications: parsed.publications ?? createInitialPublications(parsed.requests),
      notifications: parsed.notifications ?? INITIAL_NOTIFICATIONS,
      policy: { ...INITIAL_POLICY, ...(parsed.policy ?? {}) },
      audits: parsed.audits ?? INITIAL_AUDITS,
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
  scriptMode: ScriptMode;
  scriptText: string;
  ttsVoice: string;
  subtitleStyle: SubtitleStyleCode;
  showAiWatermark: boolean;
  desiredPublishDate: string;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
  selectedProposalId: string | null;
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
  triggers: AutoTrigger[];
  publications: PublicationRecord[];
  notifications: NotificationItem[];
  policy: SystemPolicy;
  audits: AuditLogItem[];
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
  refreshRequest: (id: number) => Promise<ContentRequestItem | null>;
  createOrUpdateRequest: (
    input: RequestUpsertInput,
  ) => Promise<{ ok: true; item: ContentRequestItem } | { ok: false; error: string }>;
  uploadDocument: (
    requestId: number,
    file: File,
  ) => Promise<{ ok: true; doc: RequestDocument } | { ok: false; error: string }>;
  deleteDocument: (requestId: number, docId: string) => Promise<boolean>;
  uploadPhoto: (
    file: File,
  ) => Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }>;
  fetchClarifyQuestions: (
    requestId: number,
    payload: ClarifyRequestPayload,
  ) => Promise<{ ok: true; data: ClarifyResponse } | { ok: false; error: string }>;
  generateProposalsForRequest: (
    requestId: number,
    payload: GenerateProposalsPayload,
  ) => Promise<
    { ok: true; proposals: ProposalVariant[]; generationCostUsd?: number } | { ok: false; error: string }
  >;
  saveProposalEdits: (
    requestId: number,
    proposalId: string,
    scenes: Pick<ProposalScene, "sceneNo" | "narrationKo" | "photoId">[],
  ) => Promise<boolean>;
  duplicateRequest: (id: number) => Promise<ContentRequestItem | null>;
  deleteRequestsBulk: (ids: number[]) => Promise<void>;
  cancelRequest: (id: number) => Promise<void>;
  advanceRequestStep: (id: number) => Promise<void>;
  retryFailedJob: (id: number) => Promise<void>;
  updateSubtitlesLightweight: (id: number, version: number, cues: SubtitleCue[]) => Promise<boolean>;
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

  // Notifications
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  // Admin
  addUser: (u: { name: string; dept: string; email: string; role: UserRole }) => Promise<{
    ok: boolean;
    error?: string;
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
  const [triggers, setTriggers] = useState<AutoTrigger[]>(USE_MOCK_API ? INITIAL_TRIGGERS : []);
  const [publications, setPublications] = useState<PublicationRecord[]>(
    USE_MOCK_API ? INITIAL_PUBLICATIONS_SEED : [],
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    USE_MOCK_API ? INITIAL_NOTIFICATIONS : [],
  );
  const [policy, setPolicy] = useState<SystemPolicy>(INITIAL_POLICY);
  const [audits, setAudits] = useState<AuditLogItem[]>(USE_MOCK_API ? INITIAL_AUDITS : []);

  /** 실백엔드 연동 시 로그인 직후/새로고침 시 필요한 도메인 데이터를 병렬 조회 (미구현 단계 API는 안전 스킵) */
  const hydrateFromServer = useCallback(async (user: UserSummary) => {
    const baseTasks = [
      listRequestsApi(),
      listNotificationsApi(),
      listSchedulesApi(),
      getPolicyApi(),
    ] as const;

    const [reqRes, notifRes, schedRes, policyRes] = await Promise.allSettled(baseTasks);
    if (reqRes.status === "fulfilled") setRequests(reqRes.value);
    if (notifRes.status === "fulfilled") setNotifications(notifRes.value);
    if (schedRes.status === "fulfilled") setSchedules(schedRes.value);
    if (policyRes.status === "fulfilled") setPolicy(policyRes.value);

    if (user.role === "ADMIN") {
      const [trigRes, pubRes, usersRes, auditRes] = await Promise.allSettled([
        listTriggersApi(),
        listPublicationsApi(),
        listUsersApi(),
        listAuditLogsApi(),
      ]);
      if (trigRes.status === "fulfilled") setTriggers(trigRes.value);
      if (pubRes.status === "fulfilled") setPublications(pubRes.value);
      if (usersRes.status === "fulfilled") setUsers(usersRes.value);
      if (auditRes.status === "fulfilled") setAudits(auditRes.value);
    }
  }, []);

  // 클라이언트 마운트 시 세션 및 데이터 복원 (모드 자동 분기)
  useEffect(() => {
    if (!USE_MOCK_API) {
      let cancelled = false;
      (async () => {
        try {
          const me = await getMeApi();
          if (cancelled) return;
          setCurrentUser(me);
          await hydrateFromServer(me);
        } catch {
          if (!cancelled) setCurrentUser(null);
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

  // 단독 시연 모드(USE_MOCK_API=true)에서만 localStorage 영속 저장
  useEffect(() => {
    if (!hydrated || !USE_MOCK_API) return;
    try {
      const payload: PersistedState = {
        users,
        passwordHashes,
        requests: sanitizeRequestsForStorage(requests),
        schedules,
        triggers,
        publications,
        notifications,
        policy,
        audits,
      };
      window.localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    hydrated,
    users,
    passwordHashes,
    requests,
    schedules,
    triggers,
    publications,
    notifications,
    policy,
    audits,
  ]);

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

  const dismissToast = useCallback(() => {
    sonnerToast.dismiss();
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  const appendAudit = useCallback(
    (action: string, target: string) => {
      if (!USE_MOCK_API) return;
      setAudits((prev) => [
        {
          id: Date.now() + Math.floor(Math.random() * 1000),
          actor: currentUser?.name ?? "시스템",
          action,
          target,
          createdAt: formatKstNow(),
        },
        ...prev,
      ]);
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
          setCurrentUser(res.user);
          setSessionExpired(false);
          await hydrateFromServer(res.user);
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
      if (!found) {
        return { ok: false, error: "등록되지 않은 교내 계정입니다." };
      }
      if (found.status === "LOCKED") {
        return {
          ok: false,
          locked: true,
          error: "5회 실패로 잠긴 계정입니다. 입학홍보처 관리자에게 잠금 해제를 요청해 주세요.",
        };
      }
      if (found.status === "INACTIVE") {
        return { ok: false, error: "비활성화된 계정입니다. 관리자에게 문의해 주세요." };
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
            error: "비밀번호를 5회 잘못 입력해 계정이 잠겼습니다. 관리자에게 해제를 요청해 주세요.",
          };
        }
        return {
          ok: false,
          error: `비밀번호가 일치하지 않습니다. (남은 시도 ${5 - nextCount}회)`,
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
    [users, passwordHashes, hydrateFromServer],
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
      const cleanEmail = email.trim();
      if (!cleanEmail) return { ok: false, error: "이메일 주소를 입력해 주세요." };

      if (!USE_MOCK_API) {
        try {
          await requestPasswordResetApi(cleanEmail);
          showToast("입학홍보처 관리자에게 비밀번호 초기화 요청을 전달했어요.", { type: "success" });
          return { ok: true };
        } catch (err) {
          const msg = extractErrorMessage(err, "비밀번호 초기화 요청에 실패했습니다.");
          showToast(msg, { type: "error" });
          return { ok: false, error: msg };
        }
      }

      showToast("입학홍보처 관리자에게 비밀번호 초기화 요청을 전달했어요.", { type: "success" });
      return { ok: true };
    },
    [showToast],
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!currentUser) return { ok: false, error: "로그인 상태를 확인할 수 없습니다." };
      if (newPassword.length < 8) {
        return { ok: false, error: "새 비밀번호는 8자 이상으로 입력해 주세요." };
      }
      if (!/[A-Za-z]/.test(newPassword) || !/[0-9!@#$%^&*]/.test(newPassword)) {
        return { ok: false, error: "영문과 숫자 또는 특수문자를 함께 포함해 주세요." };
      }
      if (newPassword === currentPassword) {
        return { ok: false, error: "기존 비밀번호와 다른 새 비밀번호를 입력해 주세요." };
      }

      if (!USE_MOCK_API) {
        try {
          await changePasswordApi({ currentPassword, newPassword });
          setCurrentUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
          setUsers((prev) =>
            prev.map((u) => (u.id === currentUser.id ? { ...u, mustChangePassword: false } : u)),
          );
          showToast("비밀번호가 안전하게 변경되었습니다.", { type: "success" });
          return { ok: true };
        } catch (err) {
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
    [currentUser, passwordHashes, appendAudit, showToast],
  );

  const logout = useCallback(async () => {
    if (!USE_MOCK_API) {
      await logoutApi().catch(() => {});
      setCurrentUser(null);
      setSessionExpired(false);
      setRequests([]);
      setUsers([]);
      setSchedules([]);
      setTriggers([]);
      setPublications([]);
      setNotifications([]);
      setAudits([]);
      return;
    }

    setCurrentUser(null);
    setSessionExpired(false);
    try {
      window.localStorage.removeItem(STORAGE_AUTH_LOCAL);
      window.sessionStorage.removeItem(STORAGE_AUTH_SESSION);
    } catch {
      // ignore
    }
  }, []);

  const refreshRequest = useCallback(
    async (id: number): Promise<ContentRequestItem | null> => {
      if (!USE_MOCK_API) {
        try {
          const item = await getRequestApi(id);
          upsertRequestInState(item);
          return item;
        } catch {
          return null;
        }
      }
      return requests.find((r) => r.id === id) ?? null;
    },
    [requests, upsertRequestInState],
  );

  const createOrUpdateRequest: AppStoreValue["createOrUpdateRequest"] = useCallback(
    async (input) => {
      if (currentUser?.role === "REVIEWER") {
        return { ok: false, error: "검수자 계정은 영상을 생성하거나 수정할 수 없습니다." };
      }

      if (!USE_MOCK_API) {
        try {
          const payload = {
            title: input.title.trim(),
            dept: input.dept,
            purpose: input.purpose,
            durationSec: input.durationSec,
            scriptMode: input.scriptMode,
            scriptText: input.scriptText,
            ttsVoice: input.ttsVoice,
            subtitleStyle: input.subtitleStyle,
            showAiWatermark: policy.enforceAiWatermark ? true : input.showAiWatermark,
            desiredPublishDate: input.desiredPublishDate,
            documents: input.documents,
            photos: stripTransientPhotoUrls(input.photos),
            proposals: input.proposals,
            selectedProposalId: input.selectedProposalId,
            status: input.status === "GENERATING" ? ("QUEUED" as RequestStatus) : input.status,
          };

          let saved = input.id
            ? await updateRequestApi(input.id, payload)
            : await createRequestApi(payload);

          if (input.status === "GENERATING" && input.selectedProposalId) {
            saved = await selectProposalApi(saved.id, input.selectedProposalId);
          }

          upsertRequestInState(saved);
          return { ok: true, item: saved };
        } catch (err) {
          return {
            ok: false,
            error: extractErrorMessage(err, "영상 요청 저장에 실패했습니다."),
          };
        }
      }

      const now = formatKstNow();
      const finalShowAiWatermark = policy.enforceAiWatermark ? true : input.showAiWatermark;
      const videoCost = +(input.durationSec * 0.084).toFixed(2);
      const addCost =
        input.status === "DRAFT"
          ? 0
          : input.status === "PROPOSAL_READY"
            ? 0.03
            : +(videoCost + 0.03).toFixed(2);

      const selectedProp = input.proposals.find((p) => p.id === input.selectedProposalId);
      const scriptFromProp = selectedProp
        ? selectedProp.scenes.map((s) => s.narrationKo).join(" ")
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
        if (!canEditRequest(existing, currentUser)) {
          return { ok: false, error: "이 요청을 수정할 권한이 없습니다." };
        }
        const nextTotalCost = +(
          existing.totalCostUsd + (input.status === "GENERATING" ? videoCost : 0)
        ).toFixed(2);
        if (input.status === "GENERATING" && nextTotalCost > policy.costLimitUsd) {
          return {
            ok: false,
            error: `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})을 초과해 재생성할 수 없습니다. 관리자에게 문의하세요.`,
          };
        }

        const nextVersion =
          input.status === "GENERATING" ? existing.currentVersion + 1 : existing.currentVersion;
        const newCues = buildCuesForRequest({
          title: input.title,
          dept: input.dept,
          purpose: input.purpose,
          durationSec: input.durationSec,
          scriptText: scriptFromProp || existing.scriptText,
        });
        const nextVersions: VideoVersion[] =
          input.status === "GENERATING"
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
          showAiWatermark: finalShowAiWatermark,
          thumbImageUrl: firstPhotoImg ?? existing.thumbImageUrl,
          scriptText: scriptFromProp || existing.scriptText,
          currentVersion: nextVersion,
          totalCostUsd: nextTotalCost,
          steps: input.status === "GENERATING" ? makeSteps(0, input.durationSec) : existing.steps,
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
        scriptMode: input.scriptMode,
        scriptText: scriptFromProp,
        ttsVoice: input.ttsVoice,
        subtitleStyle: input.subtitleStyle,
        showAiWatermark: finalShowAiWatermark,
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
        proposals: input.proposals,
        selectedProposalId: input.selectedProposalId,
        steps: makeSteps(0, input.durationSec),
        versions: [{ version: 1, createdAt: now, videoUrl: null, cues, note: "최초 생성본" }],
        reviews: [],
      };
      setRequests((prev) => [item, ...prev]);
      appendAudit(
        input.status === "GENERATING" ? "신규 영상 제작 요청" : "신규 요청 임시저장",
        item.title,
      );
      return { ok: true, item };
    },
    [currentUser, requests, policy, appendAudit, upsertRequestInState],
  );

  const uploadDocument: AppStoreValue["uploadDocument"] = useCallback(async (requestId, file) => {
    if (!USE_MOCK_API) {
      try {
        const doc = await uploadRequestDocumentApi(requestId, file);
        return { ok: true, doc };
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
        id: `doc-${Date.now()}-${Math.random()}`,
        name: file.name,
        sizeLabel: `${Math.max(0.1, file.size / (1024 * 1024)).toFixed(1)}MB`,
        facts: [
          `${file.name.replace(/\.[^.]+$/, "")} 주요 일정 반영`,
          "전액장학금 · 공립대 등록금 혜택",
        ],
      },
    };
  }, []);

  const deleteDocument: AppStoreValue["deleteDocument"] = useCallback(
    async (requestId, docId) => {
      if (!USE_MOCK_API) {
        try {
          await deleteRequestDocumentApi(requestId, docId);
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "첨부 문서 삭제에 실패했습니다."), { type: "error" });
          return false;
        }
      }
      return true;
    },
    [showToast],
  );

  const uploadPhoto: AppStoreValue["uploadPhoto"] = useCallback(async (file) => {
    if (!USE_MOCK_API) {
      try {
        const res = await uploadPhotoAssetApi(file);
        return { ok: true, publicUrl: res.publicUrl };
      } catch (err) {
        return {
          ok: false,
          error: extractErrorMessage(err, "사진 업로드에 실패했습니다."),
        };
      }
    }
    return { ok: true, publicUrl: URL.createObjectURL(file) };
  }, []);

  const fetchClarifyQuestions: AppStoreValue["fetchClarifyQuestions"] = useCallback(
    async (requestId, payload) => {
      if (!USE_MOCK_API) {
        try {
          const data = await generateClarifyQuestionsApi(requestId, payload);
          return { ok: true, data };
        } catch (err) {
          return {
            ok: false,
            error: extractErrorMessage(err, "AI 보충 질문을 불러오지 못했습니다."),
          };
        }
      }
      return {
        ok: true,
        data: {
          questions: [],
        },
      };
    },
    [],
  );

  const generateProposalsForRequest: AppStoreValue["generateProposalsForRequest"] = useCallback(
    async (requestId, payload) => {
      if (!USE_MOCK_API) {
        try {
          const res = await generateProposalsApi(requestId, payload);
          return {
            ok: true,
            proposals: res.proposals,
            generationCostUsd: res.generationCostUsd,
          };
        } catch (err) {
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
        scriptMode: payload.scriptMode,
        scriptText: payload.scriptText,
        selectedFacts: payload.selectedFacts,
        qaSelected: payload.clarifyAnswers,
      });
      return { ok: true, proposals: generated, generationCostUsd: 0.03 };
    },
    [],
  );

  const saveProposalEdits: AppStoreValue["saveProposalEdits"] = useCallback(
    async (requestId, proposalId, scenes) => {
      if (!USE_MOCK_API) {
        try {
          await updateProposalApi(requestId, proposalId, { scenes });
          return true;
        } catch (err) {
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
      if (!currentUser || currentUser.role === "REVIEWER") {
        showToast("검수자 계정은 요청을 복제할 수 없습니다.", { type: "warning" });
        return null;
      }

      if (!USE_MOCK_API) {
        try {
          const cloned = await duplicateRequestApi(id);
          upsertRequestInState(cloned);
          showToast("기존 요청을 복제했습니다. 날짜와 문구만 수정해 바로 제작할 수 있어요.", {
            type: "success",
          });
          return cloned;
        } catch (err) {
          showToast(extractErrorMessage(err, "요청 복제에 실패했습니다."), { type: "error" });
          return null;
        }
      }

      const src = requests.find((r) => r.id === id);
      if (!src) return null;
      const now = formatKstNow();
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
        createdAt: now,
        updatedAt: now,
        selectedProposalId: null,
        steps: makeSteps(0, src.durationSec),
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
      showToast("기존 요청을 복제했습니다. 날짜와 문구만 수정해 바로 제작할 수 있어요.", {
        type: "success",
      });
      return cloned;
    },
    [currentUser, requests, appendAudit, showToast, upsertRequestInState],
  );

  const deleteRequestsBulk = useCallback(
    async (ids: number[]) => {
      const deletableIds = ids.filter((id) => {
        const req = requests.find((r) => r.id === id);
        return req ? canDeleteRequest(req, currentUser) : false;
      });
      if (deletableIds.length === 0) {
        showToast("삭제할 수 있는 요청이 없습니다. (제작 중·배포 완료·타인 요청은 삭제 불가)", {
          type: "warning",
        });
        return;
      }

      if (!USE_MOCK_API) {
        try {
          await deleteRequestsBulkApi(deletableIds);
          setRequests((prev) => prev.filter((r) => !deletableIds.includes(r.id)));
          showToast(`${deletableIds.length}건을 삭제했어요.`, { type: "success" });
        } catch (err) {
          showToast(extractErrorMessage(err, "선택한 요청 삭제에 실패했습니다."), {
            type: "error",
          });
        }
        return;
      }

      const backup = requests;
      setRequests((prev) => prev.filter((r) => !deletableIds.includes(r.id)));
      appendAudit("요청 일괄 삭제", `${deletableIds.length}건`);
      showToast(`${deletableIds.length}건을 삭제했어요.`, {
        type: "success",
        label: "되돌리기",
        onUndo: () => {
          setRequests(backup);
        },
      });
    },
    [requests, currentUser, appendAudit, showToast],
  );

  const cancelRequest = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await cancelRequestApi(id);
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const now = formatKstNow();
            setRequests((prev) =>
              prev.map((r) => (r.id === id ? { ...r, status: "CANCELED", updatedAt: now } : r)),
            );
          }
          showToast("대기 중인 요청을 취소했어요.", { type: "success" });
        } catch (err) {
          showToast(extractErrorMessage(err, "요청 취소에 실패했습니다."), { type: "error" });
        }
        return;
      }

      const prevRequests = requests;
      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: "CANCELED", updatedAt: now } : r)),
      );
      showToast("대기 중인 요청을 취소했어요.", {
        type: "default",
        label: "되돌리기",
        onUndo: () => {
          setRequests(prevRequests);
        },
      });
    },
    [requests, showToast, upsertRequestInState],
  );

  const advanceRequestStep = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          const prog = await getRequestProgressApi(id);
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
          if (prog.status !== "QUEUED" && prog.status !== "GENERATING") {
            const full = await getRequestApi(id).catch(() => null);
            if (full) upsertRequestInState(full);
          }
        } catch {
          // 폴링 일시 실패 시 다음 주기에 재시도
        }
        return;
      }

      const now = formatKstNow();
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const runIdx = r.steps.findIndex((s) => s.status === "RUNNING" || s.status === "PENDING");
          if (runIdx === -1) return r;
          const nextIdx = runIdx + 1;
          if (nextIdx >= 5) {
            return {
              ...r,
              status: "REVIEW_PENDING",
              steps: makeSteps(5, r.durationSec),
              updatedAt: now,
            };
          }
          return {
            ...r,
            status: "GENERATING",
            steps: makeSteps(nextIdx, r.durationSec),
            updatedAt: now,
          };
        }),
      );
    },
    [upsertRequestInState],
  );

  const retryFailedJob = useCallback(
    async (id: number) => {
      if (currentUser?.role !== "ADMIN") {
        showToast("관리자만 실패 작업을 재시도할 수 있습니다.", { type: "warning" });
        return;
      }

      if (!USE_MOCK_API) {
        try {
          const updated = await retryFailedRequestApi(id);
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (full) upsertRequestInState(full);
          }
          showToast("실패한 단계부터 다시 시작했어요.", { type: "success" });
        } catch (err) {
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
          return {
            ...r,
            status: "GENERATING",
            steps: makeSteps(restartAt, r.durationSec),
            updatedAt: now,
          };
        }),
      );
      appendAudit("실패 작업 재시도", `요청 #${id}`);
      showToast("실패한 단계부터 다시 시작했어요.", { type: "success" });
    },
    [currentUser, appendAudit, showToast, upsertRequestInState],
  );

  const updateSubtitlesLightweight = useCallback(
    async (id: number, version: number, cues: SubtitleCue[]) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await updateSubtitlesApi(id, version, cues);
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const now = formatKstNow();
            setRequests((prev) =>
              prev.map((r) =>
                r.id === id
                  ? {
                      ...r,
                      updatedAt: now,
                      versions: r.versions.map((v) =>
                        v.version === version ? { ...v, cues } : v,
                      ),
                    }
                  : r,
              ),
            );
          }
          showToast("자막만 다시 입혔어요. (추가 비용 0원)", { type: "success" });
          return true;
        } catch (err) {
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
            updatedAt: now,
            versions: r.versions.map((v) => (v.version === version ? { ...v, cues } : v)),
          };
        }),
      );
      showToast("자막만 다시 입혔어요. (추가 비용 0원)", { type: "success" });
      return true;
    },
    [showToast, upsertRequestInState],
  );

  const submitReview = useCallback(
    async (
      id: number,
      decision: "APPROVED" | "REJECTED",
      reasonCode?: RejectReasonCode,
      comment = "",
    ) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await submitReviewApi(id, { decision, reasonCode, comment });
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (full) upsertRequestInState(full);
          }
          showToast(
            decision === "APPROVED"
              ? "검수 승인 완료! 배포 대기 목록으로 전달했어요."
              : "수정 요청을 보냈어요. 요청자가 수정 후 다시 제출합니다.",
            { type: decision === "APPROVED" ? "success" : "warning" },
          );
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "검수 처리에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      const target = requests.find((r) => r.id === id);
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
                id: `rev-${Date.now()}`,
                version: r.currentVersion,
                reviewerName: currentUser?.name ?? "검수자",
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
          ? "검수 승인 완료! 배포 대기 목록으로 전달했어요."
          : "수정 요청을 보냈어요. 요청자가 수정 후 다시 제출합니다.",
        { type: decision === "APPROVED" ? "success" : "warning" },
      );
      return true;
    },
    [requests, currentUser, appendAudit, showToast, upsertRequestInState],
  );

  const requestPartialRegen = useCallback(
    async (id: number, target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE", comment: string) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await requestPartialRegenApi(id, { target, comment });
          if (updated) {
            upsertRequestInState(updated);
          } else {
            const full = await getRequestApi(id).catch(() => null);
            if (full) upsertRequestInState(full);
          }
          const targetKo = PIPELINE_STEPS.find((p) => p.key === target)?.short ?? target;
          showToast(`${targetKo} 단계부터 다시 만들고 있어요.`, { type: "success" });
          return { ok: true };
        } catch (err) {
          const msg = extractErrorMessage(err, "부분 재생성 요청에 실패했습니다.");
          showToast(msg, { type: "error" });
          return { ok: false, error: msg };
        }
      }

      const req = requests.find((r) => r.id === id);
      if (!req) return { ok: false, error: "요청을 찾을 수 없습니다." };

      const startMap: Record<typeof target, number> = {
        SCRIPT: 0,
        TTS: 1,
        CLIPS: 2,
        SUBTITLE: 3,
      };
      const videoCost = +(req.durationSec * 0.084).toFixed(2);
      const addCost =
        target === "SCRIPT" || target === "CLIPS" ? videoCost : target === "TTS" ? 0.01 : 0;

      if (req.totalCostUsd + addCost > policy.costLimitUsd) {
        const msg = `요청당 비용 상한($${policy.costLimitUsd.toFixed(2)})을 초과해 실행할 수 없습니다.`;
        showToast(msg, { type: "error" });
        return { ok: false, error: msg };
      }

      const now = formatKstNow();
      const targetKo = PIPELINE_STEPS.find((p) => p.key === target)?.short ?? target;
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
            steps: makeSteps(startMap[target], r.durationSec),
            versions: [
              ...r.versions,
              {
                version: nextVer,
                createdAt: now,
                videoUrl: null,
                cues: latestCues.map((c) => ({ ...c })),
                note: `${targetKo} 부분 재생성`,
              },
            ],
            updatedAt: now,
            reviews: [
              {
                id: `rev-${Date.now()}`,
                version: r.currentVersion,
                reviewerName: currentUser?.name ?? "검수자",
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
      showToast(`${targetKo} 단계부터 v${nextVer}로 다시 만들고 있어요.`, { type: "success" });
      return { ok: true };
    },
    [requests, policy, currentUser, appendAudit, showToast, upsertRequestInState],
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
      const target = triggers.find((t) => t.id === id);
      if (!USE_MOCK_API) {
        try {
          const updated = await toggleTriggerApi(id, !(target?.active ?? false));
          setTriggers((prev) => prev.map((t) => (t.id === id ? updated : t)));
          showToast("자동 생성 규칙 상태를 변경했어요.", { type: "success" });
        } catch (err) {
          showToast(extractErrorMessage(err, "규칙 상태 변경에 실패했습니다."), { type: "error" });
        }
        return;
      }

      setTriggers((prev) => prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t)));
      if (target) {
        appendAudit(target.active ? "자동 생성 규칙 비활성화" : "자동 생성 규칙 활성화", target.name);
      }
      showToast("자동 생성 규칙 상태를 변경했어요.", { type: "success" });
    },
    [triggers, appendAudit, showToast],
  );

  const addTrigger = useCallback(
    async (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => {
      if (!USE_MOCK_API) {
        try {
          const created = await createTriggerApi(t);
          setTriggers((prev) => [created, ...prev]);
          showToast("자동 생성 규칙을 추가했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "자동 생성 규칙 등록에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setTriggers((prev) => [{ ...t, id: Date.now(), lastTriggeredAt: null }, ...prev]);
      appendAudit("자동 생성 규칙 등록", t.name);
      showToast("자동 생성 규칙을 추가했어요.", { type: "success" });
      return true;
    },
    [appendAudit, showToast],
  );

  const updateTrigger = useCallback(
    async (id: number, patch: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await updateTriggerApi(id, patch);
          setTriggers((prev) => prev.map((t) => (t.id === id ? updated : t)));
          showToast("자동 생성 규칙을 수정했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "자동 생성 규칙 수정에 실패했습니다."), {
            type: "error",
          });
          return false;
        }
      }

      setTriggers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      appendAudit("자동 생성 규칙 수정", patch.name);
      showToast("자동 생성 규칙을 수정했어요.", { type: "success" });
      return true;
    },
    [appendAudit, showToast],
  );

  const deleteTrigger = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          await deleteTriggerApi(id);
          setTriggers((prev) => prev.filter((t) => t.id !== id));
          showToast("자동 생성 규칙을 삭제했어요.", { type: "success" });
        } catch (err) {
          showToast(extractErrorMessage(err, "자동 생성 규칙 삭제에 실패했습니다."), {
            type: "error",
          });
        }
        return;
      }

      const target = triggers.find((t) => t.id === id);
      const backup = triggers;
      setTriggers((prev) => prev.filter((t) => t.id !== id));
      appendAudit("자동 생성 규칙 삭제", target?.name ?? String(id));
      showToast("자동 생성 규칙을 삭제했어요.", {
        type: "success",
        label: "되돌리기",
        onUndo: () => {
          setTriggers(backup);
        },
      });
    },
    [triggers, appendAudit, showToast],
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
        try {
          const created = await createPublicationApi({ requestId, mode, scheduledAt });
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
          showToast(
            mode === "IMMEDIATE" ? "홈페이지 게시용 URL을 발행했어요." : "예약 배포를 등록했어요.",
            { type: "success" },
          );
          return { ok: true };
        } catch (err) {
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
      const pubId = Math.max(300, ...publications.map((p) => p.id)) + 1;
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
        externalUrl: `https://ipsi.cnsu.ac.kr/shorts/v/${pubId}`,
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
        mode === "IMMEDIATE" ? "홈페이지 게시용 URL을 발행했어요." : "예약 배포를 등록했어요.",
        { type: "success" },
      );
      return { ok: true };
    },
    [currentUser, requests, publications, appendAudit, showToast],
  );

  const cancelPublication = useCallback(
    async (pubId: number) => {
      const target = publications.find((p) => p.id === pubId);

      if (!USE_MOCK_API) {
        try {
          await cancelPublicationApi(pubId);
          const now = formatKstNow();
          setPublications((prev) =>
            prev.map((p) => (p.id === pubId ? { ...p, status: "CANCELED" } : p)),
          );
          if (target) {
            setRequests((prev) =>
              prev.map((r) =>
                r.id === target.requestId && r.status === "PUBLISH_SCHEDULED"
                  ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
                  : r,
              ),
            );
          }
          showToast("예약 배포를 취소했어요. 다시 배포 대기 목록에서 설정할 수 있습니다.", {
            type: "success",
          });
        } catch (err) {
          showToast(extractErrorMessage(err, "예약 배포 취소에 실패했습니다."), { type: "error" });
        }
        return;
      }

      const backupPubs = publications;
      const backupReqs = requests;
      const now = formatKstNow();

      setPublications((prev) =>
        prev.map((p) => (p.id === pubId ? { ...p, status: "CANCELED" } : p)),
      );
      if (target) {
        setRequests((prev) =>
          prev.map((r) =>
            r.id === target.requestId && r.status === "PUBLISH_SCHEDULED"
              ? { ...r, status: "PUBLISH_PENDING", updatedAt: now }
              : r,
          ),
        );
        appendAudit("예약 배포 취소", target.requestTitle);
      }
      showToast("예약 배포를 취소했어요. 다시 배포 대기 목록에서 설정할 수 있습니다.", {
        type: "default",
        label: "되돌리기",
        onUndo: () => {
          setPublications(backupPubs);
          setRequests(backupReqs);
        },
      });
    },
    [publications, requests, appendAudit, showToast],
  );

  const markNotificationRead = useCallback(async (id: number) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if (!USE_MOCK_API) {
      await markNotificationReadApi(id).catch(() => {});
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (!USE_MOCK_API) {
      await markAllNotificationsReadApi().catch(() => {});
    }
  }, []);

  const addUser = useCallback(
    async (u: { name: string; dept: string; email: string; role: UserRole }) => {
      if (!USE_MOCK_API) {
        try {
          const created = await createUserApi({
            name: u.name.trim(),
            dept: u.dept,
            email: u.email.trim().toLowerCase(),
            role: u.role,
          });
          setUsers((prev) => [...prev, created]);
          showToast("사용자를 추가했어요. 초기 비밀번호가 교내 메일로 안내됩니다.", {
            type: "success",
          });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: extractErrorMessage(err, "사용자 추가에 실패했습니다."),
          };
        }
      }

      const normEmail = u.email.trim().toLowerCase();
      if (users.some((existing) => existing.email.toLowerCase() === normEmail)) {
        return { ok: false, error: "이미 등록된 이메일 주소입니다." };
      }
      setUsers((prev) => [
        ...prev,
        {
          ...u,
          email: normEmail,
          id: Date.now(),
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
      showToast("사용자를 추가했어요. 초기 비밀번호가 교내 메일로 안내됩니다.", { type: "success" });
      return { ok: true };
    },
    [users, appendAudit, showToast],
  );

  const updateUser = useCallback(
    async (id: number, patch: { name: string; dept: string; role: UserRole }) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await updateUserApi(id, patch);
          setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
          if (currentUser?.id === id) setCurrentUser(updated);
          showToast("사용자 정보를 수정했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "사용자 정보 수정에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));
      if (currentUser?.id === id) {
        setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev));
      }
      appendAudit("사용자 정보 수정", `${patch.name} (${patch.dept})`);
      showToast("사용자 정보를 수정했어요.", { type: "success" });
      return true;
    },
    [currentUser, appendAudit, showToast],
  );

  const unlockUser = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await unlockUserApi(id);
          setUsers((prev) =>
            prev.map((u) =>
              u.id === id ? (updated ?? { ...u, status: "ACTIVE", failedLoginCount: 0 }) : u,
            ),
          );
          showToast("계정 잠금을 해제했어요.", { type: "success" });
        } catch (err) {
          showToast(extractErrorMessage(err, "계정 잠금 해제에 실패했습니다."), { type: "error" });
        }
        return;
      }

      const target = users.find((u) => u.id === id);
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: "ACTIVE", failedLoginCount: 0 } : u)),
      );
      appendAudit("계정 잠금 해제", target?.email ?? String(id));
      showToast("계정 잠금을 해제했어요.", { type: "success" });
    },
    [users, appendAudit, showToast],
  );

  const resetUserPassword = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          const res = await resetUserPasswordApi(id);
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
          return res;
        } catch (err) {
          showToast(extractErrorMessage(err, "임시 비밀번호 발급에 실패했습니다."), {
            type: "error",
          });
          return null;
        }
      }

      const target = users.find((u) => u.id === id);
      if (!target) return null;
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
    [users, appendAudit, showToast],
  );

  const toggleUserActive = useCallback(
    async (id: number) => {
      const target = users.find((u) => u.id === id);
      const nextStatus = target?.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";

      if (!USE_MOCK_API) {
        try {
          const updated = await toggleUserStatusApi(id, nextStatus);
          setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
          showToast(
            nextStatus === "INACTIVE" ? "계정을 비활성화했어요." : "계정을 활성화했어요.",
            { type: nextStatus === "INACTIVE" ? "warning" : "success" },
          );
        } catch (err) {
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
        nextStatus === "INACTIVE" ? "계정을 비활성화했어요." : "계정을 활성화했어요.",
        { type: nextStatus === "INACTIVE" ? "warning" : "success" },
      );
    },
    [users, appendAudit, showToast],
  );

  const addSchedule = useCallback(
    async (name: string, baseDate: string) => {
      if (!USE_MOCK_API) {
        try {
          const created = await createScheduleApi({ name, baseDate });
          setSchedules((prev) => [...prev, created]);
          showToast("입시 일정을 등록했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "입시 일정 등록에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setSchedules((prev) => [...prev, { id: Date.now(), name, baseDate }]);
      appendAudit("입시 일정 등록", `${name} (${baseDate})`);
      showToast("입시 일정을 등록했어요.", { type: "success" });
      return true;
    },
    [appendAudit, showToast],
  );

  const updateSchedule = useCallback(
    async (id: number, name: string, baseDate: string) => {
      if (!USE_MOCK_API) {
        try {
          const updated = await updateScheduleApi(id, { name, baseDate });
          setSchedules((prev) => prev.map((s) => (s.id === id ? updated : s)));
          showToast("입시 일정을 수정했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "입시 일정 수정에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, name, baseDate } : s)));
      appendAudit("입시 일정 수정", `${name} (${baseDate})`);
      showToast("입시 일정을 수정했어요.", { type: "success" });
      return true;
    },
    [appendAudit, showToast],
  );

  const deleteSchedule = useCallback(
    async (id: number) => {
      if (!USE_MOCK_API) {
        try {
          await deleteScheduleApi(id);
          setSchedules((prev) => prev.filter((s) => s.id !== id));
          showToast("입시 일정을 삭제했어요.", { type: "success" });
          return { ok: true };
        } catch (err) {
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
      showToast("입시 일정을 삭제했어요.", { type: "success" });
      return { ok: true };
    },
    [triggers, schedules, appendAudit, showToast],
  );

  const updatePolicy = useCallback(
    async (next: SystemPolicy) => {
      if (!USE_MOCK_API) {
        try {
          const saved = await updatePolicyApi(next);
          setPolicy(saved);
          showToast("운영 정책을 저장했어요.", { type: "success" });
          return true;
        } catch (err) {
          showToast(extractErrorMessage(err, "운영 정책 저장에 실패했습니다."), { type: "error" });
          return false;
        }
      }

      setPolicy(next);
      appendAudit(
        "운영 정책 저장",
        `상한 $${next.costLimitUsd.toFixed(2)} · 월 $${next.monthlyBudgetUsd.toFixed(2)}`,
      );
      showToast("운영 정책을 저장했어요.", { type: "success" });
      return true;
    },
    [appendAudit, showToast],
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
      triggers,
      publications,
      notifications: scopedNotifications,
      policy,
      audits,
      dismissToast,
      showToast,
      login,
      quickLoginAsRole,
      requestPasswordReset,
      changePassword,
      logout,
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
      triggers,
      publications,
      scopedNotifications,
      policy,
      audits,
      dismissToast,
      showToast,
      login,
      quickLoginAsRole,
      requestPasswordReset,
      changePassword,
      logout,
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
