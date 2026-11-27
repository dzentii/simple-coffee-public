import { NextFunction, Request, Response } from 'express';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { logger } from '../../utils/logger';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length'
]);

const hasRequestBody = (method: string): boolean => !['GET', 'HEAD'].includes(method.toUpperCase());

const toFetchBody = (req: Request): any => {
  if (!hasRequestBody(req.method)) {
    return undefined;
  }

  if (req.body === undefined || req.body === null) {
    return undefined;
  }

  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    return req.body;
  }

  return JSON.stringify(req.body);
};

export const createProxyMiddleware = (targetBaseUrl: string) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetUrl = new URL(req.originalUrl, targetBaseUrl);
      const headers = new Headers();
      const abortController = new AbortController();
      const abortUpstreamRequest = () => {
        abortController.abort();
      };

      req.once('close', abortUpstreamRequest);

      try {
        for (const [headerName, headerValue] of Object.entries(req.headers)) {
          if (!headerValue) {
            continue;
          }

          if (HOP_BY_HOP_HEADERS.has(headerName.toLowerCase())) {
            continue;
          }

          if (Array.isArray(headerValue)) {
            for (const value of headerValue) {
              headers.append(headerName, value);
            }
          } else {
            headers.set(headerName, headerValue);
          }
        }

        const body = toFetchBody(req);
        if (body && !headers.has('content-type')) {
          headers.set('content-type', 'application/json');
        }

        const upstreamResponse = await fetch(targetUrl, {
          method: req.method,
          headers,
          body,
          redirect: 'manual',
          signal: abortController.signal
        });

        res.status(upstreamResponse.status);

        upstreamResponse.headers.forEach((value, headerName) => {
          if (HOP_BY_HOP_HEADERS.has(headerName.toLowerCase())) {
            return;
          }

          res.setHeader(headerName, value);
        });

        if (!upstreamResponse.body) {
          res.end();
          return;
        }

        await pipeline(Readable.fromWeb(upstreamResponse.body as any), res);
      } finally {
        req.off('close', abortUpstreamRequest);
      }
    } catch (error) {
      if (
        req.destroyed ||
        res.destroyed ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        return;
      }

      logger.error('gateway_proxy_error', {
        path: req.originalUrl,
        method: req.method,
        error
      });

      if (!res.headersSent) {
        res.status(502).json({
          success: false,
          message: 'Bad gateway'
        });
      } else {
        next(error);
      }
    }
  };
};
