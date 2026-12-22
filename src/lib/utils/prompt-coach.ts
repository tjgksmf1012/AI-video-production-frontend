/**
 * [10-슬롯 AI 프롬프트 코치 API 정규화 & 로컬 시뮬레이터]
 * - 역할: 제작 스튜디오(S02) 2단계 "AI 프롬프트 코치" 대화형 기획 기능에서
 *   1) 백엔드 Bean Validation(`@Size`, 길이 제한)과 정확히 일치하도록 페이로드를 사전 정제하고(HTTP 400 원천 차단),
 *   2) 4개 카테고리 배지 메타데이터(`SLOT_CATEGORY_META`)와 10개 정규 슬롯 명세(`LOCAL_SPECS`)를 제공하며,
 *   3) 백엔드 없이 동작하는 로컬 Mock 데모 환경에서 백엔드 `PromptChecklistSupport`와 동일한 규격으로
 *      최대 5턴 대화형 프롬프트 구체화를 시뮬레이션(`evaluateLocalPromptCoach`)합니다.
 * - 연결: 제작 스튜디오 프롬프트 코치 패널, `lib/api/requests.ts`, 백엔드 `ClarifyRequestDto` / `PromptChecklistSupport`.
 */
import type {
  ClarifyQuestionDto,
  ClarifyRequestPayload,
  ClarifyResponse,
  PromptInterviewTurn,
  PromptSlotCategory,
  PromptSlotStatus,
} from "@/lib/api/types";
import { getCutCountForDuration, getPhotoSceneTagLabel } from "@/types/domain";

// ==========================================================================
// 1. 정규 10개 슬롯 키 & 백엔드 요청 페이로드 안전 정규화(Sanitizer)
// ==========================================================================
/** 백엔드 10개 프롬프트 코치 정규 슬롯 키(우선 보존 순서 — 슬롯 수 상한 절단 시 핵심 슬롯 우선 유지) */
export const CANONICAL_COACH_SLOT_KEYS = [
  "targetAudience",
  "keyStrengths",
  "callToAction",
  "charactersAndOutfit",
  "voiceAndDialogueStyle",
  "sceneFlowAndLocations",
  "lightingAndMood",
  "cameraWork",
  "formatAndBgm",
  "safetyAndCompliance",
] as const;

/**
 * 백엔드 검증 제약(@Size max=10 keys, max=10 values/key, max=200 chars/value)을 위반해
 * HTTP 400이 발생하지 않도록 clarifyAnswers를 정규화합니다 (QA13 FE-P0-3).
 */
export function sanitizeClarifyAnswersForApi(
  qa: Record<string, string[]> | undefined | null,
): Record<string, string[]> {
  if (!qa || typeof qa !== "object") return {};
  const entries = Object.entries(qa)
    .map(([rawKey, rawVals]) => {
      const key = rawKey.trim().slice(0, 64);
      const vals = Array.isArray(rawVals)
        ? Array.from(
            new Set(
              rawVals
                .map((v) => String(v ?? "").trim().slice(0, 200))
                .filter(Boolean),
            ),
          ).slice(0, 10)
        : [];
      return [key, vals] as const;
    })
    .filter(([k, vals]) => Boolean(k) && vals.length > 0);

  // 정규 10개 슬롯 키를 최우선 순위로 정렬해 임의 확장 키 때문에 필수 슬롯이 잘려나가지 않도록 보장합니다.
  const canonicalRank = new Map<string, number>(
    CANONICAL_COACH_SLOT_KEYS.map((k, idx) => [k, idx]),
  );
  entries.sort(([a], [b]) => {
    const ra = canonicalRank.get(a) ?? 999;
    const rb = canonicalRank.get(b) ?? 999;
    return ra - rb;
  });

  const out: Record<string, string[]> = {};
  for (const [k, vals] of entries.slice(0, 10)) {
    out[k] = vals;
  }
  return out;
}

