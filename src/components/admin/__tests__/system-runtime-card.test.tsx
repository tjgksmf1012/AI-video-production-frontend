/**
 * 관리자 설정 화면(S09)의 시스템 런타임 상태 카드(`SystemRuntimeCard`) 및
 * 디스크·Kling 잔여 유닛 포맷터를 검증하는 컴포넌트/단위 테스트 스위트.
 *
 * - 대상 모듈: `@/components/admin/system-runtime-card`
 * - 모킹 API: `@/lib/api/admin` (`getAdminSystemStatusApi`, `getKlingQuotaApi`)
 * - 핵심 검증 계약:
 *   1) 디스크 용량·Kling 쿼터의 0/NaN/Infinity/오버플로 등 비정상 값에 대한 안전한 폴백 표시
 *   2) 로컬 목업 모드(`isMockMode=true`)에서 불필요한 백엔드 API 호출 완전 차단
 *   3) 초기 로딩 중 새로고침 중복 클릭 방지, 부분 준비 BGM 경고색, LLM 실연동+영상 STUB 하이브리드 배지,
 *      v2.29 FFmpeg 무음 구간 감지(Tier 2) 자막 정렬 정상 표시 등 운영 가시성 회귀 방지
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatDiskFreeSummary,
  formatKlingQuota,
  SystemRuntimeCard,
} from "@/components/admin/system-runtime-card";
import type { KlingQuota, SystemRuntimeStatus } from "@/lib/api/types";

// ==========================================================================
// 1. 관리자 API 모킹 및 테스트 픽스처 빌더
// ==========================================================================

const getAdminSystemStatusApiMock = vi.fn();
const getKlingQuotaApiMock = vi.fn();

// 실제 HTTP 요청 대신 모킹 함수를 주입해 로딩·오류·하이브리드 상태를 결정적으로 재현한다.
vi.mock("@/lib/api/admin", () => ({
  getAdminSystemStatusApi: (...args: unknown[]) => getAdminSystemStatusApiMock(...args),
  getKlingQuotaApi: (...args: unknown[]) => getKlingQuotaApiMock(...args),
}));

/** 테스트용 정상 Kling 4.0 쿼터 응답 객체를 생성하며 필요한 필드만 선택적으로 덮어쓴다. */
function makeQuota(overrides?: Partial<KlingQuota>): KlingQuota {
  return {
    state: "OK",
    remainingUnits: 622,
    totalUnits: 637,
    packs: [
      {
        name: "Trial-Video-Flagship-637Units",
        tier: "flagship",
        applicableModels: "Kling 4.0",
        totalQuantity: 637,
        remainingQuantity: 622,
        status: "online",
        expiresAtKst: "2027-01-10 23:59",
      },
    ],
    checkedAtKst: "2026-12-12 16:40",
    message: "",
    ...overrides,
  };
}

/** 테스트용 기본 시스템 런타임 상태 스냅샷(스토리지·FFmpeg·AI 프로바이더·스케줄러)을 생성한다. */
function makeStatus(overrides?: Partial<SystemRuntimeStatus>): SystemRuntimeStatus {
  return {
    appVersion: "v2.15",
    serverTimeKst: "2026-12-12 11:30:00",
    javaVersion: "21.0.13",
    aiMode: "stub",
    lipsyncMode: "kling-native",
    providers: {
      llmProvider: "ollama",
      llmModel: "exaone3.5:7.8b",
      llmConfigured: true,
      klingConfigured: false,
      klingAuthMode: "none",
      klingModel: "kling-4.0",
      nativeAudioMode: "kling-native",
    },
    ffmpeg: {
      available: true,
      binary: "ffmpeg",
      version: "ffmpeg version 7.1",
      fontPath: "/usr/share/fonts/NotoSansCJK.ttc",
      fontExists: true,
    },
    storage: {
      backend: "local",
      location: "./uploads",
      uploadsBytes: 1024 * 1024 * 12,
      usableBytes: 40 * 1024 ** 3,
      totalBytes: 100 * 1024 ** 3,
      bgmReadyCount: 3,
    },
    scheduler: {
      enabled: true,
      queuedJobs: 0,
      runningJobs: 0,
      doneJobs: 5,
      failedJobs: 0,
    },
    ...overrides,
  };
}

