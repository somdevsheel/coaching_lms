import {
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { Public } from '../common/auth/decorators';
import { AppConfig } from '../config/app-config.service';

/** One registry per process (Nest apps can be created several times, e.g. in tests). */
let metrics: { registry: Registry; http: Histogram<string>; errors: Counter<string> } | undefined;

export function processMetrics() {
  if (!metrics) {
    const registry = new Registry();
    collectDefaultMetrics({ register: registry });
    metrics = {
      registry,
      http: new Histogram({
        name: 'http_request_duration_seconds',
        help: 'HTTP request latency by route pattern',
        labelNames: ['method', 'route', 'status'],
        buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
        registers: [registry],
      }),
      errors: new Counter({
        name: 'http_server_errors_total',
        help: 'Responses with a 5xx status',
        labelNames: ['method', 'route'],
        registers: [registry],
      }),
    };
  }
  return metrics;
}

/**
 * Records every request, including ones rejected by guards. Labels use the matched route
 * pattern (e.g. /api/v1/students/:id), never the raw URL, so ids cannot explode cardinality.
 */
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const m = processMetrics();
    const route = req.route?.path ? `${req.baseUrl}${req.route.path as string}` : 'unmatched';
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    m.http.observe({ method: req.method, route, status: String(res.statusCode) }, seconds);
    if (res.statusCode >= 500) m.errors.inc({ method: req.method, route });
  });
  next();
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Prometheus scrape endpoint. Disabled (404) unless METRICS_TOKEN is set; scrapers send it as a bearer token. */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller({ path: 'metrics', version: '1' })
export class MetricsController {
  constructor(private readonly config: AppConfig) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(@Headers('authorization') authorization?: string): Promise<string> {
    const token = this.config.get('METRICS_TOKEN');
    if (!token) throw new NotFoundException();
    const given = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!timingSafeEqual(digest(given), digest(token))) throw new UnauthorizedException();
    return processMetrics().registry.metrics();
  }
}
