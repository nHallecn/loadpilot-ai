import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { validateLocalTarget, appRunRequestSchema } from '../src/app-testing/contracts.js';
import { ApplicationTestService, type ApplicationRun } from '../src/app-testing/service.js';
import { CAPACITY_MAX_STARTS, CAPACITY_RATES, capacityRequestSchema, evaluateCapacityStage } from '../src/app-testing/capacity.js';

const token = 'capacity-test-backend-token-12345678';
const headers = { authorization: 'Bearer ' + token };
const approval = {
  targetId: 'my-local-api',
  authorization: 'I_AUTHORIZE_LOCAL_CAPACITY_TEST',
  thresholds: { p95Ms: 500, errorRatePercent: 1 },
};

const sampleRun = (overrides: Partial<ApplicationRun> = {}): ApplicationRun => ({
  id: 'fixed-test-id',
  targetId: 'my-local-api', targetName: 'Fixture',
  recordedAt: '2026-12-02T00:00:00.000Z',
  status: 'completed', executionMode: 'authorized_loopback_http_get',
  plan: appRunRequestSchema.parse({
    targetId: 'my-local-api',
    plan: {
      scenario: 'baseline', concurrency: 4, durationSeconds: 10,
      requestsPerSecond: 3, metricFocus: 'latency',
      hypothesis: 'Measure an authorized local read-only performance endpoint.',
    },
  }).plan,
  metrics: {
    requestCount: 30, successCount: 30, errorCount: 0, errorRatePercent: 0,
    durationMs: 10000, observedRps: 3,
    latencyMs: { min: 2, p50: 4, p95: 20, p99: 30, max: 40, mean: 7 },
    latencySamplesMs: Array(30).fill(10),
  },
  ...overrides,
});

describe('capacity stage contracts and deterministic evidence', () => {
  it('requires explicit authorization and rejects URL overrides and invalid thresholds', () => {
    expect(capacityRequestSchema.safeParse(approval).success).toBe(true);
    for (const overrides of [
      { ...approval, authorization: 'yes' },
      { ...approval, url: 'https://example.org' },
      { ...approval, method: 'POST' },
      { ...approval, targetId: 'other-server' },
      { ...approval, thresholds: { p95Ms: 0, errorRatePercent: 1 } },
      { ...approval, thresholds: { p95Ms: 500, errorRatePercent: -1 } },
      { ...approval, thresholds: { p95Ms: 500, errorRatePercent: 101 } },
    ]) expect(capacityRequestSchema.safeParse(overrides).success).toBe(false);
    expect(CAPACITY_RATES.reduce((total, rate) => total + rate * 10, 0)).toBe(CAPACITY_MAX_STARTS);
  });

  it('reserves pass for adequate samples strictly below thresholds', () => {
    expect(evaluateCapacityStage(sampleRun(), 3, approval.thresholds).verdict).toBe('pass');
    const slow = sampleRun({ metrics: { ...sampleRun().metrics, latencyMs: { ...sampleRun().metrics.latencyMs, p95: 500 } } });
    expect(evaluateCapacityStage(slow, 3, approval.thresholds).verdict).toBe('fail');
    const failing = sampleRun({ metrics: { ...sampleRun().metrics, errorRatePercent: 1, errorCount: 1 } });
    expect(evaluateCapacityStage(failing, 3, approval.thresholds).verdict).toBe('fail');
    const insufficient = sampleRun({ metrics: { ...sampleRun().metrics, requestCount: 5, successCount: 5 } });
    expect(evaluateCapacityStage(insufficient, 3, approval.thresholds).verdict).toBe('insufficient_evidence');
    expect(evaluateCapacityStage(sampleRun({status:'cancelled'}), 3, approval.thresholds).verdict).toBe('cancelled');
  });
});

