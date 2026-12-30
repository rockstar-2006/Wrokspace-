import { NextRequest, NextResponse } from "next/server";
import { adminDb, AdminNotConfiguredError } from "@/lib/admin/firebaseAdmin";

export const dynamic = "force-dynamic";

const EMPTY_COUNTS: Record<string, number> = {
  "1": 0,
  "2": 0,
  "3": 0,
  "4": 0,
  "5": 0,
};

function sanitizeVoterId(raw: string | null | undefined): string {
  const clean = (raw || "").trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(clean)) return "";
  return clean;
}

function normalizeCounts(raw: any): Record<string, number> {
  const out = { ...EMPTY_COUNTS };
  if (raw && typeof raw === "object") {
    for (const k of ["1", "2", "3", "4", "5"]) {
      const n = Number(raw[k]);
      out[k] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
  }
  return out;
}

/**
 * GET /api/projects/[id]/rate?voterId=<anonymousId>
 * Public endpoint — no login required. Returns the project's real rating summary
 * and (if voterId is provided) the visitor's own rating so stars stay highlighted.
 */
export async function GET(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const projectId = (context?.params?.id || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "Missing project id" }, { status: 400 });
  }

  try {
    const db = adminDb();
    const projRef = db.collection("projects").doc(projectId);
    const projSnap = await projRef.get();

    if (!projSnap.exists) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const data = projSnap.data() || {};
    if (data.status !== "Published") {
      return NextResponse.json({ error: "Ratings are only available for published projects" }, { status: 403 });
    }

    const counts = normalizeCounts(data.ratingCounts);
    const count = typeof data.ratingCount === "number" && data.ratingCount > 0 ? data.ratingCount : 0;
    const average =
      count > 0 && typeof data.ratingAvg === "number" && Number.isFinite(data.ratingAvg)
        ? Number(data.ratingAvg.toFixed(1))
        : null;

    let userRating: number | null = null;
    const voterId = sanitizeVoterId(req.nextUrl.searchParams.get("voterId"));
    if (voterId) {
      const voteSnap = await projRef.collection("ratings").doc(voterId).get();
      if (voteSnap.exists) {
        const val = Number(voteSnap.data()?.rating);
        if (val >= 1 && val <= 5) userRating = val;
      }
    }

    return NextResponse.json({ average, count, counts, userRating });
  } catch (err) {
    if (err instanceof AdminNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[projects/rate] GET error:", err);
    return NextResponse.json({ error: "Failed to load ratings" }, { status: 500 });
  }
}

/**
 * POST /api/projects/[id]/rate
 * Public endpoint — normal visitors can rate 1–5 with NO login required.
 * Body: { rating: 1..5, voterId: string }
 * Each voterId can update their rating instead of duplicating votes.
 */
export async function POST(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const projectId = (context?.params?.id || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "Missing project id" }, { status: 400 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rating = Number(body?.rating);
  const voterId = sanitizeVoterId(body?.voterId);

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Rating must be a whole number from 1 to 5" }, { status: 400 });
  }

  if (!voterId) {
    return NextResponse.json({ error: "Invalid voter identifier" }, { status: 400 });
  }

  try {
    const db = adminDb();
    const projRef = db.collection("projects").doc(projectId);
    const voteRef = projRef.collection("ratings").doc(voterId);
    const now = new Date().toISOString();

    const result = await db.runTransaction(async (tx) => {
      const [projSnap, voteSnap] = await Promise.all([tx.get(projRef), tx.get(voteRef)]);

      if (!projSnap.exists) {
        return { status: 404 as const, error: "Project not found" };
      }

      const data = projSnap.data() || {};
      if (data.status !== "Published") {
        return { status: 403 as const, error: "Only published projects can be rated" };
      }

      const counts = normalizeCounts(data.ratingCounts);
      let count = typeof data.ratingCount === "number" && data.ratingCount > 0 ? data.ratingCount : 0;
      let sum = typeof data.ratingSum === "number" && data.ratingSum >= 0 ? data.ratingSum : 0;

      const prevRating = voteSnap.exists ? Number(voteSnap.data()?.rating) : null;
      const hasValidPrev = prevRating !== null && Number.isInteger(prevRating) && prevRating >= 1 && prevRating <= 5;

      if (hasValidPrev) {
        counts[String(prevRating)] = Math.max(0, (counts[String(prevRating)] || 0) - 1);
        sum = Math.max(0, sum - prevRating);
      } else {
        count += 1;
      }

      counts[String(rating)] = (counts[String(rating)] || 0) + 1;
      sum += rating;

      // Recompute safely if counts and sum ever drifted
      const totalFromCounts = Object.values(counts).reduce((a, b) => a + b, 0);
      if (totalFromCounts > 0) {
        count = totalFromCounts;
        sum =
          counts["1"] * 1 +
          counts["2"] * 2 +
          counts["3"] * 3 +
          counts["4"] * 4 +
          counts["5"] * 5;
      }

      const average = count > 0 ? Number((sum / count).toFixed(2)) : 0;

      tx.set(
        voteRef,
        {
          rating,
          updatedAt: now,
          ...(hasValidPrev ? {} : { createdAt: now }),
        },
        { merge: true }
      );

      tx.update(projRef, {
        ratingAvg: average,
        ratingCount: count,
        ratingSum: sum,
        ratingCounts: counts,
      });

      return {
        status: 200 as const,
        average: count > 0 ? Number(average.toFixed(1)) : null,
        count,
        counts,
        userRating: rating,
      };
    });

    if (result.status !== 200) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      average: result.average,
      count: result.count,
      counts: result.counts,
      userRating: result.userRating,
    });
  } catch (err) {
    if (err instanceof AdminNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[projects/rate] POST error:", err);
    return NextResponse.json({ error: "Failed to save rating" }, { status: 500 });
  }
}
