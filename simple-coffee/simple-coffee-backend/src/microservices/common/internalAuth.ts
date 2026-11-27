import { NextFunction, Request, Response } from 'express';
import {
  INTERNAL_SERVICE_TOKEN_HEADER,
  isInternalTokenValid
} from './internalToken';

export const internalAuth = (req: Request, res: Response, next: NextFunction) => {
  const providedToken = req.header(INTERNAL_SERVICE_TOKEN_HEADER) || undefined;
  if (!isInternalTokenValid(providedToken)) {
    return res.status(401).json({
      success: false,
      message: 'Invalid internal service token'
    });
  }

  return next();
};
