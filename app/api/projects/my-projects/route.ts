import { NextRequest, NextResponse } from "next/server";
import { adminDb, AdminNotConfiguredError, verifyBearer } from "@/lib/admin/firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";
import type { Project, StudentProfile } from "@/lib/firebase/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/projects/my-projects
 * Returns all projects where the authenticated student is:
 *  1. The project owner / team leader (ownerId == uid)
 *  2. Listed in memberUids
 *  3. Listed in teamMembers by profileCode, USN, email, or name
 *
 * Automatically backfills memberUids on older submissions so future client queries work fast.
 */
export async function GET(req: NextRequest) {
  try {
    const decoded = await verifyBearer(req);
    if (!decoded) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    }

    const uid = decoded.uid;
    const userEmail = (decoded.email || "").trim().toLowerCase();

    // 1. Fetch user profile from Firestore to get studentCode and USN
    let studentCode = "";
    let usn = "";
    let profileEmail = userEmail;

    try {
      const userSnap = await adminDb().collection("users").doc(uid).get();
      if (userSnap.exists) {
        const p = userSnap.data() as StudentProfile;
        studentCode = (p.studentCode || "").trim().toUpperCase();
        usn = (p.usn || "").trim().toUpperCase();
        if (p.email) profileEmail = p.email.trim().toLowerCase();
      }
    } catch (e) {
      console.warn("[my-projects] could not fetch user profile:", e);
    }

    const projectsCol = adminDb().collection("projects");
    const matchedMap = new Map<string, Project>();

    // 2. Fetch projects owned by this user
    try {
      const ownerSnap = await projectsCol.where("ownerId", "==", uid).get();
      ownerSnap.docs.forEach((d) => {
        const data = d.data() as Project;
        matchedMap.set(d.id, { ...data, id: data.id || d.id });
      });
    } catch (e) {
      console.warn("[my-projects] owner query failed:", e);
    }

    // 3. Fetch projects where memberUids contains this user's UID
    try {
      const memberSnap = await projectsCol.where("memberUids", "array-contains", uid).get();
      memberSnap.docs.forEach((d) => {
        const data = d.data() as Project;
        matchedMap.set(d.id, { ...data, id: data.id || d.id });
      });
    } catch (e) {
      console.warn("[my-projects] memberUids query failed:", e);
    }

    // 4. Fetch projects where memberCodes contains this student's code
    if (studentCode) {
      try {
        const codeSnap = await projectsCol.where("memberCodes", "array-contains", studentCode).get();
        codeSnap.docs.forEach((d) => {
          const data = d.data() as Project;
          matchedMap.set(d.id, { ...data, id: data.id || d.id });
        });
      } catch (e) {
        /* ignore */
      }
    }

    // 5. Fetch projects where memberUsns contains this student's USN
    if (usn) {
      try {
        const usnSnap = await projectsCol.where("memberUsns", "array-contains", usn).get();
        usnSnap.docs.forEach((d) => {
          const data = d.data() as Project;
          matchedMap.set(d.id, { ...data, id: data.id || d.id });
        });
      } catch (e) {
        /* ignore */
      }
    }

    // 6. Deep match against all projects to catch legacy submissions where
    //    the team leader added them before memberUids was populated.
    try {
      const allProjectsSnap = await projectsCol.get();
      for (const d of allProjectsSnap.docs) {
        if (matchedMap.has(d.id)) continue;

        const proj = d.data() as Project;
        const members = Array.isArray(proj.teamMembers) ? proj.teamMembers : [];

        let isMatch = false;

        for (const m of members) {
          const mCode = (m.studentCode || "").trim().toUpperCase();
          const mUsn = (m.usn || "").trim().toUpperCase();
          const mEmail = (m.email || "").trim().toLowerCase();
          const mUid = m.uid || "";

          if (
            (mUid && mUid === uid) ||
            (studentCode && mCode && (mCode === studentCode || studentCode.replace(/[^A-Z0-9]/g, "") === mCode.replace(/[^A-Z0-9]/g, ""))) ||
            (usn && mUsn && (mUsn === usn || usn.replace(/[^A-Z0-9]/g, "") === mUsn.replace(/[^A-Z0-9]/g, ""))) ||
            (profileEmail && mEmail && mEmail === profileEmail) ||
            (userEmail && mEmail && mEmail === userEmail)
          ) {
            isMatch = true;
            break;
          }
        }

        if (isMatch) {
          matchedMap.set(d.id, { ...proj, id: proj.id || d.id });

          // Self-heal this legacy project document in Firestore asynchronously
          try {
            await projectsCol.doc(d.id).update({
              memberUids: FieldValue.arrayUnion(uid),
              ...(studentCode ? { memberCodes: FieldValue.arrayUnion(studentCode) } : {}),
              ...(usn ? { memberUsns: FieldValue.arrayUnion(usn) } : {}),
              ...(userEmail ? { memberEmails: FieldValue.arrayUnion(userEmail) } : {}),
            });
          } catch (healErr) {
            console.warn("[my-projects] auto-heal failed for", d.id, healErr);
          }
        }
      }
    } catch (e) {
      console.warn("[my-projects] legacy scan check:", e);
    }

    const projects = Array.from(matchedMap.values());
    projects.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    return NextResponse.json({ projects, count: projects.length });
  } catch (err) {
    if (err instanceof AdminNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[projects/my-projects] GET error:", err);
    return NextResponse.json({ error: "Failed to load projects" }, { status: 500 });
  }
}
