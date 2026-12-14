import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  ServiceError,
  classifyDatabaseError,
  extractErrorCode,
  extractErrorMessage,
} from '../../utils/errors.js';

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: 'Endpoint not found',
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) {
    return;
  }

  const requestId = crypto.randomBytes(4).toString('hex');

  if (err instanceof ServiceError) {
    console.warn(
      `[api:${requestId}] ServiceError ${err.statusCode} ${err.code} on ${req.method} ${req.originalUrl}: ${err.message}`
    );
    res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Input tidak valid. Periksa kembali data yang dikirim.',
      details: err.flatten().fieldErrors,
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'Payload JSON tidak valid.',
    });
    return;
  }

  const dbInfo = classifyDatabaseError(err);
  if (dbInfo.isDatabaseError) {
    console.error(
      `[api:${requestId}] DatabaseError (${dbInfo.rawCode}) on ${req.method} ${req.originalUrl}: ${extractErrorMessage(err)}`
    );
    res.status(dbInfo.statusCode).json({
      error: dbInfo.code,
      message: dbInfo.message,
      requestId,
    });
    return;
  }

  const code = extractErrorCode(err);
  const message = extractErrorMessage(err);
  console.error(
    `[api:${requestId}] Unhandled error on ${req.method} ${req.originalUrl}${code ? ` [${code}]` : ''}: ${message}`,
    err instanceof Error && err.stack ? `\n${err.stack}` : ''
  );

  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'Terjadi kesalahan internal pada server. Periksa log backend dengan kode referensi ini.',
    requestId,
  });
}
