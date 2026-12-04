import { randomUUID } from 'node:crypto';
import type { TestPlan } from '../ai/schemas.js';
import { runBoundedExperiment, type RunMetrics } from '../experiments/runner.js';
import type { AppRunRequest, LocalTargetConfig } from './contracts.js';
import { appRunRequestSchema } from './contracts.js';
import { CAPACITY_RATES, CAPACITY_SECONDS, CAPACITY_WORKERS, CAPACITY_MAX_STARTS, capacityLimitations, evaluateCapacityStage, type CapacityStage, type CapacityReport, type CapacityRequest } from './capacity.js';

export type ApplicationRun = {
  id: string;
  targetId: 'my-local-api';
  targetName: string;
  recordedAt: string;
  status: 'completed' | 'cancelled';
  plan: TestPlan;
  executionMode: 'authorized_loopback_http_get';
  metrics: RunMetrics;
};

export type ApplicationComparison = {
  beforeRunId: string;
  afterRunId: string;
  beforeP95Ms: number;
  afterP95Ms: number;
  p95DeltaMs: number;
  p95ReductionPercent: number | null;
  beforeRps: number;
  afterRps: number;
  beforeErrorRatePercent: number;
  afterErrorRatePercent: number;
  conclusion: 'descriptive_observation_only';
  note: string;
};

function samePlan(a: TestPlan, b: TestPlan) {
  return a.scenario === b.scenario &&
    a.concurrency === b.concurrency &&
    a.durationSeconds === b.durationSeconds &&
    a.requestsPerSecond === b.requestsPerSecond &&
    a.metricFocus === b.metricFocus;
}

export class ApplicationTestService {
  private readonly records = new Map<string, ApplicationRun>();
  private activeController?: AbortController;
  private capacityState: {
    active: boolean;
    currentRps: number | null;
    stages: CapacityStage[];
    report: CapacityReport | null;
  } = { active: false, currentRps: null, stages: [], report: null };

  capacityStatus() {
    return {
      active: this.capacityState.active,
      currentRps: this.capacityState.currentRps,
      completedStages: [...this.capacityState.stages],
      report: this.capacityState.report,
    };
  }

  constructor(readonly config?: LocalTargetConfig) {}

  get active() { return Boolean(this.activeController); }
  get enabled() { return Boolean(this.config); }

  cancel(): boolean {
    if (!this.activeController) return false;
    this.activeController.abort();
    return true;
  }

  async close() { this.cancel(); }

  list() { return [...this.records.values()].reverse(); }
  get(id: string) { return this.records.get(id); }