// 각 테스트 종료 후 DOM 언마운트 및 모킹 호출 이력을 초기화해 테스트 간 간섭을 차단한다.
afterEach(() => {
  cleanup();
  getAdminSystemStatusApiMock.mockReset();
  getKlingQuotaApiMock.mockReset();
});

// ==========================================================================
// 2. SystemRuntimeCard 렌더링 및 포맷터 단위 검증
// ==========================================================================

/**
 * 시스템 상태 카드의 디스크 요약, Kling 잔량 배지, 로딩 잠금, 운영 모드 분기 표시를 검증한다.
 */
describe("SystemRuntimeCard & Disk Formatting (P2-11)", () => {
  // 디스크 가용/총 용량이 0·NaN·음수일 때 "확인 불가"로 폴백하고,
  // 가용량이 총량을 넘는 이상치도 100% 상한으로 클램프해 정상 표시되는지 검증한다.
  it("formats disk free summary safely for zero, NaN, overflow, and normal values", () => {
    expect(formatDiskFreeSummary(0, 0)).toBe("확인 불가");
    expect(formatDiskFreeSummary(Number.NaN, 1000)).toBe("확인 불가");
    expect(formatDiskFreeSummary(500, -1)).toBe("확인 불가");
    expect(formatDiskFreeSummary(200, 100)).toBe("100 B (100%)");
    expect(formatDiskFreeSummary(40 * 1024 ** 3, 100 * 1024 ** 3)).toBe("40.0 GB (40%)");
  });

  // 로컬 목업 모드(isMockMode=true)에서는 안내 카드만 렌더링하고 백엔드 상태/쿼터 API를 호출하지 않아야 한다.
  it("renders mock guidance card without calling backend API", () => {
    render(<SystemRuntimeCard isMockMode={true} />);
    expect(screen.getByText("로컬 목업 모드")).toBeTruthy();
    expect(getAdminSystemStatusApiMock).not.toHaveBeenCalled();
    expect(getKlingQuotaApiMock).not.toHaveBeenCalled();
  });

  // Kling 잔여 유닛 포맷터가 null(로딩), 키 미설정, 조회 에러, NaN/Infinity를 안전하게 처리하고
  // 잔여량 임계치 이하(예: 20 유닛)일 때 경고 톤("warn")으로 전환되는지 검증한다.
  it("formats Kling remaining units with low-balance warning, NaN guard, and fallbacks", () => {
    expect(formatKlingQuota(null).text).toBe("확인 중…");
    expect(formatKlingQuota(makeQuota({ state: "NOT_CONFIGURED" })).text).toBe("키 없음");
    expect(formatKlingQuota(makeQuota({ state: "ERROR" })).tone).toBe("warn");
    expect(formatKlingQuota(makeQuota({ remainingUnits: Number.NaN })).text).toBe("조회 실패");
    expect(formatKlingQuota(makeQuota({ totalUnits: Number.POSITIVE_INFINITY })).text).toBe("조회 실패");
    expect(formatKlingQuota(makeQuota())).toEqual({ text: "622 / 637 유닛", tone: "ok" });
    expect(formatKlingQuota(makeQuota({ remainingUnits: 20 })).tone).toBe("warn");
  });

  // 실연동 모드에서 AI 어댑터 상태 옆에 Kling 잔여 유닛이 정상(녹색) 스타일로 표시되고
  // 초기 마운트 시 강제 새로고침(forceRefresh=false) 캐시 경로로 조회하는지 검증한다.
  it("shows Kling remaining units next to the AI adapter status", async () => {
    getAdminSystemStatusApiMock.mockResolvedValue(makeStatus());
    getKlingQuotaApiMock.mockResolvedValue(makeQuota());
    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("622 / 637 유닛")).toBeTruthy();
    });
    expect(screen.getByText("622 / 637 유닛").className).toContain("text-[#157347]");
    expect(getKlingQuotaApiMock).toHaveBeenCalledWith(false, expect.anything());
  });

  // 초기 로딩 중 새로고침 버튼 잠금, totalBytes=0일 때 "0 B (100%)" 오표기 방지("확인 불가"),
  // BGM 일부만 준비된 경우 주황 경고색, 수동 새로고침 후 정상 녹색 및 Ollama/Kling 상세 행 갱신을 검증한다.
  it("disables refresh during initial load, displays '확인 불가' on 0 totalBytes, and styles partial BGM amber", async () => {
    // 최초 API 응답 완료 전의 로딩 구간을 인위적으로 고정하기 위해 지연 Promise를 사용한다.
    let resolveInitial!: (v: SystemRuntimeStatus) => void;
    getAdminSystemStatusApiMock.mockImplementationOnce(
      () =>
        new Promise<SystemRuntimeStatus>((resolve) => {
          resolveInitial = resolve;
        }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    const refreshBtn = screen.getByRole("button", { name: "새로고침" }) as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);

    resolveInitial(
      makeStatus({
        storage: {
          backend: "local",
          location: "./uploads",
          uploadsBytes: 2048,
          usableBytes: 0,
          totalBytes: 0,
          bgmReadyCount: 1,
        },
      }),
    );

    await waitFor(() => {
      expect(screen.getByText("확인 불가")).toBeTruthy();
    });
    expect(refreshBtn.disabled).toBe(false);
    expect(screen.queryByText(/0 B \(100%\)/)).toBeNull();

    const bgmLabel = screen.getByText("변주 생성 · 1 / 3 준비됨");
    expect(bgmLabel.className).toContain("text-[#B45309]");

    // 수동 새로고침 시 상태가 깔끔하게 갱신되며 v2.13 Ollama 로컬 GPU + Kling 네이티브 음성 행이 표시되는지 확인
    getAdminSystemStatusApiMock.mockResolvedValueOnce(makeStatus({ appVersion: "v2.13" }));
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByText("변주 생성 · 3 / 3 준비됨")).toBeTruthy();
    });
    expect(screen.getByText("변주 생성 · 3 / 3 준비됨").className).toContain("text-[#157347]");
    expect(screen.getByText(/로컬 GPU/)).toBeTruthy();
    expect(screen.getByText("Kling 네이티브 통합")).toBeTruthy();
    expect(screen.getByText("연속 멀티샷 (최대 30초)")).toBeTruthy();
  });

  // 전체 aiMode는 stub이지만 LLM만 실연동(llmMode="live")인 하이브리드 구성에서
  // 전용 배지("LLM 실연동 · 영상 STUB")와 구형 JWT 인증 키 경고("4.0 Bearer 키 필요")가 노출되는지 검증한다.
  it("displays hybrid badge when llmMode is live while aiMode is stub", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        aiMode: "stub",
        providers: {
          llmProvider: "ollama",
          llmModel: "exaone3.5:7.8b",
          llmConfigured: true,
          llmMode: "live",
          klingConfigured: false,
          klingAuthMode: "legacy-jwt-unsupported",
          klingModel: "kling-4.0",
          nativeAudioMode: "kling-native",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("LLM 실연동 · 영상 STUB")).toBeTruthy();
      expect(screen.getByText("4.0 Bearer 키 필요")).toBeTruthy();
    });
  });

  // v2.29 회귀 검증: Whisper 모델이 없어도 Tier 2 FFmpeg 무음 구간 정렬(ffmpeg-silencedetect)이 활성화되면
  // 주황색 "균등 분배 폴백"이 아닌 정상 상태인 "음성 구간 정렬"로 표시되어야 한다.
  it("treats active Tier 2 ffmpeg-silencedetect subtitle alignment as ready instead of amber fallback (v2.29)", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        ffmpeg: {
          available: true,
          binary: "ffmpeg",
          version: "ffmpeg version 9.1",
          fontPath: "C:/Windows/Fonts/malgun.ttf",
          fontExists: true,
          whisperModelReady: false,
          subtitleAlignMode: "ffmpeg-silencedetect",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("음성 구간 정렬")).toBeTruthy();
    });
    expect(screen.queryByText("균등 분배 폴백")).toBeNull();
  });

  // v2.40 회귀 검증: whisper-gpu는 "Whisper GPU 정렬" + "API v2.35" 라벨로 표시되고,
  // autoAlignSubtitles가 꺼져 subtitleAlignMode="fixed-cut"이면 whisperModelReady=true여도 "균등 분배 폴백"으로 일관 표시한다.
  it("renders Whisper GPU label with API prefix and avoids false-ready when mode is fixed-cut (v2.40)", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        appVersion: "v2.35",
        ffmpeg: {
          available: true,
          binary: "ffmpeg",
          version: "ffmpeg version 4.4.2",
          fontPath: "/usr/share/fonts/NotoSansCJK.ttc",
          fontExists: true,
          whisperModelReady: true,
          subtitleAlignMode: "whisper-gpu",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("Whisper GPU 정렬")).toBeTruthy();
      expect(screen.getByText(/API v2\.35/)).toBeTruthy();
    });

    cleanup();
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        ffmpeg: {
          available: true,
          binary: "ffmpeg",
          version: "ffmpeg version 4.4.2",
          fontPath: "/usr/share/fonts/NotoSansCJK.ttc",
          fontExists: true,
          whisperModelReady: true,
          subtitleAlignMode: "fixed-cut",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("균등 분배 폴백")).toBeTruthy();
    });
  });

  // v1.0 회귀 검증: MusicGen GPU 사이드카가 활성화되면 "MusicGen GPU 작곡" 배지와 API v1.0을 표시한다.
  it("renders MusicGen GPU BGM status pill when bgmGenerationMode is musicgen-gpu (v1.0)", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        appVersion: "v1.0",
        storage: {
          backend: "local",
          location: "./uploads",
          totalBytes: 1_000_000_000,
          usableBytes: 800_000_000,
          uploadsBytes: 10_000_000,
          bgmReadyCount: 3,
          bgmGenerationMode: "musicgen-gpu",
          bgmAiReady: true,
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("MusicGen GPU 작곡")).toBeTruthy();
      expect(screen.getByText(/API v1\.0/)).toBeTruthy();
    });
  });

  // v4.1 검증: RTX 4090 시네마 TVCF 스튜디오 4대 무료 엔진(Remotion·RVM·MMAudio·Vision+수험생 QA)과 공모전 프리셋 수 표시
  it("renders v4.1 RTX 4090 TVCF studio engine live status strip when studio metadata is present", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        studio: {
          remotionConfigured: true,
          remotionReady: true,
          rvmConfigured: true,
          rvmReady: true,
          foleyConfigured: true,
          foleyReady: true,
          foleyEnabled: true,
          visionQaEnabled: true,
          visionQaReady: true,
          visionModel: "qwen2.5vl:7b",
          upscale1080pEnabled: true,
          defaultColorLook: "auto",
          sfxEnabled: true,
          contestPresetCount: 4,
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("TVCF 시네마 스튜디오 · RTX 4090 무료 엔진")).toBeTruthy();
      expect(screen.getByText("렌더 활성")).toBeTruthy();
      expect(screen.getByText("GPU 활성")).toBeTruthy();
      expect(screen.getByText("44.1kHz 대기")).toBeTruthy();
      expect(screen.getByText("자동 검수")).toBeTruthy();
      expect(screen.getByText(/공모전 프리셋 4종/)).toBeTruthy();
    });
  });
});
