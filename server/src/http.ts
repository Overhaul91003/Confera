import type { RequestHandler } from 'express';
import type { z } from 'zod';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? 'Invalid request');
  return result.data;
}

/** SameSite cookies stop most cross-site requests; checking Origin covers the rest. */
export const sameOriginOnly = (allowedOrigin: string): RequestHandler => (req, _res, next) => {
  const origin = req.get('origin');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== allowedOrigin) {
    throw new HttpError(403, 'Cross-origin request refused');
  }
  next();
};
