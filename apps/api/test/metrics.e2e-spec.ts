import { createTestApp, type TestApp } from './helpers';

describe('Prometheus metrics (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('requires the scrape token and labels requests by route pattern', async () => {
    await t.http.get('/api/v1/health/live');
    await t.http.get('/api/v1/students/00000000-0000-4000-8000-000000000000');
    expect((await t.http.get('/api/v1/metrics')).status).toBe(401);
    expect(
      (await t.http.get('/api/v1/metrics').set('Authorization', 'Bearer wrong-token-000000'))
        .status,
    ).toBe(401);
    const res = await t.http
      .get('/api/v1/metrics')
      .set('Authorization', 'Bearer test-metrics-token-0123456789');
    expect(res.status).toBe(200);
    expect(res.text).toContain('process_cpu_user_seconds_total');
    expect(res.text).toMatch(
      /http_request_duration_seconds_count\{method="GET",route="\/api\/v1\/health\/live",status="200"\}/,
    );
    // Unauthenticated hit on a parameterised route: labelled by pattern, never by id.
    expect(res.text).toContain('route="/api/v1/students/:id",status="401"');
    expect(res.text).not.toContain('00000000-0000-4000');
  });
});
