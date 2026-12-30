"use client";

import React from "react";
import { ExternalLink, Play, Video } from "lucide-react";
import { resolveEmbeddableVideo } from "@/lib/utils/url";

interface ProjectVideoPlayerProps {
  videoUrl?: string | null;
  title?: string;
  autoPlay?: boolean;
  className?: string;
}

const SOURCE_LABELS: Record<string, string> = {
  youtube: "YouTube Demo",
  drive: "Google Drive Video",
  vimeo: "Vimeo Demo",
  loom: "Loom Walkthrough",
  direct: "Direct Video",
  external: "External Video Link",
};

export default function ProjectVideoPlayer({
  videoUrl,
  title = "Project Demo Video",
  autoPlay = true,
  className = "",
}: ProjectVideoPlayerProps) {
  const resolved = resolveEmbeddableVideo(videoUrl);
  if (!resolved) return null;

  const sourceLabel = SOURCE_LABELS[resolved.type] || "Demo Video";

  if (resolved.type === "external" || !resolved.embedUrl) {
    return (
      <div
        className={`rounded-2xl border border-slate-200 bg-slate-950 text-white p-6 flex flex-col items-center justify-center text-center gap-3 ${className}`}
      >
        <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-emerald-400">
          <Video className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm font-bold">{title}</p>
          <p className="text-xs text-slate-400 mt-0.5">
            This video host doesn&apos;t support inline playback. Open it directly below.
          </p>
        </div>
        <a
          href={resolved.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
        >
          <Play className="w-3.5 h-3.5 fill-white" />
          <span>Open Video in New Tab</span>
        </a>
      </div>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm">
        {resolved.type === "direct" ? (
          <video
            src={resolved.embedUrl}
            autoPlay={autoPlay}
            muted={autoPlay}
            loop
            controls
            playsInline
            preload="auto"
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <iframe
            src={
              autoPlay
                ? resolved.embedUrl
                : resolved.embedUrl.replace(/([?&])autoplay=1(&?)/, (_, p1, p2) =>
                    p1 === "?" && p2 ? "?" : p2 ? p1 : ""
                  )
            }
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            loading="eager"
            className="w-full h-full border-0"
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap px-1">
        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
            <Video className="w-3 h-3 text-emerald-600" />
            <span>{sourceLabel}</span>
          </span>
          {resolved.type === "drive" && (
            <span>
              Drive autoplay depends on sharing/browser settings — click Play if paused.
            </span>
          )}
          {(resolved.type === "youtube" || resolved.type === "vimeo" || resolved.type === "direct") && (
            <span>Muted for autoplay — unmute in player controls.</span>
          )}
        </div>

        <a
          href={resolved.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
        >
          <span>Open in New Tab</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
