"use client";

/**
 * [화면 S01] 로그인 페이지 (`LoginPage`)
 *
 * - 충남도립대학교 입시 홍보영상 자동 제작 포털의 인증 진입 화면이다.
 * - 연결 스토어/유틸:
 *   - `useAppStore`: `hydrated`, `currentUser`, `login`, `quickLoginAsRole`, `requestPasswordReset`
 *   - `audio-preview`: 홍보영상 예시 모달의 한국어 음성(TTS) 미리듣기 재생·중지
 *   - `sanitizeInternalPath`: `?next=` 리다이렉트 경로 검증
 * - 주요 UX · 보안 규칙:
 *   - 오픈 리다이렉트(외부 도메인 이동) 및 `/login` 무한 리다이렉트를 `getSafeNextPath()`로 차단한다.
 *   - 이미 로그인된 세션이 복원되면 요청된 `next` 경로(또는 `/`)로 즉시 `router.replace` 한다.
 *   - 비밀번호 입력란에서 CapsLock 활성 상태를 실시간 감지해 오타로 인한 5회 잠금을 예방한다.
 *   - 비밀번호 초기화 요청은 교내 도메인(`@cnsu.ac.kr`) 형식만 허용하며, `submittingRef`로 중복 제출을 막는다.
 *   - `IS_DEMO_MODE`가 켜진 로컬 개발 환경에서만 역할별(요청자/검수자/관리자) 빠른 로그인 패널이 노출된다.
 */

