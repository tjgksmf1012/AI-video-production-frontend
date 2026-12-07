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

describe("Public Viewer Utilities (public-viewer.ts)", () => {
  it("parses only positive safe integer IDs and rejects 0 or overflow", () => {
    expect(parsePositiveSafeId("1")).toBe(1);
    expect(parsePositiveSafeId("205")).toBe(205);
    expect(parsePositiveSafeId("0")).toBeNull();
    expect(parsePositiveSafeId("-1")).toBeNull();
    expect(parsePositiveSafeId("01")).toBeNull();
    expect(parsePositiveSafeId("abc")).toBeNull();
    expect(parsePositiveSafeId("999999999999999999999")).toBeNull();
  });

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

  it("fully escapes HTML attribute characters in embed iframe code", () => {
    expect(escapeHtmlAttr(`A&B <"test">'`)).toBe("A&amp;B &lt;&quot;test&quot;&gt;&#39;");
    const embed = buildPublicEmbedCode(
      "https://cnsu.ac.kr/",
      205,
      `입시 "홍보" <script>&'`,
      "9:16",
    );
    expect(embed).toContain('src="https://cnsu.ac.kr/shorts/205"');
    expect(embed).toContain('title="입시 &quot;홍보&quot; &lt;script&gt;&amp;&#39;"');
    expect(embed).toContain('width="360" height="640"');
    expect(embed).not.toContain("<script>");
  });

  it("holds the final cue at currentSec === durationSec instead of regressing to cue 1", () => {
    const cues = [
      { id: 1, startSec: 0, endSec: 5, text: "첫 번째 장면" },
      { id: 2, startSec: 5, endSec: 10, text: "두 번째 장면" },
      { id: 3, startSec: 10, endSec: 15, text: "마지막 장면" },
    ];
    expect(selectActiveCue(cues, 0)?.id).toBe(1);
    expect(selectActiveCue(cues, 5)?.id).toBe(2);
    expect(selectActiveCue(cues, 14.75)?.id).toBe(3);
    // QA10 P2-9 regression: at exact durationSec (15), must stay on cue 3
    expect(selectActiveCue(cues, 15)?.id).toBe(3);
    expect(selectActiveCue(cues, 18)?.id).toBe(3);
    expect(selectActiveCue([], 0)).toBeNull();
  });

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

  it("normalizes subtitle cues defensively when indices or timings are malformed", () => {
    const cues = normalizeSubtitleCues([
      { index: 0, startSec: -2, endSec: -1, sceneLabel: "", text: "첫 컷" },
      { index: 0, startSec: 5, endSec: 5, sceneLabel: "2컷", text: "둘째 컷" },
    ]);
    expect(cues[0]).toMatchObject({ index: 1, startSec: 0, endSec: 1, text: "첫 컷" });
    expect(cues[1]).toMatchObject({ index: 2, startSec: 5, endSec: 6, text: "둘째 컷" });
  });
});

describe("Next.js Security Header Rules (next.config.ts)", () => {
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

    const portalCsp = portalRule.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const portalXfo = portalRule.headers.find((h) => h.key === "X-Frame-Options")?.value;
    expect(portalXfo).toBe("DENY");
    expect(portalCsp).toContain("frame-ancestors 'none'");
    expect(portalCsp).toContain("frame-src 'self'");
    expect(portalCsp).not.toContain("cdn.jsdelivr.net");

    const shortsCsp = shortsRule.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const shortsXfo = shortsRule.headers.find((h) => h.key === "X-Frame-Options");
    expect(shortsXfo).toBeUndefined();
    expect(shortsCsp).toContain("frame-ancestors 'self' https://cnsu.ac.kr https://*.cnsu.ac.kr");
    expect(shortsCsp).toContain("frame-src 'self'");
  });
});
