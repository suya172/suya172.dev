import { describe, expect, it } from "vitest";
import rawLinks from "../config/links.json";
import { isSafeExternalUrl, isSafeIconPath, parseSiteConfig, REACTION_IDS } from "./links";

describe("links.json schema and URL safety", () => {
  it("config/links.json の全リンクが https:// 始まりかつ安全なローカルアイコン・定義済みリアクションである", () => {
    const parsed = parseSiteConfig(rawLinks);
    expect(parsed.username).toBe("@suya172");
    expect(parsed.links.length).toBeGreaterThanOrEqual(1);
    expect(parsed.links.length).toBe(rawLinks.links.length);

    for (const link of parsed.links) {
      expect(link.url.startsWith("https://")).toBe(true);
      expect(isSafeExternalUrl(link.url)).toBe(true);
      expect(isSafeIconPath(link.icon)).toBe(true);
      if (link.reaction) {
        expect(REACTION_IDS[link.reaction]).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("javascript: や data: やパストラバーサルなどの危険な値を除外する", () => {
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeExternalUrl("http://example.com")).toBe(false);
    expect(isSafeIconPath("../secret.svg")).toBe(false);
    expect(isSafeIconPath("https://evil.example/icon.svg")).toBe(false);

    const parsed = parseSiteConfig({
      username: "@test",
      links: [
        { id: "bad1", label: "XSS", url: "javascript:alert(1)", icon: "/assets/icons/x.svg" },
        { id: "bad2", label: "Traversal", url: "https://example.com", icon: "../a.svg" },
        {
          id: "ok",
          label: "GitHub",
          url: "https://github.com/suya172",
          icon: "./assets/icons/github.svg",
        },
      ],
    });
    expect(parsed.links).toHaveLength(1);
    expect(parsed.links[0]?.id).toBe("ok");
  });
});