import { AlertTriangle, ExternalLink, Eye, EyeOff, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { IS_DEMO_MODE, PORTAL_META, sanitizeInternalPath } from "@/lib/config";
import { useAppActions, useAuthPolicy } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import type { UserRole } from "@/types/domain";

// ============================================================================
// 1. 홍보영상 미리보기 예시 컷 데이터 & 안전한 리다이렉트 경로 파싱
// ============================================================================

/** 로그인 전 포털 결과물을 직관적으로 체험할 수 있도록 제공하는 5초 × 4장면 샘플 컷 구성 */
const SAMPLE_PREVIEW_CUTS = [
  {
    cutNo: 1,
    range: "00:00 ~ 00:05",
    image: "/samples/campus/campus-autumn.jpg",
    subtitle: "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교!",
  },
  {
    cutNo: 2,
    range: "00:05 ~ 00:10",
    image: "/samples/campus/dormitory.jpg",
    subtitle: "쾌적한 신축 학생생활관과 체계적인 통학 지원까지 든든하게.",
  },
  {
    cutNo: 3,
    range: "00:10 ~ 00:15",
    image: "/samples/campus/ai-lab.jpg",
    subtitle: "현장 중심 실습 교육으로 취업과 공직 진출을 한 번에 준비합니다.",
  },
  {
    cutNo: 4,
    range: "00:15 ~ 00:20",
    image: "/samples/campus/library.jpg",
    subtitle: "2027학년도 신입생 모집, 입학처 홈페이지에서 지금 확인하세요.",
  },
] as const;

/**
 * URL 쿼리의 `next` 파라미터를 안전한 내부 경로로 정제해 반환한다.
 * - 외부 URL(`https://...`, `//...`)은 `sanitizeInternalPath`가 `"/"`로 차단한다.
 * - `/login` 자체로 돌아가는 순환 리다이렉트 역시 `"/"`로 보정한다.
 */
function getSafeNextPath(): string {
  if (typeof window === "undefined") return "/";
  const raw = new URLSearchParams(window.location.search).get("next");
  const safe = sanitizeInternalPath(raw, "/");
  return safe.startsWith("/login") ? "/" : safe;
}

// ============================================================================
// 2. 로그인 페이지 메인 컴포넌트 & 상태 관리
// ============================================================================

export default function LoginPage() {
  const router = useRouter();
  const { hydrated, currentUser } = useAuthPolicy();
  const { login, quickLoginAsRole, requestPasswordReset } = useAppActions();

  // 기본 로그인 폼 상태 및 중복 제출·중복 리다이렉트 방지 ref
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [remember, setRemember] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<"email" | "password" | "both" | null>(null);
  const [redirectNext, setRedirectNext] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const redirectedRef = useRef(false);
  const nextPathRef = useRef<string>("/");

  // 비밀번호 초기화 요청 모달 상태
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const resetSubmittingRef = useRef(false);

  // 좌측/모바일 배너에서 여는 홍보영상 예시 미리보기 모달 상태
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleOpenerSelector, setSampleOpenerSelector] = useState("#sample-preview-trigger");
  const [samplePlaying, setSamplePlaying] = useState(false);
  const [sampleMuted, setSampleMuted] = useState(true);
  const [sampleCutIdx, setSampleCutIdx] = useState(0);

  // ============================================================================
  // 3. 생명주기 이펙트 (문서 제목 · next 경로 안내 · 기로그인 리다이렉트 · 슬라이드 타이머)
  // ============================================================================

  // 클라이언트 마운트 시 브라우저 제목과 `?next=` 안내 배너 상태를 동기화
  useEffect(() => {
    document.title = "로그인 | 충남도립대학교 입시 홍보영상 포털";
    const resolved = getSafeNextPath();
    nextPathRef.current = resolved;
    if (resolved !== "/") {
      // 동기 setState 경고 및 초기 하이드레이션 충돌을 피하기 위해 rAF에서 안내 배너 활성화
      const raf = window.requestAnimationFrame(() => setRedirectNext(resolved));
      return () => window.cancelAnimationFrame(raf);
    }
  }, []);

  // 세션이 이미 살아 있는 상태에서 `/login`으로 진입하면 바로 목적지로 이동
  useEffect(() => {
    if (hydrated && currentUser && !redirectedRef.current) {
      redirectedRef.current = true;
      router.replace(nextPathRef.current || getSafeNextPath());
    }
  }, [hydrated, currentUser, router]);

  // 예시 미리보기 모달이 재생 중일 때 각 장면(5초) 기준으로 순환 전환 (수동 장면 선택 시 타이머 자동 초기화)
  useEffect(() => {
    if (!sampleOpen || !samplePlaying) return;
    const timer = window.setTimeout(() => {
      setSampleCutIdx((prev) => (prev + 1) % SAMPLE_PREVIEW_CUTS.length);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [sampleOpen, samplePlaying, sampleCutIdx]);

  // 로그인 화면 이탈 시 재생 중인 음성 미리듣기를 확실히 정지
  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  // ============================================================================
  // 4. 예시 미리보기 · 로그인 · 빠른 로그인 · 비밀번호 초기화 핸들러
  // ============================================================================

  /** 예시 미리보기 모달을 연다. OS의 '동작 줄이기(prefers-reduced-motion)' 설정 시 자동 재생을 끈다. */
  const openSampleModal = (triggerSelector = "#sample-preview-trigger") => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSampleOpenerSelector(triggerSelector);
    setSampleCutIdx(0);
    setSamplePlaying(!prefersReduced);
    setSampleOpen(true);
  };

  /** 예시 미리보기 모달을 닫고 재생 중인 음성·슬라이드 상태를 초기화한다. */
  const closeSampleModal = () => {
    stopVoicePreview();
    setSampleOpen(false);
    setSamplePlaying(false);
    setSampleMuted(true);
    setSampleCutIdx(0);
  };

  /** 예시 모달의 한국어 안내 음성 미리듣기/음소거를 토글한다. */
  const toggleSampleAudio = () => {
    if (!sampleMuted) {
      stopVoicePreview();
      setSampleMuted(true);
      return;
    }
    setSampleMuted(false);
    playVoicePreview("ko_female_bright", "서연 · 밝은 톤", {
      onEnd: () => setSampleMuted(true),
    });
  };

  /** 비밀번호 입력란 키 입력 시 CapsLock 상태를 점검해 경고 배지를 갱신한다. */
  const checkCapsLock = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  /** 교내 이메일·비밀번호 1차 검증 후 로그인 API(또는 목업 인증)를 호출하고 목적지로 이동한다. */
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    setError(null);
    setErrorField(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("교내 이메일을 입력해 주세요.");
      setErrorField("email");
      document.getElementById("login-email")?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("올바른 교내 이메일 주소 형식으로 입력해 주세요. (예: 아이디@cnsu.ac.kr)");
      setErrorField("email");
      document.getElementById("login-email")?.focus();
      return;
    }
    if (!password) {
      setError("비밀번호를 입력해 주세요.");
      setErrorField("password");
      document.getElementById("login-password")?.focus();
      return;
    }
    const targetPath = nextPathRef.current || getSafeNextPath();
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await login(trimmedEmail, password, remember);
      if (!res.ok) {
        setError(res.error ?? "교내 이메일 또는 비밀번호를 다시 확인해 주세요.");
        setErrorField("both");
        return;
      }
      if (!redirectedRef.current) {
        redirectedRef.current = true;
        router.replace(targetPath);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  /** 로컬 데모 모드(`IS_DEMO_MODE`) 전용 원클릭 역할 전환 로그인 핸들러 */
  const handleQuick = (role: UserRole) => {
    const targetPath = nextPathRef.current || getSafeNextPath();
    quickLoginAsRole(role);
    if (!redirectedRef.current) {
      redirectedRef.current = true;
      router.replace(targetPath);
    }
  };

  /** 교내 도메인(`@cnsu.ac.kr`) 형식 검증 후 관리자에게 비밀번호 초기화 요청을 접수한다. */
  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    if (resetSubmittingRef.current || resetSubmitting) return;
    setResetError(null);
    const trimmed = resetEmail.trim();
    if (!trimmed) {
      setResetError("교내 이메일 주소를 입력해 주세요.");
      document.getElementById("reset-email")?.focus();
      return;
    }
    if (!/^[a-z0-9._%+-]+@cnsu\.ac\.kr$/i.test(trimmed)) {
      setResetError("충남도립대학교 교내 이메일(@cnsu.ac.kr) 형식만 요청할 수 있습니다.");
      document.getElementById("reset-email")?.focus();
      return;
    }

    resetSubmittingRef.current = true;
    setResetSubmitting(true);
    try {
      const res = await requestPasswordReset(trimmed);
      if (!res.ok) {
        setResetError(res.error ?? "비밀번호 초기화 요청을 처리할 수 없습니다.");
        document.getElementById("reset-email")?.focus();
        return;
      }
      setResetOpen(false);
      setResetEmail("");
      setResetError(null);
    } finally {
      resetSubmittingRef.current = false;
      setResetSubmitting(false);
    }
  };

  const activeSampleCut = SAMPLE_PREVIEW_CUTS[sampleCutIdx];

  // ============================================================================
  // 5. 렌더링 (스킵 링크 · 좌측 브랜드 패널 · 우측 로그인 폼 · 예시/초기화 모달)
  // ============================================================================

  // 이미 로그인된 세션이 복원된 상태라면 빈 로그인 폼 깜빡임 없이 전환 안내 표시
  if (hydrated && currentUser) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-[#F6F8FA] px-4"
      >
        <div className="text-center text-sm text-[#475569]">포털 화면으로 이동 중입니다…</div>
      </div>
    );
  }

  return (
    <>
      {/* 키보드 사용자용 본문 바로가기 링크 (KWCAG 2.2) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:rounded-lg focus:bg-[#0F3D75] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        본문 바로가기
      </a>

      <div className="grid min-h-screen grid-cols-1 bg-[#F6F8FA] lg:grid-cols-12">
        {/* 좌측 브랜드 소개 패널 (데스크톱 lg 이상 노출: 캠퍼스 배경 + 포털 요약 + 영상 예시 버튼) */}
        <aside
          aria-label="포털 소개"
          data-surface="dark"
          className="relative hidden flex-col justify-between overflow-hidden bg-[#0F3D75] p-10 text-white lg:col-span-5 lg:flex xl:p-14"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/samples/campus/campus-autumn.jpg"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#0A2A52]/95 via-[#0F3D75]/88 to-[#0B1E38]/95"
          />

          <div className="relative z-10 flex items-center gap-3">
            <CnsuLogo inverted className="h-10 w-10" />
            <div className="leading-tight">
              <div className="text-base font-bold tracking-tight">{PORTAL_META.universityName}</div>
              <div className="text-xs text-white/85">{PORTAL_META.departmentName}</div>
            </div>
          </div>

          <div className="relative z-10 space-y-6">
            <div className="space-y-4">
              <div className="text-3xl leading-snug font-bold tracking-tight xl:text-4xl">
                입시 홍보영상
                <br />
                자동 제작 포털
              </div>
              <p className="max-w-sm text-[0.9375rem] leading-relaxed text-white/85">
                학과 요청부터 3가지 AI 시안 비교, 자막 검수, 대학 홈페이지 게시까지 한 곳에서 간편하게
                관리합니다.
              </p>
            </div>

            <button
              id="sample-preview-trigger"
              type="button"
              onClick={() => openSampleModal("#sample-preview-trigger")}
              aria-label="충남도립대학교 입시 홍보영상 예시 미리보기 재생"
              className="group block w-full max-w-sm cursor-pointer overflow-hidden rounded-2xl border border-white/25 bg-white/10 p-3 text-left backdrop-blur-sm transition hover:border-white/50 hover:bg-white/15"
            >
              <div className="relative aspect-video overflow-hidden rounded-xl bg-[#0B0F17]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/samples/campus/dormitory.jpg"
                  alt="충남도립대학교 입시 홍보영상 예시"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/25" />
                <span className="absolute top-2.5 left-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
                  맞춤형 입시 홍보영상
                </span>
                <span className="absolute top-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[0.6875rem] font-medium text-white ring-1 ring-white/25">
                  AI 제작 구성 예시
                </span>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/50 backdrop-blur-xs transition duration-200 group-hover:scale-105 group-hover:bg-[#0F3D75]">
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  </span>
                </div>
                <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-white">
                  <span className="truncate">2027 수시 1차 전액장학금 · 신축 생활관 안내</span>
                  <span className="shrink-0 text-[0.6875rem] text-white/90">
                    미리보기 <span aria-hidden="true">›</span>
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="relative z-10 text-xs text-white/80">
            {PORTAL_META.universityName} {PORTAL_META.departmentName} 교내 전용 시스템 · 문의{" "}
            {PORTAL_META.phone}
          </div>
        </aside>

        {/* 우측 로그인 메인 영역 */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-col items-center justify-center px-4 py-6 sm:p-8 lg:col-span-7"
        >
          {/* 모바일·태블릿 전용 상단 브랜드 배너 (< lg) */}
          <div
            data-surface="dark"
            className="relative mb-5 w-full max-w-md overflow-hidden rounded-2xl bg-[#0F3D75] px-5 py-5 text-center text-white shadow-sm lg:hidden"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/samples/campus/campus-autumn.jpg"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
            />
            <div className="relative z-10 flex flex-col items-center gap-2">
              <span className="rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold text-white ring-1 ring-white/25">
                교직원 · 입시담당자 전용
              </span>
              <CnsuLogo inverted className="mt-0.5 h-10 w-10" />
              <div className="text-base font-bold tracking-tight">
                {PORTAL_META.universityName}
              </div>
              <div className="text-xs text-white/90">입시 홍보영상 자동 제작 포털</div>
              <button
                id="mobile-sample-preview-trigger"
                type="button"
                onClick={() => openSampleModal("#mobile-sample-preview-trigger")}
                className="mt-1 inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-white/15 px-4 text-xs font-semibold text-white ring-1 ring-white/30 backdrop-blur-xs transition hover:bg-white/25"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>홍보영상 예시 미리보기</span>
              </button>
            </div>
          </div>

          {/* 로그인 입력 카드 */}
          <div className="surface-panel w-full max-w-md p-6 sm:p-9">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">로그인</h1>
                <p className="mt-0.5 text-xs text-[#475569]">충남도립대학교 교내 계정 전용</p>
              </div>
              <InfoTip
                label="교내 계정 로그인"
                align="right"
                side="top"
                text="발급받은 교내 계정으로 로그인합니다. 비밀번호 5회 연속 실패 시 보안상 자동 잠금되며 입학홍보처 관리자가 해제할 수 있습니다."
              />
            </div>

            {/* 보호 페이지에서 리다이렉트된 경우 로그인 후 자동 복귀 안내 배너 */}
            {redirectNext && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#0F3D75]"
              >
                로그인이 필요한 화면입니다. 로그인하시면 요청하신 페이지로 바로 이동합니다.
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
                >
                  교내 이메일
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  required
                  aria-required="true"
                  maxLength={100}
                  aria-invalid={errorField === "email" || errorField === "both"}
                  aria-describedby={
                    errorField === "email" || errorField === "both" ? "login-error-alert" : undefined
                  }
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) {
                      setError(null);
                      setErrorField(null);
                    }
                  }}
                  placeholder="아이디@cnsu.ac.kr"
                  className="h-11 w-full rounded-lg border hairline-strong bg-white px-3.5 text-[0.9375rem] text-[#0F172A] focus:border-[#0F3D75]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
                >
                  비밀번호
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    aria-required="true"
                    maxLength={100}
                    aria-invalid={errorField === "password" || errorField === "both"}
                    aria-describedby={
                      [
                        errorField === "password" || errorField === "both" ? "login-error-alert" : "",
                        capsLockOn ? "login-capslock-hint" : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) {
                        setError(null);
                        setErrorField(null);
                      }
                    }}
                    onKeyUp={checkCapsLock}
                    onKeyDown={checkCapsLock}
                    placeholder="비밀번호를 입력하세요"
                    className="h-11 w-full rounded-lg border hairline-strong bg-white pr-12 pl-3.5 text-[0.9375rem] text-[#0F172A] focus:border-[#0F3D75]"
                  />
                  <button
                    type="button"
                    title={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
                    aria-label={showPassword ? "입력한 비밀번호 숨기기" : "입력한 비밀번호 보기"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div aria-live="polite" role="status">
                  {capsLockOn && (
                    <div
                      id="login-capslock-hint"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#92400E]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Caps Lock이 켜져 있습니다. 대소문자를 확인해 주세요.</span>
                    </div>
                  )}
                </div>
              </div>

              {error && (
                <div
                  id="login-error-alert"
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[0.8125rem] font-medium text-[#991B1B]"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-x-2 text-[0.8125rem]">
                <label
                  htmlFor="login-remember"
                  className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[#475569]"
                >
                  <input
                    id="login-remember"
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-4 w-4 accent-[#0F3D75]"
                  />
                  <span>로그인 유지</span>
                </label>
                <button
                  id="reset-pw-trigger"
                  type="button"
                  onClick={() => {
                    setResetError(null);
                    if (email.trim() && !resetEmail.trim()) {
                      setResetEmail(email.trim());
                    }
                    setResetOpen(true);
                  }}
                  className="inline-flex min-h-[44px] cursor-pointer items-center px-1.5 font-medium text-[#475569] hover:text-[#0F3D75] hover:underline"
                >
                  비밀번호 초기화 요청
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-[0.9375rem] font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? "로그인 중…" : "로그인"}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-1 border-t hairline pt-4 text-center text-xs leading-relaxed text-[#475569]">
              <span>계정 발급 및 잠금 해제 문의 · {PORTAL_META.departmentName}</span>
              <a
                href={`tel:${PORTAL_META.phone}`}
                className="inline-flex min-h-[44px] items-center whitespace-nowrap px-1 font-semibold text-[#0F172A] hover:text-[#0F3D75] hover:underline"
              >
                ({PORTAL_META.phone})
              </a>
            </div>

            <div className="mt-3 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-center">
              <a
                href={PORTAL_META.admissionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 text-xs font-semibold text-[#0F3D75] hover:underline"
              >
                <span>수험생·학부모님이신가요? 입학처 홈페이지 바로가기</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only"> (새 창 열림)</span>
              </a>
            </div>

            {/* 로컬 개발/데모 환경에서만 노출되는 역할별 원클릭 로그인 패널 */}
            {IS_DEMO_MODE && (
              <div className="mt-5 border-t hairline pt-4">
                <div className="mb-2.5 text-xs font-medium text-[#475569]">
                  시연용 빠른 로그인 (역할 체험)
                </div>
                <div className="grid grid-cols-3 gap-2 text-[0.8125rem]">
                  <button
                    type="button"
                    onClick={() => handleQuick("REQUESTER")}
                    className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white font-medium text-[#0F172A] transition hover:bg-[#EEF2F6] sm:h-10"
                  >
                    요청자
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuick("REVIEWER")}
                    className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white font-medium text-[#0F172A] transition hover:bg-[#EEF2F6] sm:h-10"
                  >
                    검수자
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuick("ADMIN")}
                    className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white font-medium text-[#0F172A] transition hover:bg-[#EEF2F6] sm:h-10"
                  >
                    관리자
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* 홍보영상 제작 구성 예시 인터랙티브 미리보기 모달 (4장면 전환 + 음성 미리듣기) */}
      <Modal
        open={sampleOpen}
        onClose={closeSampleModal}
        returnFocusSelector={sampleOpenerSelector}
        title="2027 수시 1차 홍보영상 제작 예시"
        description="5초 × 4장면(총 20초) 구성으로 자동 완성되는 충남도립대학교 홍보영상 미리보기 예시입니다."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          <div
            data-surface="dark"
            className="overflow-hidden rounded-xl bg-[#0B0F17] text-white shadow-md"
          >
            <div className="relative mx-auto aspect-video max-h-[42dvh] w-full overflow-hidden bg-black sm:max-h-[420px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeSampleCut.image}
                alt={`예시 장면 ${activeSampleCut.cutNo}`}
                className="h-full w-full object-cover transition-all duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/30" />
              <div className="tnum absolute top-2.5 right-2.5 left-2.5 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                <span className="rounded bg-black/75 px-2 py-0.5 font-medium">
                  장면 0{activeSampleCut.cutNo} · {activeSampleCut.range}
                </span>
                <span className="rounded bg-black/75 px-2 py-0.5 font-medium ring-1 ring-white/25">
                  AI 제작 구성 예시
                </span>
              </div>
            </div>

            {/* 하단 전용 자막 바 (모바일/가로 화면에서도 캠퍼스 이미지를 가리지 않도록 별도 영역 분리) */}
            <div className="border-t border-white/10 bg-[#0F172A] px-4 py-2.5 text-center text-xs font-semibold leading-relaxed text-white sm:text-sm">
              {activeSampleCut.subtitle}
            </div>

            {/* 하단 재생/일시정지 · 음성 미리듣기 · 1~4장면 선택 컨트롤 바 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-[#0B0F17] px-3 py-2.5 text-xs sm:px-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={samplePlaying}
                  onClick={() => {
                    const next = !samplePlaying;
                    setSamplePlaying(next);
                    if (!next) {
                      stopVoicePreview();
                      setSampleMuted(true);
                    }
                  }}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3.5 font-medium text-white hover:bg-white/25"
                >
                  {samplePlaying ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{samplePlaying ? "일시정지" : "재생"}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={!sampleMuted}
                  onClick={toggleSampleAudio}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg bg-white/10 px-3.5 font-medium text-white hover:bg-white/20"
                >
                  {sampleMuted ? (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{sampleMuted ? "음성 미리듣기" : "음소거"}</span>
                </button>
              </div>
              <div role="group" aria-label="예시 장면 선택" className="flex flex-wrap items-center gap-1.5">
                {SAMPLE_PREVIEW_CUTS.map((cut, idx) => (
                  <button
                    key={cut.cutNo}
                    type="button"
                    aria-pressed={idx === sampleCutIdx}
                    onClick={() => setSampleCutIdx(idx)}
                    className={`tnum min-h-[44px] min-w-[44px] cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                      idx === sampleCutIdx
                        ? "bg-[#0F3D75] text-white"
                        : "bg-white/12 text-white/85 hover:bg-white/22"
                    }`}
                  >
                    {cut.cutNo}장면
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* 비밀번호 초기화 요청 모달 (교내 이메일 접수 → 관리자 임시 비밀번호 발급) */}
      <Modal
        open={resetOpen}
        preventClose={resetSubmitting}
        onClose={() => {
          if (resetSubmittingRef.current) return;
          setResetOpen(false);
          setResetEmail("");
          setResetError(null);
        }}
        returnFocusSelector="#reset-pw-trigger"
        title="비밀번호 초기화 요청"
        description="가입된 교내 이메일(@cnsu.ac.kr)을 입력하면 관리자가 임시 비밀번호를 발급해 드립니다."
      >
        <form onSubmit={handleReset} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="reset-email"
              className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
            >
              교내 이메일
            </label>
            <input
              id="reset-email"
              type="email"
              required
              aria-required="true"
              maxLength={100}
              value={resetEmail}
              onChange={(e) => {
                setResetEmail(e.target.value);
                if (resetError) setResetError(null);
              }}
              placeholder="아이디@cnsu.ac.kr"
              aria-invalid={Boolean(resetError)}
              aria-describedby={resetError ? "reset-email-error" : undefined}
              className={`h-11 w-full rounded-lg border px-3.5 text-sm focus:border-[#0F3D75] sm:h-10 ${
                resetError ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
              }`}
            />
            {resetError && (
              <p
                id="reset-email-error"
                role="alert"
                className="mt-1.5 text-xs font-medium text-[#991B1B]"
              >
                {resetError}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-1 text-sm">
            <button
              type="button"
              disabled={resetSubmitting}
              onClick={() => {
                if (resetSubmittingRef.current) return;
                setResetOpen(false);
                setResetEmail("");
                setResetError(null);
              }}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong px-4 font-medium text-[#475569] hover:bg-[#EEF2F6] disabled:opacity-45 sm:h-10 sm:min-h-0"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={resetSubmitting}
              className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-45 sm:h-10 sm:min-h-0"
            >
              {resetSubmitting ? "전송 중…" : "요청하기"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
