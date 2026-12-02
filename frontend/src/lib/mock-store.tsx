"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import {
  CNSU_DEPARTMENTS,
  type AdmissionSchedule,
  type AuditLogItem,
  type AutoTrigger,
  type ContentRequestItem,
  type NotificationItem,
  type PipelineStep,
  type ProposalVariant,
  type PublicationRecord,
  type RejectReasonCode,
  type RequestDocument,
  type RequestPhoto,
  type RequestStatus,
  type StepState,
  type SubtitleCue,
  type SubtitleStyleCode,
  type SystemPolicy,
  type UserRole,
  type UserSummary,
  type VideoDurationSec,
} from "@/types/domain";

export interface ToastMessage {
  id: number;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const THUMB_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#1F4252"];

function makeSteps(activeIdx: number, failedAt?: number): StepState[] {
  const keys: PipelineStep[] = ["SCRIPT", "TTS", "CLIPS", "SUBTITLE", "COMPOSE"];
  const previews: Record<PipelineStep, string> = {
    SCRIPT: "4개 장면 대본 및 영문 화면 프롬프트 생성 완료",
    TTS: "서연(밝은 톤) 한국어 나레이션 합성 완료 · 19.4초",
    CLIPS: "Kling 3.0 Image-to-Video 클립 생성 및 스토리지 이관 완료",
    SUBTITLE: "음성 길이 기반 SRT · WebVTT 자동 정렬 완료 (±0.15초)",
    COMPOSE: "16:9 1080p MP4 · 자막 · AI 표기 워터마크 최종 합성 완료",
  };
  return keys.map((step, i) => {
    if (failedAt === i) {
      return {
        step,
        status: "FAILED",
        attempts: 2,
        costUsd: step === "CLIPS" ? 0.84 : 0,
        log: `${step} 단계 1회 자동 재시도 후 타임아웃 발생`,
        error: "외부 API 응답 지연(Timeout). 관리자 재시도가 필요합니다.",
      };
    }
    if (i < activeIdx) {
      return {
        step,
        status: "DONE",
        attempts: 1,
        costUsd: step === "CLIPS" ? 1.68 : step === "SCRIPT" ? 0.003 : 0,
        durationSec: step === "CLIPS" ? 48 : 4,
        log: `${step} 완료`,
        previewText: previews[step],
      };
    }
    if (i === activeIdx) {
      return {
        step,
        status: "RUNNING",
        attempts: 1,
        costUsd: 0,
        log: `${step} 실행 중…`,
        previewText: step === "CLIPS" ? "씬 2/4 렌더링 진행 중 · 약 35초 남음" : undefined,
      };
    }
    return { step, status: "PENDING", attempts: 0, costUsd: 0, log: "대기 중" };
  });
}

export function buildDefaultProposals(title: string, purpose: string): ProposalVariant[] {
  return [
    {
      id: "prop-a",
      code: "A",
      name: "공식 · 신뢰형",
      tone: "명확하고 차분한 입시 안내",
      scenes: [
        {
          sceneNo: 1,
          label: "캠퍼스 전경",
          bg: "#1B365D",
          narrationKo: `충청남도가 설립한 공립대학, 충남도립대학교 ${
            title.trim().endsWith("안내") ? `${title.trim()}입니다.` : `${title.trim()} 안내입니다.`
          }`,
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "장학 · 실습 현장",
          bg: "#264653",
          narrationKo: purpose.slice(0, 42) || "전국 최초 전액장학금과 실무 중심 교육을 지원합니다.",
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "원서접수 엔딩",
          bg: "#0F3D75",
          narrationKo: "2027학년도 신입생 모집, 지금 입학처에서 확인하세요.",
          photoId: null,
        },
      ],
    },
    {
      id: "prop-b",
      code: "B",
      name: "핵심 혜택 · 임팩트",
      tone: "첫 3초 시선 집중 숏폼",
      scenes: [
        {
          sceneNo: 1,
          label: "등록금 0원 타이포",
          bg: "#14532D",
          narrationKo: "등록금 걱정 없는 공립대학, 충남도립대학교를 아시나요?",
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "실습 · 취업 성과",
          bg: "#1E3A5F",
          narrationKo: "현장 중심 실습과 공직 진출 지원으로 취업까지 한 번에!",
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "지원 마감 안내",
          bg: "#0F3D75",
          narrationKo: `${title}, 지금 바로 도전해 보세요.`,
          photoId: null,
        },
      ],
    },
    {
      id: "prop-c",
      code: "C",
      name: "캠퍼스 감성 · 스토리",
      tone: "따뜻한 대학 일상 톤",
      scenes: [
        {
          sceneNo: 1,
          label: "칠갑산 등교길",
          bg: "#4A3F35",
          narrationKo: "계절이 아름다운 칠갑산 자락, 나의 스무 살이 열리는 곳.",
          photoId: null,
        },
        {
          sceneNo: 2,
          label: "학생 캠퍼스 일상",
          bg: "#374151",
          narrationKo: "전액장학금과 신축 기숙사 속에서 꿈에만 집중하는 하루.",
          photoId: null,
        },
        {
          sceneNo: 3,
          label: "충남도립대 시그니처",
          bg: "#0F3D75",
          narrationKo: "당신의 빛나는 내일, 충남도립대학교에서 함께해요.",
          photoId: null,
        },
      ],
    },
  ];
}

function defaultCues(title: string, withV1Typo = false): SubtitleCue[] {
  return [
    {
      index: 0,
      startSec: 0,
      endSec: 5,
      sceneLabel: "장면 1 · 캠퍼스 전경",
      text: "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교!",
    },
    {
      index: 1,
      startSec: 5,
      endSec: 10,
      sceneLabel: "장면 2 · 실습 · 캠퍼스",
      text: "현장 중심 실무 교육으로 취업과 공직 진출까지 한 번에.",
    },
    {
      index: 2,
      startSec: 10,
      endSec: 15,
      sceneLabel: "장면 3 · 핵심 안내",
      text: withV1Typo
        ? `${title} — 9월 9일부터 원서접수가 시작됩니다.`
        : `${title} — 9월 8일부터 원서접수가 시작됩니다.`,
    },
    {
      index: 3,
      startSec: 15,
      endSec: 20,
      sceneLabel: "장면 4 · 로고 엔딩",
      text: "등록금 걱정 없이 당신의 빛나는 내일을 시작하세요.",
    },
  ];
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
  },
];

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
        "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 2027 수시 1차 원서접수가 9월 8일 시작됩니다.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-10",
      status: "REVIEW_PENDING",
      currentVersion: 2,
      totalCostUsd: 1.69,
      thumbColor: "#1B365D",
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
        { id: "p-1", name: "캠퍼스_가을.jpg", color: "#1B365D", role: "I2V_REF" },
        { id: "p-2", name: "신축_기숙사.jpg", color: "#2B3A4A", role: "ENDING_CARD" },
      ],
      proposals: buildDefaultProposals("2027 수시 1차 전액장학금 안내", "전액장학금과 기숙사 혜택"),
      selectedProposalId: "prop-a",
      steps: makeSteps(5),
      cuesV1: defaultCues("2027 수시 1차 전액장학금 안내", true),
      cuesV2: defaultCues("2027 수시 1차 전액장학금 안내", false),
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
        "충청남도가 운영하는 공립대학의 힘! 자치행정학과에서 공직의 꿈을 이루세요.",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-12",
      status: "GENERATING",
      currentVersion: 1,
      totalCostUsd: 1.68,
      thumbColor: "#1E4337",
      createdAt: "2026-12-02 22:10",
      updatedAt: "2026-12-03 00:05",
      documents: [],
      photos: [{ id: "p-3", name: "자치행정_강의실.jpg", color: "#1E4337", role: "I2V_REF" }],
      proposals: buildDefaultProposals("자치행정학과 공직진출 합격 수기", "공직 진출 프로그램"),
      selectedProposalId: "prop-b",
      steps: makeSteps(2),
      cuesV1: defaultCues("자치행정학과 공직진출 합격 수기"),
      cuesV2: defaultCues("자치행정학과 공직진출 합격 수기"),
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
        "실무 중심 코딩과 AI 프로젝트! 충남도립대학교 컴퓨터공학과에서 현장형 개발자로 성장하세요.",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "highlight_yellow",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-11",
      status: "REJECTED",
      currentVersion: 1,
      totalCostUsd: 1.26,
      thumbColor: "#3A2D42",
      createdAt: "2026-12-01 15:00",
      updatedAt: "2026-12-02 10:30",
      documents: [],
      photos: [{ id: "p-4", name: "AI_실습실.jpg", color: "#3A2D42", role: "I2V_REF" }],
      proposals: buildDefaultProposals("컴퓨터공학과 AI 실습실 투어", "실습실과 면접 전형"),
      selectedProposalId: "prop-a",
      steps: makeSteps(5),
      cuesV1: defaultCues("컴퓨터공학과 AI 실습실 투어"),
      cuesV2: defaultCues("컴퓨터공학과 AI 실습실 투어"),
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
      scriptText: "열정으로 평가받는 기회, 충남도립대 호텔조리제빵학과!",
      ttsVoice: "ko_female_anchor",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-14",
      status: "FAILED",
      currentVersion: 1,
      totalCostUsd: 0.84,
      thumbColor: "#4A3F35",
      createdAt: "2026-12-02 09:00",
      updatedAt: "2026-12-02 09:45",
      documents: [],
      photos: [],
      proposals: buildDefaultProposals("호텔조리제빵학과 면접 80% 안내", "면접 80% 전형"),
      selectedProposalId: "prop-c",
      steps: makeSteps(2, 2),
      cuesV1: defaultCues("호텔조리제빵학과 면접 80% 안내"),
      cuesV2: defaultCues("호텔조리제빵학과 면접 80% 안내"),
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
      scriptText: "경찰의 꿈을 현실로, 충남도립대학교 경찰행정학과!",
      ttsVoice: "ko_male_trust",
      subtitleStyle: "navy_bar",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-13",
      status: "PROPOSAL_READY",
      currentVersion: 1,
      totalCostUsd: 0.03,
      thumbColor: "#1E3A5F",
      createdAt: "2026-12-02 20:00",
      updatedAt: "2026-12-02 20:02",
      documents: [],
      photos: [{ id: "p-5", name: "경찰행정_모의법정.jpg", color: "#1E3A5F", role: "I2V_REF" }],
      proposals: buildDefaultProposals("경찰행정학과 합격 로드맵", "경찰 공직 특화"),
      selectedProposalId: null,
      steps: makeSteps(0),
      cuesV1: defaultCues("경찰행정학과 합격 로드맵"),
      cuesV2: defaultCues("경찰행정학과 합격 로드맵"),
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
      scriptText: "쾌적한 신축 기숙사와 장학 혜택이 함께하는 충남도립대학교!",
      ttsVoice: "ko_female_bright",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: "2026-12-09",
      status: "PUBLISH_PENDING",
      currentVersion: 1,
      totalCostUsd: 1.68,
      thumbColor: "#2B3A4A",
      createdAt: "2026-12-01 11:00",
      updatedAt: "2026-12-02 13:15",
      documents: [],
      photos: [],
      proposals: buildDefaultProposals("칠갑산 캠퍼스·신축 기숙사 소개", "기숙사 안내"),
      selectedProposalId: "prop-c",
      steps: makeSteps(5),
      cuesV1: defaultCues("칠갑산 캠퍼스·신축 기숙사 소개"),
      cuesV2: defaultCues("칠갑산 캠퍼스·신축 기숙사 소개"),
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

  // Fill up to 24 realistic items for 10/20/50 pagination demo
  const statuses: RequestStatus[] = [
    "PUBLISHED",
    "REVIEW_PENDING",
    "PUBLISH_PENDING",
    "DRAFT",
    "QUEUED",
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
    const title = `2027 ${dept} ${topics[i % topics.length]}`;
    const doneSteps = status === "QUEUED" || status === "DRAFT" ? 0 : 5;
    return {
      id,
      title,
      dept,
      requesterName: i % 2 === 0 ? "박서윤" : "김진욱",
      requesterId: i % 2 === 0 ? 2 : 1,
      purpose: `${dept} 수험생 대상 핵심 강점 홍보`,
      durationSec,
      scriptMode: "AI",
      scriptText: `${title} — 충남도립대학교에서 미래를 준비하세요.`,
      ttsVoice: i % 2 === 0 ? "ko_female_bright" : "ko_male_trust",
      subtitleStyle: "clean_white",
      showAiWatermark: true,
      desiredPublishDate: `2026-12-${String(10 + (i % 15)).padStart(2, "0")}`,
      status,
      currentVersion: 1,
      totalCostUsd: status === "DRAFT" || status === "CANCELED" ? 0 : +(durationSec * 0.084).toFixed(2),
      thumbColor: THUMB_COLORS[i % THUMB_COLORS.length],
      createdAt: `2026-11-${String(28 - (i % 12)).padStart(2, "0")} 14:00`,
      updatedAt: `2026-12-01 10:${String(10 + i).padStart(2, "0")}`,
      documents: [],
      photos: [],
      proposals: buildDefaultProposals(title, `${dept} 홍보`),
      selectedProposalId: status === "DRAFT" ? null : "prop-a",
      steps: makeSteps(doneSteps),
      cuesV1: defaultCues(title),
      cuesV2: defaultCues(title),
      reviews: [],
    };
  });

  return [...featured, ...extras];
}