/** 백엔드 ClarifyRequestDto.conversation(@Size max=16, content max=1000) 제약에 맞춰 최근 16턴만 안전 전송 */
export function sanitizeConversationForApi(
  turns: readonly PromptInterviewTurn[] | undefined | null,
): PromptInterviewTurn[] {
  if (!Array.isArray(turns)) return [];
  return turns
    .map((t) => ({
      role: t.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(t.content ?? "").trim().slice(0, 1000),
    }))
    .filter((t) => t.content.length > 0)
    .slice(-16);
}

/** 백엔드 selectedFacts(@Size max=20, item max=200) 제약에 맞춰 중복 제거·상한 정규화 */
export function sanitizeSelectedFactsForApi(
  facts: readonly string[] | undefined | null,
): string[] {
  if (!Array.isArray(facts)) return [];
  return Array.from(
    new Set(facts.map((f) => String(f ?? "").trim().slice(0, 200)).filter(Boolean)),
  ).slice(0, 20);
}

/**
 * 백엔드 ClarifyRequestDto.currentSlots(@Size max=20, key max=40, value max=400) 제약에 맞춰
 * 정규 슬롯 우선 순서로 상한·길이 정규화 (v2.26).
 */
export function sanitizeCurrentSlotsForApi(
  slots: Record<string, string> | undefined | null,
): Record<string, string> {
  if (!slots || typeof slots !== "object") return {};
  const entries = Object.entries(slots)
    .map(([rawKey, rawVal]) => [String(rawKey ?? "").trim().slice(0, 40), String(rawVal ?? "").trim().slice(0, 400)] as const)
    .filter(([k, v]) => Boolean(k) && Boolean(v));

  const canonicalRank = new Map<string, number>(
    CANONICAL_COACH_SLOT_KEYS.map((k, idx) => [k, idx]),
  );
  entries.sort(([a], [b]) => {
    const ra = canonicalRank.get(a) ?? 999;
    const rb = canonicalRank.get(b) ?? 999;
    return ra - rb;
  });

  const out: Record<string, string> = {};
  for (const [k, v] of entries.slice(0, 20)) {
    out[k] = v;
  }
  return out;
}

// ==========================================================================
// 2. 프롬프트 체크리스트 4대 카테고리 UI 메타데이터 & 10개 로컬 슬롯 명세
// ==========================================================================
/** 체크리스트 UI의 카테고리별 라벨·축약 라벨·배지 색상 매핑 */
export const SLOT_CATEGORY_META: Record<
  PromptSlotCategory,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  PLAN: {
    label: "기획 · 메시지",
    shortLabel: "기획",
    badgeClass: "bg-sky-50 text-[#0F3D75] border-sky-200",
  },
  CAST_AUDIO: {
    label: "인물 · AI 음성",
    shortLabel: "인물·음성",
    badgeClass: "bg-violet-50 text-violet-800 border-violet-200",
  },
  VISUAL: {
    label: "장면 · 연출",
    shortLabel: "장면·연출",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  SPEC_SAFETY: {
    label: "규격 · 안전",
    shortLabel: "규격·안전",
    badgeClass: "bg-emerald-50 text-[#157347] border-emerald-200",
  },
};

interface LocalSlotSpec {
  key: string;
  category: PromptSlotCategory;
  label: string;
  /** true: 시안 생성 준비 완료(`readyForGeneration`) 판정에 필요한 필수 슬롯 */
  required: boolean;
  hint: string;
  /** 사용자에게 제시할 구체화 질문 문구 (자동 주입 슬롯은 빈 문자열) */
  question: string;
  mode: "single" | "multi";
  maxSelect: number;
  chips: string[];
  /** `autoFillRemaining` 클릭 시 미입력 슬롯에 채워지는 권장 기본값 */
  defaultValue: string;
}

