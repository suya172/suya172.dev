/**
 * SNS リンク設定の型定義と厳格な URL / アイコンパス検証モジュール。
 */

export const REACTION_IDS: Readonly<Record<string, number>> = {
  sparkle: 1,
  lockon: 2,
  star: 3,
  heart: 4,
  spiral: 5,
  music: 6,
  question: 7,
};

export interface SiteLink {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly icon: string;
  readonly reaction?: string;
}

export interface SiteConfig {
  readonly username: string;
  readonly links: readonly SiteLink[];
}

export const FALLBACK_CONFIG: SiteConfig = {
  username: "@suya172",
  links: [
    {
      id: "github",
      label: "GitHub",
      url: "https://github.com/suya172",
      icon: "/assets/icons/github.svg",
      reaction: "sparkle",
    },
    {
      id: "x",
      label: "X",
      url: "https://x.com/suya_172_1",
      icon: "/assets/icons/x.svg",
      reaction: "lockon",
    },
    {
      id: "misskey",
      label: "Misskey",
      url: "https://misskey.io/@suya_172",
      icon: "/assets/icons/misskey.svg",
      reaction: "star",
    },
    {
      id: "note",
      label: "Note",
      url: "https://note.com/suya_172_1",
      icon: "/assets/icons/note.svg",
      reaction: "heart",
    },
  ],
};

/** 外部リンクが安全な `https:` スキームの有効 URL であるか検証する */
export function isSafeExternalUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/** アイコンパスが安全なローカルアセットパスであるか検証する */
export function isSafeIconPath(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.includes("..") || trimmed.includes("\\")) return false;
  return trimmed.startsWith("./assets/") || trimmed.startsWith("/assets/");
}

function normalizeIconPath(path: string): string {
  const trimmed = path.trim();
  if (trimmed.startsWith("./assets/")) {
    return `/${trimmed.slice(2)}`;
  }
  return trimmed;
}

/** `config/links.json` 等の設定オブジェクトを型安全にパースする */
export function parseSiteConfig(raw: unknown): SiteConfig {
  if (typeof raw !== "object" || raw === null) {
    return FALLBACK_CONFIG;
  }

  const record = raw as Record<string, unknown>;
  const username =
    typeof record.username === "string" && record.username.trim().length > 0
      ? record.username.trim()
      : FALLBACK_CONFIG.username;

  if (!Array.isArray(record.links)) {
    return { username, links: FALLBACK_CONFIG.links };
  }

  const links: SiteLink[] = [];
  for (const entry of record.links) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (!isSafeExternalUrl(item.url) || !isSafeIconPath(item.icon)) continue;

    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "link";
    const label = typeof item.label === "string" && item.label.trim() ? item.label.trim() : id;
    const reaction = typeof item.reaction === "string" ? item.reaction.trim() : undefined;

    links.push({
      id,
      label,
      url: item.url.trim(),
      icon: normalizeIconPath(item.icon),
      ...(reaction ? { reaction } : {}),
    });
  }

  return { username, links };
}