const INITIAL_PUBLICATIONS: PublicationRecord[] = Array.from({ length: 12 }, (_, i) => ({
  id: 300 - i,
  requestId: 118 - i,
  requestTitle: `2027 ${CNSU_DEPARTMENTS[(i + 1) % CNSU_DEPARTMENTS.length]} 홍보영상`,
  dept: CNSU_DEPARTMENTS[(i + 1) % CNSU_DEPARTMENTS.length],
  channel: "HOMEPAGE",
  mode: i < 2 ? "SCHEDULED" : "IMMEDIATE",
  scheduledAt: i < 2 ? `2026-12-${12 + i} 09:00` : null,
  publishedAt: i < 2 ? null : `2026-12-0${Math.max(1, 3 - (i % 3))} 15:20`,
  status: i < 2 ? "SCHEDULED" : i === 8 ? "CANCELED" : "PUBLISHED",
  externalUrl: i === 8 ? null : `https://ipsi.cnsu.ac.kr/shorts/v/${300 - i}`,
}));

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 1,
    message: "‘2027 수시 1차 전액장학금 안내’ 검수가 대기 중이에요.",
    targetUrl: "/requests/124/review",
    createdAt: "10분 전",
    read: false,
  },
  {
    id: 2,
    message: "‘호텔조리제빵학과 면접 80% 안내’ 클립 단계에서 실패했어요.",
    targetUrl: "/requests/121/progress",
    createdAt: "1시간 전",
    read: false,
  },
  {
    id: 3,
    message: "‘컴퓨터공학과 AI 실습실 투어’ 수정 요청이 도착했어요.",
    targetUrl: "/requests/122/edit",
    createdAt: "어제",
    read: true,
  },
];