describe('authenticated, real local HTTP capacity discovery', () => {
  let server: Server;
  let app: ReturnType<typeof buildApp>;
  let hitCount = 0;
  beforeAll(async () => {
    server = createServer((_req, res) => {
      hitCount++;
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ok:true}));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing local test port');
    const service = new ApplicationTestService(validateLocalTarget('http://127.0.0.1:' + address.port + '/read', 'Capacity Fixture'));
    app = buildApp({ demoToken: token, applicationService: service });
  });
  afterAll(async () => {
    if (app) await app.close();
    if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
  });

  it('rejects unauthorized execution and unsafe payloads without making requests', async () => {
    const firstHits = hitCount;
    expect((await app.inject({method:'GET',url:'/applications/capacity/status'})).statusCode).toBe(401);
    expect((await app.inject({method:'POST',url:'/applications/capacity/run',payload:approval})).statusCode).toBe(401);
    for (const payload of [
      {...approval, authorization:'no'},
      {...approval, url:'https://remote.example/api'},
      {...approval, thresholds:{p95Ms:-1,errorRatePercent:1}},
    ]) {
      expect((await app.inject({method:'POST',url:'/applications/capacity/run',headers,payload})).statusCode).toBe(400);
    }
    expect(hitCount).toBe(firstHits);
  });

  it('locks out overlapping tests, exposes safe progress, and stops immediately on cancellation', async () => {
    const pending = app.inject({method:'POST',url:'/applications/capacity/run',headers,payload:approval});
    let active = false;
    for (let i = 0; i < 30; i++) {
      const state = await app.inject({method:'GET',url:'/applications/capacity/status',headers});
      if (state.json().active && state.json().currentRps === 3) { active = true; break; }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    expect(active).toBe(true);
    const blocked = await app.inject({method:'POST',url:'/applications/run',headers,payload: {
      targetId:'my-local-api',
      plan: { scenario:'baseline',concurrency:2,durationSeconds:5,requestsPerSecond:3,metricFocus:'latency',hypothesis:'Inspect an authorized local GET endpoint.' },
    }});
    expect(blocked.statusCode).toBe(409);
    const cancel = await app.inject({method:'DELETE',url:'/applications/active',headers});
    expect(cancel.statusCode).toBe(202);
    const finished = await pending;
    expect(finished.statusCode).toBe(200);
    expect(finished.json().status).toBe('cancelled');
    expect(finished.json().stages).toHaveLength(1);
    expect(finished.json().stages[0].verdict).toBe('cancelled');
    expect(finished.json().highestPassingRps).toBeNull();
    expect(finished.json().totalRequestStarts).toBeLessThanOrEqual(CAPACITY_MAX_STARTS);
    const state = await app.inject({method:'GET',url:'/applications/capacity/status',headers});
    expect(state.json().active).toBe(false);
  }, 8000);

  it('stops at the first failed real stage and does not claim an exact breaking point', async () => {
    const response = await app.inject({method:'POST',url:'/applications/capacity/run',headers,payload:{
      ...approval, thresholds:{p95Ms:1,errorRatePercent:1},
    }});
    expect(response.statusCode).toBe(200);
    const report = response.json();
    expect(report.stages).toHaveLength(1);
    expect(report.stages[0].requestedRps).toBe(3);
    expect(report.stages[0].verdict).toBe('fail');
    expect(report.highestPassingRps).toBeNull();
    expect(report.totalRequestStarts).toBeLessThanOrEqual(30);
    expect(report.conclusion).not.toMatch(/maximum users|exact breaking/i);
    expect(JSON.stringify(report)).not.toContain(token);
    expect(report.target).toEqual({name:'Capacity Fixture',method:'GET',path:'/read'});
  }, 16000);

  it('reports the highest passing rate only after three real, passing stages', async () => {
    const response = await app.inject({method:'POST',url:'/applications/capacity/run',headers,payload:{
      ...approval, thresholds:{p95Ms:5000,errorRatePercent:100},
    }});
    expect(response.statusCode).toBe(200);
    const report = response.json();
    expect(report.schemaVersion).toBe('loadpilot.local-capacity.v1');
    expect(report.stages).toHaveLength(3);
    expect(report.stages.map((stage: {verdict:string})=>stage.verdict)).toEqual(['pass','pass','pass']);
    expect(report.highestPassingRps).toBe(10);
    expect(report.totalRequestStarts).toBeLessThanOrEqual(190);
    expect(report.totalRequestStarts).toBeGreaterThan(140);
    expect(report.conclusion).toMatch(/passed.*up to 10 request starts\/s/i);
    expect(report.limitations.join(' ')).toMatch(/not a production capacity/i);
  }, 43000);
});
