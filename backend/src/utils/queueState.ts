/**
 * Lightweight in-memory concurrency tracker for Render Free Tier (512MB RAM).
 * Tracks active tool jobs so clients can queue smoothly before heavy uploads.
 */

export const MAX_CONCURRENT_JOBS = 2;

let activeJobs = 0;

export function incrementActiveJobs(): void {
  activeJobs += 1;
}

export function decrementActiveJobs(): void {
  activeJobs = Math.max(0, activeJobs - 1);
}

export function getQueueStatus() {
  return {
    busy: activeJobs >= MAX_CONCURRENT_JOBS,
    activeJobs,
    maxConcurrent: MAX_CONCURRENT_JOBS,
  };
}
