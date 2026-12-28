import type {
  MediaType,
  RejectionReasonCount,
  ReleaseRejectionSummary,
} from '@pi-plex/shared';
import type { ArrRelease } from '../clients/radarr.js';
import { HttpError } from '../clients/http.js';

export class DownloadRejectedError extends HttpError {
  constructor(
    message: string,
    public readonly rejection: ReleaseRejectionSummary
  ) {
    super(422, message, rejection);
    this.name = 'DownloadRejectedError';
  }
}

export function summarizeReleases(
  releases: ArrRelease[],
  meta: {
    title: string;
    mediaType: MediaType;
    externalId: number;
    seasons?: number[];
    cleanedUp: boolean;
  }
): ReleaseRejectionSummary {
  let approvedCount = 0;
  const counts = new Map<string, number>();

  for (const r of releases) {
    const isApproved =
      r.approved === true ||
      (r.rejected !== true && (!r.rejections || r.rejections.length === 0));
    if (isApproved) {
      approvedCount += 1;
      continue;
    }
    const reasons =
      r.rejections && r.rejections.length > 0
        ? r.rejections
        : ['Rejected by quality or indexer rules'];
    for (const raw of reasons) {
      const reason = raw.trim();
      if (!reason) continue;
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
  }

  let reasons: RejectionReasonCount[] = Array.from(counts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  if (releases.length === 0 && reasons.length === 0) {
    reasons = [
      {
        reason: 'No releases found on your configured indexers',
        count: 1,
      },
    ];
  }

  return {
    title: meta.title,
    mediaType: meta.mediaType,
    externalId: meta.externalId,
    seasons: meta.seasons,
    releaseCount: releases.length,
    approvedCount,
    reasons,
    cleanedUp: meta.cleanedUp,
  };
}

export function formatRejectionMessage(summary: ReleaseRejectionSummary): string {
  if (summary.releaseCount === 0) {
    return `No matching releases found for "${summary.title}".`;
  }
  const top = summary.reasons[0]?.reason ?? 'none matched your quality profile';
  return `Checked ${summary.releaseCount} ${summary.releaseCount === 1 ? 'release' : 'releases'} for "${summary.title}" — none approved (${top}).`;
}
