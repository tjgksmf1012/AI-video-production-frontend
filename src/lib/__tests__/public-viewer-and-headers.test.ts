/**
 * 외부 공개 숏폼 뷰어(`/shorts/[id]`) 유틸리티와 Next.js 보안 응답 헤더 규칙을 검증하는 테스트 스위트.
 *
 * - 대상 모듈:
 *   - `@/lib/utils/public-viewer`: 공개 ID 파싱, 외부 URL 검증, iframe 임베드 이스케이프, 활성 자막 선택, 단축키 가드
 *   - `@/lib/api/requests`: `normalizeSubtitleCues` 자막 큐 방어 정규화
 *   - `next.config.ts`: 포털 일반 경로와 `/shorts/[id]` 임베드 경로의 CSP·X-Frame-Options 분리 정책
 * - 핵심 보안·회귀 계약:
 *   1) `javascript:` / `data:` 스킴과 HTML 속성 탈출(XSS)을 차단한다.
 *   2) 재생 종료 시점(`currentSec === durationSec`)에서 1번 자막으로 되감기는 QA10 P2-9 버그 재발을 방지한다.
 *   3) 내부 포털은 클릭재킹(`X-Frame-Options: DENY`, `frame-ancestors 'none'`)을 엄격히 차단하고,
 *      공개 쇼츠 경로만 대학 공식 도메인(`cnsu.ac.kr` 및 서브도메인)의 iframe 삽입을 허용한다.
 */

import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";
import { normalizeSubtitleCues } from "@/lib/api/requests";
import {
  buildPublicEmbedCode,
  escapeHtmlAttr,
  parsePositiveSafeId,
  sanitizeExternalHttpUrl,
  selectActiveCue,
  shouldIgnoreViewerShortcut,
} from "@/lib/utils/public-viewer";

// ==========================================================================
// 1. 공개 숏폼 뷰어 유틸리티 및 자막 정규화 검증
// ==========================================================================

/**
 * `/shorts/[id]` 뷰어 페이지가 의존하는 파라미터 검증·XSS 방어·자막 동기화·키보드 단축키 가드를 검증한다.
 */
describe("Public Viewer Utilities (public-viewer.ts)", () => {
  // 공개 URL 파라미터에서 양의 안전 정수만 허용하고 0, 음수, 선행 0("01"), 문자열, MAX_SAFE_INTEGER 초과를 거부한다.
  it("parses only positive safe integer IDs and rejects 0 or overflow", () => {
    expect(parsePositiveSafeId("1")).toBe(1);
    expect(parsePositiveSafeId("205")).toBe(205);
    expect(parsePositiveSafeId("0")).toBeNull();
    expect(parsePositiveSafeId("-1")).toBeNull();
    expect(parsePositiveSafeId("01")).toBeNull();
    expect(parsePositiveSafeId("abc")).toBeNull();
    expect(parsePositiveSafeId("999999999999999999999")).toBeNull();
  });

  // 외부 링크/공유 URL에서 http/https 스킴만 허용하고 XSS 벡터인 javascript:/data: 스킴 및 공백 입력을 차단한다.
  it("allows only http/https external URLs and blocks javascript/data schemes", () => {
    expect(sanitizeExternalHttpUrl("https://ipsi.cnsu.ac.kr/shorts/205")).toBe(
      "https://ipsi.cnsu.ac.kr/shorts/205",
    );
    expect(sanitizeExternalHttpUrl("http://localhost:3000/shorts/1")).toBe(
      "http://localhost:3000/shorts/1",
    );
    expect(sanitizeExternalHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeExternalHttpUrl("   ")).toBeNull();
  });

  // 대학 홈페이지 복사용 iframe 임베드 코드 생성 시 제목의 특수문자(&, <, >, ", ')를 완전 이스케이프해
  // 속성 탈출 및 `<script>` 삽입이 불가능한지 검증한다.
  it("fully escapes HTML attribute characters in embed iframe code", () => {
    expect(escapeHtmlAttr(`A&B <"test">'`)).toBe("A&amp;B &lt;&quot;test&quot;&gt;&#39;");
    const embed = buildPublicEmbedCode(
      "https://cnsu.ac.kr/",
      205,
      `입시 "홍보" <script>&'`,
      "9:16",
    );
    expect(embed).toContain('src="https://cnsu.ac.kr/shorts/205?embed=1"');
    expect(embed).toContain('title="입시 &quot;홍보&quot; &lt;script&gt;&amp;&#39;"');
    expect(embed).toContain('width="360" height="640"');
    expect(embed).not.toContain("<script>");
  });

  // 재생 위치별 활성 자막 선택 로직 검증: 영상이 정확히 끝나는 시점(currentSec === durationSec)이나
  // 미세 초과 시점에서도 1번 자막으로 튀지 않고 마지막 자막을 유지해야 한다.
  it("holds the final cue at currentSec === durationSec instead of regressing to cue 1", () => {
    const cues = [
      { id: 1, startSec: 0, endSec: 5, text: "첫 번째 장면" },
      { id: 2, startSec: 5, endSec: 10, text: "두 번째 장면" },
      { id: 3, startSec: 10, endSec: 15, text: "마지막 장면" },
    ];
    expect(selectActiveCue(cues, 0)?.id).toBe(1);
    expect(selectActiveCue(cues, 5)?.id).toBe(2);
    expect(selectActiveCue(cues, 14.75)?.id).toBe(3);
    // QA10 P2-9 회귀 방지: 정확히 종료 시점(15초)에 도달해도 1번으로 되돌아가지 않고 마지막 3번 자막을 유지한다.
    expect(selectActiveCue(cues, 15)?.id).toBe(3);
    expect(selectActiveCue(cues, 18)?.id).toBe(3);
    expect(selectActiveCue([], 0)).toBeNull();
  });

  // 버튼·버튼 내부 자식 요소에 포커스가 있거나 Ctrl/Meta/Alt 조합키가 눌린 상태에서는
  // 뷰어 재생 단축키(스페이스바 등)가 브라우저 기본 동작·접근성 조작과 충돌하지 않도록 무시해야 한다.
  it("ignores keyboard shortcuts on buttons, links, inputs, and Ctrl/Meta/Alt combos", () => {
    const btn = document.createElement("button");
    const spanInsideBtn = document.createElement("span");
    btn.appendChild(spanInsideBtn);
    document.body.appendChild(btn);

    expect(
      shouldIgnoreViewerShortcut({ ctrlKey: false, metaKey: false, altKey: false, target: btn }),
    ).toBe(true);
    expect(
      shouldIgnoreViewerShortcut({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: spanInsideBtn,
      }),
    ).toBe(true);
    expect(
      shouldIgnoreViewerShortcut({
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        target: document.body,
      }),
    ).toBe(true);
    expect(
      shouldIgnoreViewerShortcut({
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        target: document.body,
      }),
    ).toBe(true);
    expect(
      shouldIgnoreViewerShortcut({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: document.body,
      }),
    ).toBe(false);

    btn.remove();
  });

  // 백엔드/목업 자막 배열의 인덱스(0)나 시간(음수, start===end)이 비정상이더라도
  // 1부터 시작하는 순번과 최소 1초 길이를 보장하도록 방어 정규화되는지 검증한다.
  it("normalizes subtitle cues defensively when indices or timings are malformed", () => {
    const cues = normalizeSubtitleCues([
      { index: 0, startSec: -2, endSec: -1, sceneLabel: "", text: "첫 컷" },
      { index: 0, startSec: 5, endSec: 5, sceneLabel: "2컷", text: "둘째 컷" },
    ]);
    expect(cues[0]).toMatchObject({ index: 1, startSec: 0, endSec: 1, text: "첫 컷" });
    expect(cues[1]).toMatchObject({ index: 2, startSec: 5, endSec: 6, text: "둘째 컷" });
  });
});

