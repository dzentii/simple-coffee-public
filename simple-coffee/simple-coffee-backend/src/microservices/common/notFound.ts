import { Request, Response } from 'express';

export const notFoundHandler = (req: Request, res: Response) => {
  if (req.accepts('json')) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint not found',
      path: req.originalUrl
    });
  }

  return res.status(404).type('txt').send('Not found');
};
