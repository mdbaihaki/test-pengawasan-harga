import { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';

export const validateRequest = (req: Request, res: Response, next: NextFunction) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      errors: errors.array(),
      message: 'Validation failed',
    });
  }
  
  return next();
};

export const validatePagination = (req: Request, res: Response, next: NextFunction) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 20;
  
  if (page < 1) {
    return res.status(400).json({
      success: false,
      error: 'Page must be greater than 0',
    });
  }
  
  if (limit < 1 || limit > 100) {
    return res.status(400).json({
      success: false,
      error: 'Limit must be between 1 and 100',
    });
  }
  
  req.pagination = { page, limit };
  return next();
};

export const validateDateRange = (req: Request, res: Response, next: NextFunction) => {
  const dateFrom = req.query.date_from ? new Date(req.query.date_from as string) : undefined;
  const dateTo = req.query.date_to ? new Date(req.query.date_to as string) : undefined;
  
  if (dateFrom && isNaN(dateFrom.getTime())) {
    return res.status(400).json({
      success: false,
      error: 'Invalid date_from format. Use ISO 8601 format',
    });
  }
  
  if (dateTo && isNaN(dateTo.getTime())) {
    return res.status(400).json({
      success: false,
      error: 'Invalid date_to format. Use ISO 8601 format',
    });
  }
  
  if (dateFrom && dateTo && dateFrom > dateTo) {
    return res.status(400).json({
      success: false,
      error: 'date_from must be before date_to',
    });
  }
  
  req.dateRange = { dateFrom, dateTo };
  return next();
};

// Extend Express Request type
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      pagination?: {
        page: number;
        limit: number;
      };
      dateRange?: {
        dateFrom?: Date;
        dateTo?: Date;
      };
    }
  }
}