const INITIAL_POLICY: SystemPolicy = {
  costLimitUsd: 10,
  monthlyBudgetUsd: 150,
  aiWatermarkEnabled: true,
  aiWatermarkText: "본 영상은 AI 기술을 활용하여 제작되었습니다",
};

const INITIAL_AUDITS: AuditLogItem[] = [
  { id: 1, actor: "김진욱", action: "요청당 비용 상한 변경 ($10.00)", target: "운영 정책", createdAt: "2026-12-02 18:00" },
  { id: 2, actor: "김진욱", action: "자동 트리거 활성화", target: "수시 1차 D-7 안내", createdAt: "2026-12-02 16:30" },
  { id: 3, actor: "김진욱", action: "입시 일정 등록", target: "2027 수시 1차 원서접수", createdAt: "2026-12-01 11:20" },
];

interface AppStoreValue {
  currentUser: UserSummary | null;
  users: UserSummary[];
  requests: ContentRequestItem[];
  schedules: AdmissionSchedule[];
  triggers: AutoTrigger[];
  publications: PublicationRecord[];
  notifications: NotificationItem[];
  policy: SystemPolicy;
  audits: AuditLogItem[];
  toast: ToastMessage | null;
  dismissToast: () => void;
  showToast: (message: string, undo?: { label: string; onUndo: () => void }) => void;