  private async executeWithController(request: AppRunRequest, controller: AbortController): Promise<ApplicationRun> {
    // The target is fixed by the operator at startup, and never passed in the plan.
    const result = await runBoundedExperiment(
      request.plan,
      'optimized',
      async () => {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]);
        const response = await fetch(this.config!.url, {
          method: 'GET',
          redirect: 'manual',
          headers: { 'X-LoadPilot-Test': 'authorized-loopback' },
          cache: 'no-store',
          signal,
        });
        try {
          // 3xx must not look successful: redirects are never followed.
          return { statusCode: response.status >= 300 && response.status < 400 ? 502 : response.status };
        } finally {
          await response.body?.cancel();
        }
      },
      { signal: controller.signal },
    );

    const record: ApplicationRun = {
      id: randomUUID(),
      targetId: 'my-local-api',
      targetName: this.config!.displayName,
      recordedAt: new Date().toISOString(),
      status: result.cancelled ? 'cancelled' : 'completed',
      executionMode: 'authorized_loopback_http_get',
      plan: { ...request.plan },
      metrics: result.metrics,
    };
    this.records.set(record.id, record);
    while (this.records.size > 12) {
      const firstId = this.records.keys().next().value;
      if (firstId) this.records.delete(firstId);
    }
    return record;
  }

  async run(request: AppRunRequest): Promise<ApplicationRun | null> {
    if (!this.config) throw new Error('Local application target is not configured');
    if (this.activeController) return null;
    const controller = new AbortController();
    this.activeController = controller;
    try {
      return await this.executeWithController(request, controller);
    } finally {
      this.activeController = undefined;
    }
  }

  /** One explicit operator approval covers the full, fixed, bounded stage series. */
  async discoverCapacity(request: CapacityRequest): Promise<CapacityReport | null> {
    if (!this.config) throw new Error('Local application target is not configured');
    if (this.activeController) return null;
    const controller = new AbortController();
    this.activeController = controller;
    const startedAt = new Date().toISOString();
    const stages: CapacityStage[] = [];
    let totalRequestStarts = 0;
    this.capacityState = { active: true, currentRps: null, stages: [], report: null };
    try {
      for (const rate of CAPACITY_RATES) {
        if (controller.signal.aborted) break;
        // The complete proposed stage must fit inside the remaining request budget.
        if (totalRequestStarts + rate * CAPACITY_SECONDS > CAPACITY_MAX_STARTS) {
          throw new Error('Capacity request-start budget exceeded');
        }
        this.capacityState.currentRps = rate;
        const plan = appRunRequestSchema.parse({
          targetId: 'my-local-api',
          plan: {
            scenario: 'baseline',
            concurrency: CAPACITY_WORKERS,
            durationSeconds: CAPACITY_SECONDS,
            requestsPerSecond: rate,
            metricFocus: 'latency',
            hypothesis: 'Measure the approved local GET endpoint under bounded capacity discovery traffic.',
          },
        });
        const stageStartedAt = new Date().toISOString();
        const run = await this.executeWithController(plan, controller);
        totalRequestStarts += run.metrics.requestCount;
        if (totalRequestStarts > CAPACITY_MAX_STARTS) {
          throw new Error('Capacity request-start budget exceeded');
        }
        const result = evaluateCapacityStage(run, rate, request.thresholds);
        const stage: CapacityStage = {
          stageNumber: stages.length + 1,
          requestedRps: rate,
          durationSeconds: CAPACITY_SECONDS,
          workers: CAPACITY_WORKERS,
          maximumStarts: rate * CAPACITY_SECONDS,
          startedAt: stageStartedAt,
          completedAt: new Date().toISOString(),
          ...result,
          run,
        };
        stages.push(stage);
        this.capacityState.stages = [...stages];
        if (result.verdict !== 'pass') break;
      }

      const highestPassingRps = [...stages].reverse().find(s => s.verdict === 'pass')?.requestedRps ?? null;
      const last = stages.at(-1);
      const cancelled = controller.signal.aborted || last?.verdict === 'cancelled';
      const allPassed = stages.length === CAPACITY_RATES.length && stages.every(s => s.verdict === 'pass');
      const conclusion = cancelled
        ? 'Capacity discovery was cancelled; incomplete stages are not evidence of capacity.'
        : allPassed
          ? 'This local endpoint passed the configured criteria up to 10 request starts/s in this test.'
          : highestPassingRps !== null
            ? 'The highest passing tested stage was ' + highestPassingRps + ' request starts/s. This is not an exact breaking point.'
            : 'No stage satisfied the configured criteria with sufficient evidence; no supported capacity can be reported.';
      const report: CapacityReport = {
        schemaVersion: 'loadpilot.local-capacity.v1',
        executionMode: 'authorized_loopback_http_get',
        target: { name: this.config.displayName, method: 'GET', path: new URL(this.config.url).pathname },
        startedAt, completedAt: new Date().toISOString(),
        status: cancelled ? 'cancelled' : 'completed',
        thresholds: { ...request.thresholds },
        limits: {
          stageRates: [...CAPACITY_RATES],
          durationSecondsPerStage: CAPACITY_SECONDS,
          workers: CAPACITY_WORKERS,
          maximumTotalStarts: CAPACITY_MAX_STARTS,
        },
        stages, totalRequestStarts, highestPassingRps, conclusion,
        limitations: [...capacityLimitations],
      };
      this.capacityState = { active: false, currentRps: null, stages: [...stages], report };
      return report;
    } finally {
      this.capacityState.active = false;
      this.capacityState.currentRps = null;
      this.activeController = undefined;
    }
  }

  compare(beforeRunId: string, afterRunId: string): ApplicationComparison | null {
    const before = this.records.get(beforeRunId);
    const after = this.records.get(afterRunId);
    if (!before || !after ||
        beforeRunId === afterRunId ||
        before.status !== 'completed' || after.status !== 'completed' ||
        before.targetId !== after.targetId ||
        !samePlan(before.plan, after.plan) ||
        Date.parse(before.recordedAt) > Date.parse(after.recordedAt)) return null;

    const rounded = (n: number) => Math.round(n * 100) / 100;
    const a = before.metrics.latencyMs.p95;
    const b = after.metrics.latencyMs.p95;
    return {
      beforeRunId, afterRunId,
      beforeP95Ms: a, afterP95Ms: b,
      p95DeltaMs: rounded(b - a),
      p95ReductionPercent: a > 0 ? rounded((a - b) / a * 100) : null,
      beforeRps: before.metrics.observedRps,
      afterRps: after.metrics.observedRps,
      beforeErrorRatePercent: before.metrics.errorRatePercent,
      afterErrorRatePercent: after.metrics.errorRatePercent,
      conclusion: 'descriptive_observation_only',
      note: 'The endpoint and plan match, but the runs are not randomized. Do not attribute a latency difference to a particular code change without separate controls.',
    };
  }
}