/**
 * 10개 프롬프트 슬롯 정의표 (필수 8개 + 선택 2개):
 * - PLAN(3): 타깃 시청자, 핵심 소구점, 마무리 CTA
 * - CAST_AUDIO(2): 등장인물·복장, AI 한국어 음성/대사 톤
 * - VISUAL(3): 장면 흐름(필수), 조명·색감(선택), 카메라 워킹(선택)
 * - SPEC_SAFETY(2): 포맷·BGM, 안전/AI 기본법 규칙 (1단계 설정값에서 자동 반영)
 */
const LOCAL_SPECS: LocalSlotSpec[] = [
  {
    key: "targetAudience",
    category: "PLAN",
    label: "타깃 시청자",
    required: true,
    hint: "예: 고3 수험생, 학부모, 특성화고·성인학습자",
    question: "타깃 시청자 — 누구에게 말할 영상인가요?",
    mode: "single",
    maxSelect: 1,
    chips: ["고3 수험생 (수시·정시)", "수험생 및 학부모", "특성화고 졸업예정자", "성인학습자·재직자"],
    defaultValue: "고3 수험생 (수시·정시)",
  },
  {
    key: "keyStrengths",
    category: "PLAN",
    label: "핵심 소구점 · 팩트",
    required: true,
    hint: "예: 등록금 0원(전액장학금), 취업률, 최신 실습실",
    question: "핵심 소구점 · 팩트 — 가장 강조할 강점을 1~3개 골라 주세요.",
    mode: "multi",
    maxSelect: 3,
    chips: [
      "등록금 0원 (전액장학금)",
      "공직·취업 높은 합격률",
      "최신 실습실·장비",
      "신축 기숙사·면접 중심 선발",
    ],
    defaultValue: "등록금 0원 (전액장학금), 최신 실습실·취업 지원",
  },
  {
    key: "callToAction",
    category: "PLAN",
    label: "영상 목적 · 마무리 안내",
    required: true,
    hint: "예: 2027 수시 원서접수 안내, 입학설명회 신청",
    question: "영상 목적 · 마무리 안내 — 마지막 5초 행동 유도를 골라 주세요.",
    mode: "single",
    maxSelect: 1,
    chips: [
      "2027 수시 원서접수 일정 강조",
      "입학처 홈페이지 확인 유도",
      "입시설명회·학과 체험 신청",
      "학과 브랜드 인지도 홍보",
    ],
    defaultValue: "2027 수시 원서접수 일정 강조",
  },
  {
    key: "charactersAndOutfit",
    category: "CAST_AUDIO",
    label: "등장인물 & 복장",
    required: true,
    hint: "예: 대학생(여) 과잠, 학과 실습복, 교수+학생 (교복 자동 금지)",
    question: "등장인물 & 복장 — 주인공 구성과 복장을 정해 주세요.",
    mode: "single",
    maxSelect: 1,
    chips: [
      "대학생(여) · 캐주얼 사복/과잠",
      "대학생(남) · 캐주얼 사복/과잠",
      "수험생+선배 2인 대화 · 캐주얼 사복/과잠",
      "학과 특화 실습복 (조리·경찰·소방·실습가운)",
      "교수님+대학생 멘토링",
      "인물 없이 캠퍼스·실습 장비 중심",
    ],
    defaultValue: "대학생(여) · 캐주얼 사복/과잠",
  },
  {
    key: "voiceAndDialogueStyle",
    category: "CAST_AUDIO",
    label: "말하는 방식 & 대사 톤 (AI 한국어 음성)",
    required: true,
    hint: "1인 독백 / 2인 대화(수험생↔선배) 등 AI 한국어 음성 연출",
    question: "말하는 방식 & 대사 톤 — 1인 독백/2인 대화 등 한국어 음성 스타일을 골라 주세요.",
    mode: "single",
    maxSelect: 1,
    chips: [
      "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
      "2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤",
      "주인공 직접 말하기 · 신뢰감 있는 공식 안내 톤",
      "친근한 선배 브이로그 · 따뜻한 대화 톤",
      "대사 최소화 · 캠퍼스 분위기 및 자막 중심",
    ],
    defaultValue: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
  },
  {
    key: "sceneFlowAndLocations",
    category: "VISUAL",
    label: "장면 흐름 · 공간 & 사진 활용",
    required: true,
    hint: "예: 캠퍼스 드론 오프닝 → 실습실 → 학생 생활·엔딩",
    question: "장면 흐름 · 공간 — 영상이 어떤 공간 순서로 전개되면 좋을까요?",
    mode: "single",
    maxSelect: 1,
    chips: [
      "캠퍼스 드론 오프닝 → 첨단 실습실 → 학생 생활·엔딩",
      "실습실 현장 클로즈업 → 교수 멘토링 → 원서접수 엔딩",
      "캠퍼스 등교길 → 도서관·기숙사 → 잔디밭 인터뷰",
      "업로드한 캠퍼스·실습실 사진 순서 중심 구성",
    ],
    defaultValue: "캠퍼스 드론 오프닝 → 첨단 실습실 → 학생 생활·엔딩",
  },
  {
    key: "lightingAndMood",
    category: "VISUAL",
    label: "조명 · 시간대 · 색감 분위기",
    required: false,
    hint: "예: 따뜻한 골든아워 아침 햇살, 맑은 낮 자연광",
    question: "조명 · 색감 분위기 — 전 컷에 통일할 시간대와 색감을 선택해 주세요.",
    mode: "single",
    maxSelect: 1,
    chips: [
      "따뜻한 골든아워 아침 햇살 (시네마틱)",
      "청량하고 맑은 낮 자연광",
      "모던하고 세련된 실내 실습실 조명",
      "캠퍼스 저녁 감성·축제 조명",
    ],
    defaultValue: "따뜻한 골든아워 아침 햇살 (시네마틱)",
  },
  {
    key: "cameraWork",
    category: "VISUAL",
    label: "카메라 구도 · 움직임",
    required: false,
    hint: "예: 드론 오프닝 + 트래킹 + 실습 클로즈업",
    question: "카메라 구도 · 움직임 — 선호하는 촬영 스타일을 골라 주세요.",
    mode: "single",
    maxSelect: 1,
    chips: [
      "드론 오프닝 + 부드러운 짐벌 트래킹 + 줌아웃 엔딩",
      "인물 아이레벨 미디엄샷 + 실습 클로즈업 중심",
      "빠른 컷 전환의 트렌디 숏폼 무빙",
      "안정적인 고정/슬로우 팬 공식 홍보 스타일",
    ],
    defaultValue: "드론 오프닝 + 부드러운 짐벌 트래킹 + 줌아웃 엔딩",
  },
  {
    key: "formatAndBgm",
    category: "SPEC_SAFETY",
    label: "포맷 · 길이 · 배경음악 규격",
    required: true,
    hint: "1단계 제작 설정에서 자동 반영",
    question: "",
    mode: "single",
    maxSelect: 1,
    chips: [],
    defaultValue: "16:9 · 30초 · 720p",
  },
  {
    key: "safetyAndCompliance",
    category: "SPEC_SAFETY",
    label: "금지 규칙 & AI 기본법 표기",
    required: true,
    hint: "교복·문자·로고 금지 + AI 기본법 자동 반영",
    question: "",
    mode: "single",
    maxSelect: 1,
    chips: [],
    defaultValue: "교복·깨진문자·로고 금지 자동 주입 · 2026 AI 기본법 제31조 표기",
  },
];

