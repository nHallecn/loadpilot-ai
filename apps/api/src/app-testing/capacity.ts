import { z } from 'zod';
import type { ApplicationRun } from './service.js';

/** Fixed local-only stages. No user/model-provided rate, target URL or HTTP method. */
export const CAPACITY_RATES = [3, 6, 10] as const;
export const CAPACITY_SECONDS = 10;
export const CAPACITY_WORKERS = 4;
export const CAPACITY_MAX_STARTS = 190;

export const capacityRequestSchema = z.object({
  targetId: z.literal('my-local-api'),
  authorization: z.literal('I_AUTHORIZE_LOCAL_CAPACITY_TEST'),
  thresholds: z.object({
    p95Ms: z.number().finite().min(1).max(5000),
    errorRatePercent: z.number().finite().min(0.01).max(100),
  }).strict(),
}).strict();

export type CapacityRequest = z.infer<typeof capacityRequestSchema>;
export type CapacityVerdict = 'pass' | 'fail' | 'cancelled' | 'insufficient_evidence';

export type CapacityStage = {
  stageNumber: number;
  requestedRps: number;
  durationSeconds: typeof CAPACITY_SECONDS;
  workers: typeof CAPACITY_WORKERS;
  maximumStarts: number;
  startedAt: string;
  completedAt: string;
  verdict: CapacityVerdict;
  reason: string;
  run: ApplicationRun;
};

export type CapacityReport = {
  schemaVersion: 'loadpilot.local-capacity.v1';
  executionMode: 'authorized_loopback_http_get';
  target: { name: string; method: 'GET'; path: string };
  startedAt: string;
  completedAt: string;
  status: 'completed' | 'cancelled';
  thresholds: CapacityRequest['thresholds'];
  limits: { stageRates: number[]; durationSecondsPerStage: number; workers: number; maximumTotalStarts: number };
  stages: CapacityStage[];
  totalRequestStarts: number;
  highestPassingRps: number | null;
  conclusion: string;
  limitations: string[];
};

export const capacityLimitations = [
  'Only owner-authorized, fixed 127.0.0.1 GET traffic is tested; this is not a production capacity measurement.',
  'Passing a stage establishes only that its configured thresholds were met during this short, local observation.',
  'A failed stage does not establish an exact breaking point, an exact maximum user count, or a causal root cause.',
  'Request starts per second, concurrent workers and active real-world users are different quantities.',
  'Small samples, warm-up effects, contention, timeouts and environmental drift can distort p95 and throughput.',
  'This JSON evidence snapshot is unsigned; results are in memory until exported, and no model was called.',
];

export function evaluateCapacityStage(
  run: ApplicationRun,
  requestedRps: number,
  thresholds: CapacityRequest['thresholds'],
): { verdict: CapacityVerdict; reason: string } {
  if (run.status === 'cancelled') {
    return { verdict: 'cancelled', reason: 'Operator cancelled the active bounded investigation.' };
  }
  const required = Math.max(10, Math.ceil(requestedRps * CAPACITY_SECONDS * 0.8));
  if (run.metrics.requestCount < required) {
    return {
      verdict: 'insufficient_evidence',
      reason: `Only ${run.metrics.requestCount} completed requests; at least ${required} are required to assess this stage.`,
    };
  }
  if (!Number.isFinite(run.metrics.latencyMs.p95) || !Number.isFinite(run.metrics.errorRatePercent)) {
    return { verdict: 'insufficient_evidence', reason: 'Missing or non-finite measured latency/error evidence.' };
  }
  const pass = run.metrics.latencyMs.p95 < thresholds.p95Ms &&
    run.metrics.errorRatePercent < thresholds.errorRatePercent;
  return {
    verdict: pass ? 'pass' : 'fail',
    reason: pass
      ? 'Observed p95 latency and error rate were strictly below both configured thresholds.'
      : 'Observed p95 latency or error rate met or exceeded a configured threshold.',
  };
}
