import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler } from 'express';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

type LogLevel = 'info' | 'warn' | 'error';

const LEVEL_WRITER: Record<LogLevel, (line: string) => void> = {
  info: (line) => console.info(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

/**
 * Emits one searchable JSON line per event so operators can pipe logs into
 * any aggregator and filter by requestId, method, path, or status without
 * extra dependencies (keeps `npm audit` at zero new packages).
 */
export function logEvent(
  level: LogLevel,
  msg: string,
  fields: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    msg,
    ...fields,
  });
  LEVEL_WRITER[level](line);
}

/** Upstream request IDs are only accepted in this safe, log-friendly shape. */
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Picks the request ID to log. An upstream `X-Request-Id` is echoed only
 * when a reverse proxy is explicitly trusted (TRUST_PROXY) and the value has
 * a safe shape; otherwise a direct client could choose the IDs written into
 * operator logs. Every other request gets a fresh UUID.
 */
function resolveRequestId(
  incoming: string | string[] | undefined,
  trustIncomingId: boolean,
): string {
  if (!trustIncomingId) return randomUUID();
  const candidate = (Array.isArray(incoming) ? incoming[0] : incoming)?.trim();
  return candidate && SAFE_REQUEST_ID_RE.test(candidate)
    ? candidate
    : randomUUID();
}

/**
 * Assigns a per-request ID and logs a completion line with status and
 * duration.
 */
export function requestLoggingMiddleware({
  trustIncomingId = false,
}: { trustIncomingId?: boolean } = {}): RequestHandler {
  return (req: Request, res, next) => {
    const startedAt = process.hrtime.bigint();
    req.requestId = resolveRequestId(
      req.headers['x-request-id'],
      trustIncomingId,
    );
    res.setHeader('X-Request-Id', req.requestId);

    res.on('finish', () => {
      const durationMs =
        Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const status = res.statusCode;
      const level: LogLevel =
        status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
      logEvent(level, 'http_request', {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        status,
        durationMs: Math.round(durationMs * 10) / 10,
      });
    });

    next();
  };
}
