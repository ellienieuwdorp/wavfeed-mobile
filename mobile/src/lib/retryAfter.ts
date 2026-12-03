import { SECOND_MS } from './time';

/** The wait a `Retry-After` names, in seconds or as an HTTP date; 0 when it names none. */
export function retryAfterMs(header: string | null, nowMs: number): number {
  const text = header?.trim() ?? '';
  if (/^\d+$/.test(text)) return Number(text) * SECOND_MS;
  const until = Date.parse(text);
  return Number.isFinite(until) ? Math.max(0, until - nowMs) : 0;
}
