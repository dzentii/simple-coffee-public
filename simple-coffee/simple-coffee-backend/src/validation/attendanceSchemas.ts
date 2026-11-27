import Joi from 'joi';

const objectIdSchema = Joi.string().hex().length(24).messages({
  'string.hex': 'ID должен быть в hex формате',
  'string.length': 'ID должен содержать 24 символа'
});

export const shiftAttendanceActionSchema = Joi.object({
  shiftId: objectIdSchema.required().messages({
    'any.required': 'ID смены обязателен'
  })
});

export const queryMyAttendanceSchema = Joi.object({
  dateFrom: Joi.date().iso().optional().description('Начальная дата периода (ISO)'),
  dateTo: Joi.date().iso().optional().description('Конечная дата периода (ISO)')
});

export const queryAttendanceListSchema = Joi.object({
  dateFrom: Joi.date().iso().optional().description('Начальная дата периода (ISO)'),
  dateTo: Joi.date().iso().optional().description('Конечная дата периода (ISO)'),
  coffeeShop: objectIdSchema.optional().description('ID кофейни'),
  user: objectIdSchema.optional().description('ID сотрудника')
});

export const queryAttendanceSummarySchema = Joi.object({
  dateFrom: Joi.date().iso().optional().description('Начальная дата периода (ISO)'),
  dateTo: Joi.date().iso().optional().description('Конечная дата периода (ISO)'),
  attendanceScope: Joi.string()
    .valid('all', 'home', 'other')
    .optional()
    .description('Фильтр attendance: all, home или other')
});
