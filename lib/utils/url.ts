/**
 * Normalize an external URL entered by a student (e.g. "myapp.vercel.app" -> "https://myapp.vercel.app/").
 * Rejects unsafe schemes such as javascript:, data:, vbscript:, and file:.
 */
export function normalizeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:")
  ) {
    return null;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Resolve an APK / app download URL.
 * Converts Google Drive file share links (/file/d/<id>/view or ?id=<id>) into direct download links
 * so clicking "Download APK" starts the download directly.
 */
export function resolveApkDownloadUrl(raw?: string | null): {
  url: string | null;
  isDirectFile: boolean;
} {
  const normalized = normalizeExternalUrl(raw);
  if (!normalized) return { url: null, isDirectFile: false };

  try {
    const parsed = new URL(normalized);
    if (parsed.hostname.includes("drive.google.com")) {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      const id = fileMatch?.[1] || parsed.searchParams.get("id");
      if (id) {
        return {
          url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
          isDirectFile: false,
        };
      }
    }

    const isDirectFile = /\.(apk|aab|zip|exe|dmg|msi)$/i.test(parsed.pathname);
    return { url: normalized, isDirectFile };
  } catch {
    return { url: normalized, isDirectFile: false };
  }
}

export type EmbeddableVideoType =
  | "youtube"
  | "drive"
  | "vimeo"
  | "loom"
  | "direct"
  | "external";

export interface ResolvedVideo {
  type: EmbeddableVideoType;
  embedUrl: string | null;
  originalUrl: string;
}

/**
 * Resolve YouTube, Google Drive, Vimeo, Loom, or direct MP4/WebM links into
 * an embeddable auto-playable video configuration.
 */
export function resolveEmbeddableVideo(raw?: string | null): ResolvedVideo | null {
  const normalized = normalizeExternalUrl(raw);
  if (!normalized) return null;

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();

    // YouTube: watch?v=, youtu.be/, shorts/, embed/
    if (host.includes("youtube.com") || host.includes("youtu.be")) {
      let videoId: string | null = null;
      if (host.includes("youtu.be")) {
        videoId = parsed.pathname.split("/").filter(Boolean)[0] || null;
      } else if (parsed.pathname.startsWith("/shorts/")) {
        videoId = parsed.pathname.split("/shorts/")[1]?.split("/")[0] || null;
      } else if (parsed.pathname.startsWith("/embed/")) {
        videoId = parsed.pathname.split("/embed/")[1]?.split("/")[0] || null;
      } else {
        videoId = parsed.searchParams.get("v");
      }

      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        return {
          type: "youtube",
          embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&playsinline=1&rel=0&modestbranding=1`,
          originalUrl: normalized,
        };
      }
    }

    // Google Drive: /file/d/<id>/..., /open?id=<id>, /uc?id=<id>
    if (host.includes("drive.google.com")) {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      const id = fileMatch?.[1] || parsed.searchParams.get("id");
      if (id) {
        return {
          type: "drive",
          embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`,
          originalUrl: normalized,
        };
      }
    }

    // Vimeo
    if (host.includes("vimeo.com")) {
      const vimeoMatch = parsed.pathname.match(/\/(?:video\/)?(\d+)/);
      if (vimeoMatch?.[1]) {
        return {
          type: "vimeo",
          embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1&muted=1&playsinline=1`,
          originalUrl: normalized,
        };
      }
    }

    // Loom
    if (host.includes("loom.com")) {
      const loomMatch = parsed.pathname.match(/\/(?:share|embed)\/([a-zA-Z0-9]+)/);
      if (loomMatch?.[1]) {
        return {
          type: "loom",
          embedUrl: `https://www.loom.com/embed/${loomMatch[1]}?autoplay=1&muted=1`,
          originalUrl: normalized,
        };
      }
    }

    // Direct video files (MP4, WebM, MOV, OGG, M4V)
    if (/\.(mp4|webm|mov|ogg|m4v)$/i.test(parsed.pathname)) {
      return {
        type: "direct",
        embedUrl: normalized,
        originalUrl: normalized,
      };
    }

    // Firebase Storage / CDN media URLs with video extension in encoded path
    if (
      host.includes("firebasestorage.googleapis.com") &&
      /\.(mp4|webm|mov|ogg|m4v)/i.test(decodeURIComponent(parsed.pathname))
    ) {
      return {
        type: "direct",
        embedUrl: normalized,
        originalUrl: normalized,
      };
    }

    return {
      type: "external",
      embedUrl: null,
      originalUrl: normalized,
    };
  } catch {
    return null;
  }
}