// ==========================================================================
// 2. Next.js 보안 헤더(CSP / X-Frame-Options) 라우트 분리 검증
// ==========================================================================

/**
 * `next.config.ts`에 정의된 HTTP 보안 헤더 규칙이 포털 보안과 외부 임베드 요구사항을 충돌 없이 분리하는지 검증한다.
 */
describe("Next.js Security Header Rules (next.config.ts)", () => {
  // 일반 포털 경로(`/`, `/login`, `/shorts-test` 포함)는 X-Frame-Options: DENY와 frame-ancestors 'none'으로 보호하고,
  // 공개 임베드 경로(`/shorts/[id]`)만 X-Frame-Options를 제거한 채 cnsu.ac.kr 및 서브도메인 임베드를 허용하는지 검증한다.
  it("isolates portal X-Frame-Options DENY from /shorts/[id] cnsu.ac.kr apex+subdomain embed", async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toBeDefined();
    expect(rules!.length).toBe(2);

    const [portalRule, shortsRule] = rules!;
    const portalRegex = new RegExp(`^${portalRule.source}$`);
    expect(portalRegex.test("/")).toBe(true);
    expect(portalRegex.test("/login")).toBe(true);
    expect(portalRegex.test("/shorts-test")).toBe(true);
    expect(portalRegex.test("/shorts/205")).toBe(false);
    expect(portalRegex.test("/shorts")).toBe(false);

    // 포털 공통 규칙: 클릭재킹 전면 차단 및 외부 미허가 CDN(cdn.jsdelivr.net) 미포함 확인
    const portalCsp = portalRule.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const portalXfo = portalRule.headers.find((h) => h.key === "X-Frame-Options")?.value;
    expect(portalXfo).toBe("DENY");
    expect(portalCsp).toContain("frame-ancestors 'none'");
    expect(portalCsp).toContain("frame-src 'self'");
    expect(portalCsp).not.toContain("cdn.jsdelivr.net");

    // 공개 쇼츠 임베드 규칙: X-Frame-Options가 CSP frame-ancestors를 덮어쓰지 않도록 생략하고 대학 도메인만 허용
    const shortsCsp = shortsRule.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const shortsXfo = shortsRule.headers.find((h) => h.key === "X-Frame-Options");
    expect(shortsXfo).toBeUndefined();
    expect(shortsCsp).toContain("frame-ancestors 'self' https://cnsu.ac.kr https://*.cnsu.ac.kr");
    expect(shortsCsp).toContain("frame-src 'self'");
  });
});