  // Auth
  login: (email: string, password: string) => { ok: boolean; error?: string; locked?: boolean };
  quickLoginAsRole: (role: UserRole) => void;
  logout: () => void;

  // Requests (S03, S04, S05, S06)
  createOrUpdateRequest: (input: {
    id?: number;
    title: string;
    dept: string;
    purpose: string;
    durationSec: VideoDurationSec;
    scriptMode: "AI" | "MANUAL";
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
  }) => ContentRequestItem;
  deleteRequestsBulk: (ids: number[]) => void;
  cancelRequest: (id: number) => void;
  advanceRequestStep: (id: number) => void;
  retryFailedJob: (id: number) => void;
  updateSubtitlesLightweight: (id: number, cues: SubtitleCue[]) => void;
  submitReview: (
    id: number,
    decision: "APPROVED" | "REJECTED",
    reasonCode?: RejectReasonCode,
    comment?: string,
  ) => void;
  requestPartialRegen: (id: number, target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE", comment: string) => void;

  // Triggers (S04)
  toggleTrigger: (id: number) => void;
  addTrigger: (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => void;
  deleteTrigger: (id: number) => void;

  // Publications (S07)
  publishRequest: (requestId: number, mode: "IMMEDIATE" | "SCHEDULED", scheduledAt: string | null) => void;
  cancelPublication: (pubId: number) => void;

  // Notifications
  markNotificationRead: (id: number) => void;
  markAllNotificationsRead: () => void;

  // Admin (S08)
  addUser: (u: { name: string; dept: string; email: string; role: UserRole }) => void;
  unlockUser: (id: number) => void;
  resetUserPassword: (id: number) => void;
  toggleUserActive: (id: number) => void;
  addSchedule: (name: string, baseDate: string) => void;
  deleteSchedule: (id: number) => void;
  updatePolicy: (next: SystemPolicy) => void;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<UserSummary[]>(INITIAL_USERS);
  const [currentUser, setCurrentUser] = useState<UserSummary | null>(INITIAL_USERS[0]);
  const [requests, setRequests] = useState<ContentRequestItem[]>(createInitialRequests);
  const [schedules, setSchedules] = useState<AdmissionSchedule[]>(INITIAL_SCHEDULES);
  const [triggers, setTriggers] = useState<AutoTrigger[]>(INITIAL_TRIGGERS);
  const [publications, setPublications] = useState<PublicationRecord[]>(INITIAL_PUBLICATIONS);
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [policy, setPolicy] = useState<SystemPolicy>(INITIAL_POLICY);
  const [audits, setAudits] = useState<AuditLogItem[]>(INITIAL_AUDITS);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((message: string, undo?: { label: string; onUndo: () => void }) => {
    const id = Date.now();
    setToast({ id, message, undoLabel: undo?.label, onUndo: undo?.onUndo });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 5000);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const appendAudit = useCallback(
    (action: string, target: string) => {
      setAudits((prev) => [
        {
          id: Date.now(),
          actor: currentUser?.name ?? "시스템",
          action,
          target,
          createdAt: "방금",
        },
        ...prev,
      ]);
    },
    [currentUser],
  );

  const login = useCallback(
    (email: string, password: string) => {
      const found = users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      if (!found) {
        return { ok: false, error: "등록되지 않은 계정입니다." };
      }
      if (found.status === "LOCKED") {
        return {
          ok: false,
          locked: true,
          error: "5회 실패로 잠긴 계정입니다. 관리자에게 잠금 해제를 요청해 주세요.",
        };
      }
      if (found.status === "INACTIVE") {
        return { ok: false, error: "비활성화된 계정입니다." };
      }
      // Demo password check: "fail" triggers failed attempt simulation; any other >= 4 chars succeeds
      if (password === "fail" || password.length < 4) {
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

      setUsers((prev) =>
        prev.map((u) => (u.id === found.id ? { ...u, failedLoginCount: 0, lastLoginAt: "방금" } : u)),
      );
      setCurrentUser({ ...found, failedLoginCount: 0 });
      return { ok: true };
    },
    [users],
  );

  const quickLoginAsRole = useCallback(
    (role: UserRole) => {
      const target = users.find((u) => u.role === role && u.status === "ACTIVE") ?? users[0];
      setCurrentUser(target);
      showToast(`${target.name} (${role === "ADMIN" ? "관리자" : role === "REVIEWER" ? "검수자" : "요청자"}) 권한으로 전환했어요.`);
    },
    [users, showToast],
  );

  const logout = useCallback(() => {
    setCurrentUser(null);
  }, []);

  const createOrUpdateRequest: AppStoreValue["createOrUpdateRequest"] = useCallback(
    (input) => {
      const estCost =
        input.status === "DRAFT"
          ? 0
          : input.status === "PROPOSAL_READY"
            ? 0.03
            : +(input.durationSec * 0.084 + 0.03).toFixed(2);
      const selectedProp = input.proposals.find((p) => p.id === input.selectedProposalId);
      const scriptFromProp = selectedProp
        ? selectedProp.scenes.map((s) => s.narrationKo).join(" ")
        : input.scriptText;

      if (input.id) {
        let updatedItem: ContentRequestItem | null = null;
        setRequests((prev) =>
          prev.map((r) => {
            if (r.id !== input.id) return r;
            updatedItem = {
              ...r,
              ...input,
              scriptText: scriptFromProp || r.scriptText,
              currentVersion: input.status === "GENERATING" ? r.currentVersion + 1 : r.currentVersion,
              totalCostUsd: +(r.totalCostUsd + (input.status === "GENERATING" ? estCost : 0)).toFixed(2),
              steps: input.status === "GENERATING" ? makeSteps(0) : r.steps,
              updatedAt: "방금",
            };
            return updatedItem;
          }),
        );
        return updatedItem ?? requests[0];
      }

      const nextId = Math.max(100, ...requests.map((r) => r.id)) + 1;
      const item: ContentRequestItem = {
        id: nextId,
        title: input.title || "제목 없는 입시 홍보영상",
        dept: input.dept || currentUser?.dept || "입학홍보처",
        requesterName: currentUser?.name ?? "김진욱",
        requesterId: currentUser?.id ?? 1,
        purpose: input.purpose,
        durationSec: input.durationSec,
        scriptMode: input.scriptMode,
        scriptText: scriptFromProp,
        ttsVoice: input.ttsVoice,
        subtitleStyle: input.subtitleStyle,
        showAiWatermark: input.showAiWatermark,
        desiredPublishDate: input.desiredPublishDate || "2026-12-18",
        status: input.status,
        currentVersion: 1,
        totalCostUsd: estCost,
        thumbColor: THUMB_COLORS[nextId % THUMB_COLORS.length],
        createdAt: "방금",
        updatedAt: "방금",
        documents: input.documents,
        photos: input.photos,
        proposals: input.proposals,
        selectedProposalId: input.selectedProposalId,
        steps: input.status === "GENERATING" || input.status === "QUEUED" ? makeSteps(0) : makeSteps(0),
        cuesV1: defaultCues(input.title),
        cuesV2: defaultCues(input.title),
        reviews: [],
      };
      setRequests((prev) => [item, ...prev]);
      return item;
    },
    [currentUser, requests],
  );

  const deleteRequestsBulk = useCallback(
    (ids: number[]) => {
      const backup = requests;
      setRequests((prev) => prev.filter((r) => !ids.includes(r.id)));
      showToast(`${ids.length}건을 삭제했어요.`, {
        label: "되돌리기",
        onUndo: () => {
          setRequests(backup);
          dismissToast();
        },
      });
    },
    [requests, showToast, dismissToast],
  );

  const cancelRequest = useCallback(
    (id: number) => {
      const prevRequests = requests;
      setRequests((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: "CANCELED", updatedAt: "방금" } : r)),
      );
      showToast("요청을 취소했어요.", {
        label: "되돌리기",
        onUndo: () => {
          setRequests(prevRequests);
          dismissToast();
        },
      });
    },
    [requests, showToast, dismissToast],
  );

  const advanceRequestStep = useCallback(
    (id: number) => {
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
              steps: makeSteps(5),
              updatedAt: "방금",
            };
          }
          return {
            ...r,
            status: "GENERATING",
            steps: makeSteps(nextIdx),
            updatedAt: "방금",
          };
        }),
      );
    },
    [],
  );

  const retryFailedJob = useCallback(
    (id: number) => {
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, status: "GENERATING", steps: makeSteps(2), updatedAt: "방금" } : r,
        ),
      );
      showToast("실패한 단계를 다시 시작했어요.");
    },
    [showToast],
  );

  const updateSubtitlesLightweight = useCallback(
    (id: number, cues: SubtitleCue[]) => {
      setRequests((prev) =>
        prev.map((r) =>
          r.id === id ? { ...r, cuesV2: cues, updatedAt: "방금" } : r,
        ),
      );
      showToast("자막만 다시 입혔어요. (추가 비용 $0)");
    },
    [showToast],
  );

  const submitReview = useCallback(
    (
      id: number,
      decision: "APPROVED" | "REJECTED",
      reasonCode?: RejectReasonCode,
      comment = "",
    ) => {
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const nextStatus: RequestStatus = decision === "APPROVED" ? "PUBLISH_PENDING" : "REJECTED";
          return {
            ...r,
            status: nextStatus,
            updatedAt: "방금",
            reviews: [
              {
                id: `rev-${Date.now()}`,
                version: r.currentVersion,
                reviewerName: currentUser?.name ?? "검수자",
                decision,
                reasonCode,
                comment: comment || (decision === "APPROVED" ? "검수 승인 완료" : "수정 요청"),
                createdAt: "방금",
              },
              ...r.reviews,
            ],
          };
        }),
      );
      showToast(
        decision === "APPROVED"
          ? "승인 완료! 배포 대기 목록으로 넘어갔어요."
          : "수정 요청을 보냈어요. 요청자가 수정 후 다시 제출합니다.",
      );
    },
    [currentUser, showToast],
  );

  const requestPartialRegen = useCallback(
    (id: number, target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE", comment: string) => {
      const startMap: Record<typeof target, number> = {
        SCRIPT: 0,
        TTS: 1,
        CLIPS: 2,
        SUBTITLE: 3,
      };
      const addCost = target === "SCRIPT" || target === "CLIPS" ? 1.68 : target === "TTS" ? 0.01 : 0;
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          return {
            ...r,
            status: "GENERATING",
            currentVersion: r.currentVersion + 1,
            totalCostUsd: +(r.totalCostUsd + addCost).toFixed(2),
            steps: makeSteps(startMap[target]),
            updatedAt: "방금",
            reviews: [
              {
                id: `rev-${Date.now()}`,
                version: r.currentVersion,
                reviewerName: currentUser?.name ?? "검수자",
                decision: "PARTIAL_REGEN",
                comment: `[${target} 재생성] ${comment || "부분 재생성 요청"}`,
                createdAt: "방금",
              },
              ...r.reviews,
            ],
          };
        }),
      );
      showToast(`${target} 단계부터 다시 만들고 있어요.`);
    },
    [currentUser, showToast],
  );

  const toggleTrigger = useCallback(
    (id: number) => {
      setTriggers((prev) => prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t)));
      showToast("자동 생성 규칙 상태를 변경했어요.");
    },
    [showToast],
  );

  const addTrigger = useCallback(
    (t: Omit<AutoTrigger, "id" | "lastTriggeredAt">) => {
      setTriggers((prev) => [{ ...t, id: Date.now(), lastTriggeredAt: null }, ...prev]);
      appendAudit("자동 트리거 등록", t.name);
      showToast("자동 생성 규칙을 추가했어요.");
    },
    [appendAudit, showToast],
  );

  const deleteTrigger = useCallback(
    (id: number) => {
      const backup = triggers;
      setTriggers((prev) => prev.filter((t) => t.id !== id));
      showToast("자동 생성 규칙을 삭제했어요.", {
        label: "되돌리기",
        onUndo: () => {
          setTriggers(backup);
          dismissToast();
        },
      });
    },
    [triggers, showToast, dismissToast],
  );

  const publishRequest = useCallback(
    (requestId: number, mode: "IMMEDIATE" | "SCHEDULED", scheduledAt: string | null) => {
      const req = requests.find((r) => r.id === requestId);
      if (!req) return;
      const pubId = Math.max(300, ...publications.map((p) => p.id)) + 1;
      const nextPub: PublicationRecord = {
        id: pubId,
        requestId,
        requestTitle: req.title,
        dept: req.dept,
        channel: "HOMEPAGE",
        mode,
        scheduledAt: mode === "SCHEDULED" ? scheduledAt : null,
        publishedAt: mode === "IMMEDIATE" ? "방금" : null,
        status: mode === "IMMEDIATE" ? "PUBLISHED" : "SCHEDULED",
        externalUrl: `https://ipsi.cnsu.ac.kr/shorts/v/${pubId}`,
      };
      setPublications((prev) => [nextPub, ...prev]);
      if (mode === "IMMEDIATE") {
        setRequests((prev) =>
          prev.map((r) => (r.id === requestId ? { ...r, status: "PUBLISHED", updatedAt: "방금" } : r)),
        );
      }
      showToast(mode === "IMMEDIATE" ? "홈페이지 게시용 URL을 발행했어요." : "예약 배포를 등록했어요.");
    },
    [requests, publications, showToast],
  );

  const cancelPublication = useCallback(
    (pubId: number) => {
      const backup = publications;
      setPublications((prev) =>
        prev.map((p) => (p.id === pubId ? { ...p, status: "CANCELED" } : p)),
      );
      showToast("예약 배포를 취소했어요.", {
        label: "되돌리기",
        onUndo: () => {
          setPublications(backup);
          dismissToast();
        },
      });
    },
    [publications, showToast, dismissToast],
  );

  const markNotificationRead = useCallback((id: number) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const addUser = useCallback(
    (u: { name: string; dept: string; email: string; role: UserRole }) => {
      setUsers((prev) => [
        ...prev,
        { ...u, id: Date.now(), status: "ACTIVE", failedLoginCount: 0, lastLoginAt: "-" },
      ]);
      appendAudit("사용자 추가", `${u.name} (${u.email})`);
      showToast("사용자를 추가했어요.");
    },
    [appendAudit, showToast],
  );

  const unlockUser = useCallback(
    (id: number) => {
      const target = users.find((u) => u.id === id);
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: "ACTIVE", failedLoginCount: 0 } : u)),
      );
      appendAudit("계정 잠금 해제", target?.email ?? String(id));
      showToast("계정 잠금을 해제했어요.");
    },
    [users, appendAudit, showToast],
  );

  const resetUserPassword = useCallback(
    (id: number) => {
      const target = users.find((u) => u.id === id);
      appendAudit("임시 비밀번호 발급", target?.email ?? String(id));
      showToast(`${target?.name ?? "사용자"} 계정의 임시 비밀번호를 발급했어요.`);
    },
    [users, appendAudit, showToast],
  );

  const toggleUserActive = useCallback(
    (id: number) => {
      setUsers((prev) =>
        prev.map((u) =>
          u.id === id
            ? { ...u, status: u.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }
            : u,
        ),
      );
      showToast("계정 상태를 변경했어요.");
    },
    [showToast],
  );

  const addSchedule = useCallback(
    (name: string, baseDate: string) => {
      setSchedules((prev) => [...prev, { id: Date.now(), name, baseDate }]);
      appendAudit("입시 일정 등록", `${name} (${baseDate})`);
      showToast("입시 일정을 등록했어요.");
    },
    [appendAudit, showToast],
  );

  const deleteSchedule = useCallback(
    (id: number) => {
      const linked = triggers.filter((t) => t.scheduleId === id && t.active).length;
      if (linked > 0) {
        showToast(`활성 자동 규칙 ${linked}건이 연결되어 있어 먼저 비활성화해 주세요.`);
        return;
      }
      setSchedules((prev) => prev.filter((s) => s.id !== id));
      appendAudit("입시 일정 삭제", String(id));
      showToast("입시 일정을 삭제했어요.");
    },
    [triggers, appendAudit, showToast],
  );

  const updatePolicy = useCallback(
    (next: SystemPolicy) => {
      setPolicy(next);
      appendAudit("운영 정책 저장", `상한 $${next.costLimitUsd}`);
      showToast("운영 정책을 저장했어요.");
    },
    [appendAudit, showToast],
  );

  const value = useMemo<AppStoreValue>(
    () => ({
      currentUser,
      users,
      requests,
      schedules,
      triggers,
      publications,
      notifications,
      policy,
      audits,
      toast,
      dismissToast,
      showToast,
      login,
      quickLoginAsRole,
      logout,
      createOrUpdateRequest,
      deleteRequestsBulk,
      cancelRequest,
      advanceRequestStep,
      retryFailedJob,
      updateSubtitlesLightweight,
      submitReview,
      requestPartialRegen,
      toggleTrigger,
      addTrigger,
      deleteTrigger,
      publishRequest,
      cancelPublication,
      markNotificationRead,
      markAllNotificationsRead,
      addUser,
      unlockUser,
      resetUserPassword,
      toggleUserActive,
      addSchedule,
      deleteSchedule,
      updatePolicy,
    }),
    [
      currentUser,
      users,
      requests,
      schedules,
      triggers,
      publications,
      notifications,
      policy,
      audits,
      toast,
      dismissToast,
      showToast,
      login,
      quickLoginAsRole,
      logout,
      createOrUpdateRequest,
      deleteRequestsBulk,
      cancelRequest,
      advanceRequestStep,
      retryFailedJob,
      updateSubtitlesLightweight,
      submitReview,
      requestPartialRegen,
      toggleTrigger,
      addTrigger,
      deleteTrigger,
      publishRequest,
      cancelPublication,
      markNotificationRead,
      markAllNotificationsRead,
      addUser,
      unlockUser,
      resetUserPassword,
      toggleUserActive,
      addSchedule,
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