// ==========================================================================
// 3. 로컬 Mock 모드 10-슬롯 대화형 프롬프트 코치 시뮬레이터
// ==========================================================================
/**
 * 로컬 Mock 모드용 10개 항목 다중 턴 프롬프트 코치 시뮬레이터 (백엔드 PromptChecklistSupport와 동일 규격).
 * 1) 제목·목적·초안·첨부사진 설명·사용자 대화 발화를 합친 코퍼스에서 미채움 슬롯을 정규식 추론
 * 2) 1단계 영상 규격(formatAndBgm) 및 AI 기본법/금지 규칙(safetyAndCompliance) 자동 주입
 * 3) 완성도 점수, 생성 가능 여부(필수 충족 또는 autoFill 또는 5턴 도달), 후속 질문(최대 2개),
 *    그리고 Kling 4.0 한국어 음성 통합 프롬프트 미리보기 초안을 반환합니다.
 */
export function evaluateLocalPromptCoach(payload: ClarifyRequestPayload): ClarifyResponse {
  const slotsMap: Record<string, string> = { ...(payload.currentSlots ?? {}) };
  const attachedPhotos = (payload.photos ?? []).filter(Boolean);
  const photoCount = attachedPhotos.length > 0 ? attachedPhotos.length : (payload.photoCount ?? 0);
  const userMsgs = (payload.conversation ?? [])
    .filter((t) => t.role === "user")
    .map((t) => t.content);
  const photoCorpus = attachedPhotos
    .map((p) => `${p.name} ${getPhotoSceneTagLabel(p.sceneTag)} ${p.description ?? ""}`)
    .join("\n");
  // 기존 슬롯은 유지하되, 최신 사용자 발화(자유 입력)에 명시적 수정 의도가 있으면 해당 슬롯을 덮어써 사용자 지시를 반영합니다.
  const latestUserMsg = (userMsgs[userMsgs.length - 1] ?? "").toLowerCase();
  const corpus = [payload.title, payload.purpose, payload.draftPrompt ?? "", photoCorpus, ...userMsgs]
    .join("\n")
    .toLowerCase();

  if (latestUserMsg) {
    if (/성인학습자|만학도|재직자/.test(latestUserMsg)) slotsMap.targetAudience = "성인학습자·재직자";
    else if (/특성화고/.test(latestUserMsg)) slotsMap.targetAudience = "특성화고 졸업예정자";
    else if (/학부모/.test(latestUserMsg)) slotsMap.targetAudience = "수험생 및 학부모";

    if (/인물 없|장비 중심/.test(latestUserMsg))
      slotsMap.charactersAndOutfit = "인물 없이 캠퍼스·실습 장비 중심";
    else if (/실습복|조리복|제복|가운/.test(latestUserMsg))
      slotsMap.charactersAndOutfit = "학과 특화 실습복 (조리·경찰·소방·실습가운)";
    else if (/교수|멘토링/.test(latestUserMsg))
      slotsMap.charactersAndOutfit = "교수님+대학생 멘토링";
    else if (/2인|대화|수험생.*선배|선배.*수험생/.test(latestUserMsg))
      slotsMap.charactersAndOutfit = "수험생+선배 2인 대화 · 캐주얼 사복/과잠";

    if (/2인|대화/.test(latestUserMsg))
      slotsMap.voiceAndDialogueStyle = "2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤";
    else if (/브이로그|선배/.test(latestUserMsg))
      slotsMap.voiceAndDialogueStyle = "친근한 선배 브이로그 · 따뜻한 대화 톤";
    else if (/공식|신뢰|차분/.test(latestUserMsg))
      slotsMap.voiceAndDialogueStyle = "주인공 직접 말하기 · 신뢰감 있는 공식 안내 톤";
    else if (/자막 중심|무음/.test(latestUserMsg))
      slotsMap.voiceAndDialogueStyle = "대사 최소화 · 캠퍼스 분위기 및 자막 중심";

    if (/골든아워|아침|햇살/.test(latestUserMsg))
      slotsMap.lightingAndMood = "따뜻한 골든아워 아침 햇살 (시네마틱)";
    else if (/저녁|축제|전구/.test(latestUserMsg))
      slotsMap.lightingAndMood = "캠퍼스 저녁 감성·축제 조명";
    else if (/모던|실내|블루/.test(latestUserMsg))
      slotsMap.lightingAndMood = "모던하고 세련된 실내 실습실 조명";
    else if (/자연광|맑은|청량/.test(latestUserMsg))
      slotsMap.lightingAndMood = "청량하고 맑은 낮 자연광";
  }

  if (!slotsMap.targetAudience) {
    if (/성인학습자|만학도|재직자/.test(corpus)) slotsMap.targetAudience = "성인학습자·재직자";
    else if (/특성화고/.test(corpus)) slotsMap.targetAudience = "특성화고 졸업예정자";
    else if (/학부모/.test(corpus)) slotsMap.targetAudience = "수험생 및 학부모";
    else if (/고3|수험생|수시|정시/.test(corpus)) slotsMap.targetAudience = "고3 수험생 (수시·정시)";
  }
  if (!slotsMap.keyStrengths) {
    const found: string[] = [];
    if (/장학금|등록금|0원/.test(corpus)) found.push("등록금 0원 (전액장학금)");
    if (/취업|공직|공무원|합격/.test(corpus)) found.push("공직·취업 높은 합격률");
    if (/실습|장비|최신/.test(corpus)) found.push("최신 실습실·장비");
    if (/기숙사|면접/.test(corpus)) found.push("신축 기숙사·면접 중심 선발");
    if (found.length > 0) slotsMap.keyStrengths = found.join(", ");
  }
  if (!slotsMap.callToAction) {
    if (/설명회|체험/.test(corpus)) slotsMap.callToAction = "입시설명회·학과 체험 신청";
    else if (/원서|모집|수시|지원/.test(corpus)) slotsMap.callToAction = "2027 수시 원서접수 일정 강조";
    else if (/홈페이지|입학처/.test(corpus)) slotsMap.callToAction = "입학처 홈페이지 확인 유도";
  }
  if (!slotsMap.charactersAndOutfit) {
    if (/인물 없|장비 중심/.test(corpus)) slotsMap.charactersAndOutfit = "인물 없이 캠퍼스·실습 장비 중심";
    else if (/실습복|조리복|제복|가운/.test(corpus))
      slotsMap.charactersAndOutfit = "학과 특화 실습복 (조리·경찰·소방·실습가운)";
    else if (/교수|멘토링/.test(corpus)) slotsMap.charactersAndOutfit = "교수님+대학생 멘토링";
    else if (/2인|대화|수험생.*선배|선배.*수험생/.test(corpus))
      slotsMap.charactersAndOutfit = "수험생+선배 2인 대화 · 캐주얼 사복/과잠";
    else if (/남학생|대학생\(남\)|남자/.test(corpus))
      slotsMap.charactersAndOutfit = "대학생(남) · 캐주얼 사복/과잠";
    else if (/여학생|대학생\(여\)|과잠|사복|대학생/.test(corpus))
      slotsMap.charactersAndOutfit = "대학생(여) · 캐주얼 사복/과잠";
  }
  if (!slotsMap.voiceAndDialogueStyle) {
    if (/2인|대화/.test(corpus))
      slotsMap.voiceAndDialogueStyle = "2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤";
    else if (/브이로그|선배/.test(corpus))
      slotsMap.voiceAndDialogueStyle = "친근한 선배 브이로그 · 따뜻한 대화 톤";
    else if (/직접 말|립싱크|경쾌|활기|독백/.test(corpus))
      slotsMap.voiceAndDialogueStyle = "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)";
    else if (/공식|신뢰|차분/.test(corpus))
      slotsMap.voiceAndDialogueStyle = "주인공 직접 말하기 · 신뢰감 있는 공식 안내 톤";
    else if (/자막 중심|무음/.test(corpus))
      slotsMap.voiceAndDialogueStyle = "대사 최소화 · 캠퍼스 분위기 및 자막 중심";
  }
  if (!slotsMap.sceneFlowAndLocations) {
    if (attachedPhotos.length > 0) {
      const summary = attachedPhotos
        .slice(0, 3)
        .map((p) => `${getPhotoSceneTagLabel(p.sceneTag)}(${p.name.replace(/\.[^.]+$/, "")})`)
        .join(" → ");
      slotsMap.sceneFlowAndLocations = `첨부 사진 ${attachedPhotos.length}장 기반 구성: ${summary}`;
    } else if (/드론|실습실|강의실|캠퍼스|기숙사/.test(corpus)) {
      slotsMap.sceneFlowAndLocations =
        "캠퍼스 드론 오프닝 → 첨단 실습실 → 학생 생활·엔딩" +
        (photoCount ? ` (참조 사진 ${photoCount}장 활용)` : "");
    }
  }
  if (!slotsMap.lightingAndMood) {
    if (/골든아워|아침|햇살/.test(corpus))
      slotsMap.lightingAndMood = "따뜻한 골든아워 아침 햇살 (시네마틱)";
    else if (/저녁|축제|전구/.test(corpus)) slotsMap.lightingAndMood = "캠퍼스 저녁 감성·축제 조명";
    else if (/모던|실내|블루/.test(corpus))
      slotsMap.lightingAndMood = "모던하고 세련된 실내 실습실 조명";
    else if (/자연광|맑은|청량/.test(corpus)) slotsMap.lightingAndMood = "청량하고 맑은 낮 자연광";
  }
  if (!slotsMap.cameraWork) {
    if (/드론|트래킹|짐벌|줌아웃/.test(corpus))
      slotsMap.cameraWork = "드론 오프닝 + 부드러운 짐벌 트래킹 + 줌아웃 엔딩";
    else if (/클로즈업|미디엄/.test(corpus))
      slotsMap.cameraWork = "인물 아이레벨 미디엄샷 + 실습 클로즈업 중심";
  }

  // 1단계 제작 설정(화면비·길이·해상도·BGM·자막)과 AI 기본법/금지 규칙은 매 턴 최신값으로 자동 동기화합니다.
  const cutCount = getCutCountForDuration(payload.durationSec);
  slotsMap.formatAndBgm = `${payload.aspectRatio ?? "16:9"} · ${payload.durationSec}초(5초×${cutCount}컷) · ${payload.resolution ?? "720p"} · BGM(${payload.bgmPreset ?? "campus_bright"})`;
  slotsMap.safetyAndCompliance = `교복·깨진문자·로고 금지 자동 주입 · 자막(${payload.subtitleStyle ?? "clean_white"}) · 2026 AI 기본법 제31조 표기`;

  // "나머지 자동 완성" 요청 시 아직 비어 있는 슬롯에 대학 표준 권장 기본값을 일괄 채워 넣습니다.
  if (payload.autoFillRemaining) {
    for (const s of LOCAL_SPECS) {
      if (!slotsMap[s.key]?.trim()) slotsMap[s.key] = s.defaultValue;
    }
  }

  const slots: PromptSlotStatus[] = LOCAL_SPECS.map((s) => {
    const val = slotsMap[s.key]?.trim() ?? "";
    return {
      key: s.key,
      category: s.category,
      label: s.label,
      required: s.required,
      filled: Boolean(val),
      value: val,
      hint: s.hint,
    };
  });

  // 진행도 계산: 필수 슬롯을 모두 채웠거나, 자동 완성 또는 최대 5턴에 도달하면 시안 생성 단계 진입 허용
  const filledCount = slots.filter((s) => s.filled).length;
  const missingReq = LOCAL_SPECS.filter((s) => s.required && !slotsMap[s.key]?.trim());
  const missingOpt = LOCAL_SPECS.filter((s) => !s.required && !slotsMap[s.key]?.trim());
  const turn = Math.min(5, userMsgs.length + 1);
  const readyForGeneration =
    missingReq.length === 0 || Boolean(payload.autoFillRemaining) || turn >= 5;
  const completionScore = Math.round((filledCount / LOCAL_SPECS.length) * 100);

  // 한 턴에 너무 많은 질문으로 피로감을 주지 않도록 필수 미입력 → 선택 미입력 순으로 최대 2개만 질문합니다.
  const prioritized = [...missingReq, ...missingOpt].slice(0, 2);
  const questions: ClarifyQuestionDto[] = prioritized.map((s) => ({
    id: s.key,
    question: s.question,
    mode: s.mode,
    maxSelect: s.maxSelect,
    hint: s.mode === "multi" ? `최대 ${s.maxSelect}개 선택 또는 직접 입력` : "1개 선택 또는 직접 입력",
    chips: s.chips,
  }));

  const photoAck =
    attachedPhotos.length > 0
      ? `첨부하신 실제 사진 ${attachedPhotos.length}장(${attachedPhotos
          .slice(0, 3)
          .map((p) => p.name.replace(/\.[^.]+$/, ""))
          .join(", ")}${attachedPhotos.length > 3 ? " 외" : ""})의 역할·설명을 프롬프트에 반영했습니다. `
      : "";

  const assistantMessage =
    photoAck +
    (readyForGeneration && missingOpt.length === 0
      ? "10개 항목이 모두 구체화되었습니다! 완성 프롬프트를 확인하고 바로 3가지 시안·영상 제작으로 넘어가실 수 있습니다."
      : readyForGeneration
        ? `필수 항목이 모두 채워져 바로 제작할 수 있습니다 (${filledCount}/10). 선택 항목(${missingOpt.map((m) => m.label).join(", ")})까지 다듬거나 바로 시안을 만들어 보세요.`
        : `현재 프롬프트 완성도 ${filledCount}/10입니다. AI 영상 퀄리티를 높이기 위해 [${missingReq
            .slice(0, 2)
            .map((m) => m.label)
            .join(", ")}] 항목을 먼저 구체화해 볼까요?`);

  const photoPreviewLines =
    attachedPhotos.length > 0
      ? [
          `• 첨부 참조 사진(${attachedPhotos.length}장 · Kling @ref 연동):`,
          ...attachedPhotos.map(
            (p, idx) =>
              `  ${idx + 1}) ${p.name} [${getPhotoSceneTagLabel(p.sceneTag)}]${p.description?.trim() ? ` — ${p.description.trim()}` : ""}`,
          ),
        ]
      : [];

  const previewLines = [
    "[Kling 4.0 네이티브 한국어 음성 통합 프롬프트 초안]",
    `• 주제/학과: ${payload.dept} — ${payload.title}`,
    `• 규격: ${slotsMap.formatAndBgm}`,
    slotsMap.targetAudience ? `• 타깃: ${slotsMap.targetAudience}` : null,
    slotsMap.keyStrengths ? `• 핵심 강점: ${slotsMap.keyStrengths}` : null,
    slotsMap.charactersAndOutfit ? `• 인물/복장: ${slotsMap.charactersAndOutfit}` : null,
    slotsMap.voiceAndDialogueStyle
      ? `• Kling 음성/톤: ${slotsMap.voiceAndDialogueStyle} (컷당 공백제외 ≤21자)`
      : null,
    slotsMap.sceneFlowAndLocations ? `• 장면 흐름: ${slotsMap.sceneFlowAndLocations}` : null,
    ...photoPreviewLines,
    slotsMap.lightingAndMood ? `• 조명/색감: ${slotsMap.lightingAndMood}` : null,
    slotsMap.cameraWork ? `• 카메라 연출: ${slotsMap.cameraWork}` : null,
    slotsMap.callToAction ? `• 마무리 CTA: ${slotsMap.callToAction}` : null,
    `• 안전 규칙: ${slotsMap.safetyAndCompliance}`,
  ].filter(Boolean);

  return {
    extractedSummary: assistantMessage,
    extractedFacts: [],
    questions,
    turn,
    maxTurns: 5,
    completionScore,
    readyForGeneration,
    assistantMessage,
    slots,
    refinedPromptPreview: previewLines.join("\n"),
  };
}
