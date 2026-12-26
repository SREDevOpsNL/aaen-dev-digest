import type { ReviewRecord } from "@devdigest/shared";

/** A code the client has a text for, else `fallback`. */
export function knownCode(codes: readonly string[], code: string | null | undefined, fallback: string): string {
  return code && codes.includes(code) ? code : fallback;
}

/** The newest completed review: a `review` record that has a verdict. */
export function latestReview(reviews: readonly ReviewRecord[]): ReviewRecord | null {
  let newest: ReviewRecord | null = null;
  for (const review of reviews) {
    if (review.kind !== "review" || !review.verdict) continue;
    if (!newest || review.created_at > newest.created_at) newest = review;
  }
  return newest;
}
