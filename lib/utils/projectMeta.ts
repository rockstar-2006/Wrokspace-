import { Project, ProjectTeamMember } from "../firebase/types";

export const OFFICIAL_DEPARTMENT = "Department of Artificial Intelligence and Data Science";
export const OFFICIAL_COLLEGE = "Shri Madhwa Vadiraja Institute of Technology & Management";
export const OFFICIAL_COLLEGE_SHORT = "SMVITM";
export const OFFICIAL_ATTRIBUTION = `${OFFICIAL_DEPARTMENT}, ${OFFICIAL_COLLEGE} (${OFFICIAL_COLLEGE_SHORT})`;
export const OFFICIAL_COPYRIGHT = `© 2026 ${OFFICIAL_ATTRIBUTION}. All rights reserved.`;

/**
 * Returns every unique team member on a project (leader + contributors).
 * Always falls back to project.author when teamMembers is empty.
 */
export function getAllTeamMembers(project?: Project | null): ProjectTeamMember[] {
  if (!project) return [];
  const raw: ProjectTeamMember[] = [];

  if (Array.isArray(project.teamMembers) && project.teamMembers.length > 0) {
    raw.push(...project.teamMembers);
  }

  // Ensure the leader / author is included even if missing from legacy teamMembers
  if (project.author?.name) {
    const authorLower = project.author.name.trim().toLowerCase();
    const authorCode = (project.author.studentCode || "").trim().toUpperCase();
    const exists = raw.some((m) => {
      if (!m) return false;
      if (authorCode && m.studentCode && m.studentCode.trim().toUpperCase() === authorCode) {
        return true;
      }
      return (m.name || "").trim().toLowerCase() === authorLower;
    });
    if (!exists) {
      raw.unshift({
        name: project.author.name,
        role: project.author.role || "Team Leader",
        avatar: project.author.avatar || "",
        studentCode: project.author.studentCode,
        college: project.author.college || OFFICIAL_COLLEGE,
        isLeader: true,
      });
    }
  }

  const seen = new Set<string>();
  const deduped: ProjectTeamMember[] = [];
  for (const m of raw) {
    const name = (m?.name || "").trim();
    if (!name) continue;
    const key = (m.studentCode || m.usn || m.email || name).trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ ...m, name });
  }
  return deduped;
}

/**
 * Returns a clean comma-separated string of all team member names.
 */
export function getTeamNamesText(project?: Project | null): string {
  const members = getAllTeamMembers(project);
  if (members.length === 0) return "Student Team";
  return members.map((m) => m.name).join(", ");
}

/**
 * Returns real rating metrics stored on a project (no fake fallback ratings).
 */
export function getRealRatingSummary(project?: Project | null): {
  average: number | null;
  count: number;
  label: string;
} {
  const count = typeof project?.ratingCount === "number" && project.ratingCount > 0
    ? project.ratingCount
    : 0;
  const avg =
    count > 0 && typeof project?.ratingAvg === "number" && Number.isFinite(project.ratingAvg)
      ? Number(project.ratingAvg.toFixed(1))
      : null;

  return {
    average: avg,
    count,
    label: avg !== null ? avg.toFixed(1) : "New",
  };
}

/**
 * Persistent anonymous voter ID stored in localStorage so normal visitors
 * without logging in can submit and update their own rating per project.
 */
export function getAnonymousVoterId(): string {
  if (typeof window === "undefined") return "";
  const key = "projecthub_voter_id";
  try {
    let id = localStorage.getItem(key);
    if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      id = `v_${rand}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "";
  }
}
