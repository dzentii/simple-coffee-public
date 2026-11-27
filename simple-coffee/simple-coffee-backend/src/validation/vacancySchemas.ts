import Joi from 'joi';

const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

const objectIdSchema = Joi.string()
  .hex()
  .length(24)
  .messages({
    'string.hex': 'ID должен быть в hex формате',
    'string.length': 'ID должен содержать 24 символа'
  });

export const createVacancySchema = Joi.object({
  coffeeShop: objectIdSchema.optional().messages({
    'string.hex': 'ID кофейни должен быть в hex формате',
    'string.length': 'ID кофейни должен содержать 24 символа'
  }),
  date: Joi.date().iso().required().messages({
    'date.base': 'Дата должна быть в формате ISO 8601',
    'any.required': 'Дата обязательна'
  }),
  startTime: Joi.string().regex(timeRegex).required().messages({
    'any.required': 'Время начала обязательно',
    'string.pattern.base': 'Время начала должно быть в формате HH:MM'
  }),
  endTime: Joi.string().regex(timeRegex).required().messages({
    'any.required': 'Время окончания обязательно',
    'string.pattern.base': 'Время окончания должно быть в формате HH:MM'
  }),
  peopleNeeded: Joi.number().integer().min(1).max(50).required().messages({
    'number.base': 'Количество людей должно быть числом',
    'number.integer': 'Количество людей должно быть целым числом',
    'number.min': 'Нужно минимум 1 человека',
    'number.max': 'Максимум 50 человек'
  }),
  roleNeeded: Joi.string().valid('barista', 'manager').required().messages({
    'any.only': 'Роль должна быть barista или manager',
    'any.required': 'Роль обязательна'
  }),
  contact: Joi.string().trim().min(2).max(200).required().messages({
    'string.min': 'Контакт должен содержать минимум 2 символа',
    'string.max': 'Контакт не может превышать 200 символов',
    'any.required': 'Контакт обязателен'
  })
});

export const queryVacanciesSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(200).default(20),
  coffeeShop: objectIdSchema.optional(),
  dateFrom: Joi.date().iso().optional(),
  dateTo: Joi.date().iso().optional(),
  state: Joi.string()
    .valid('open', 'candidate_found', 'filled', 'cancelled', 'deleted')
    .optional(),
  roleNeeded: Joi.string().valid('barista', 'manager').optional(),
  includeDeleted: Joi.boolean().optional()
});

export const searchVacancyCandidatesSchema = Joi.object({
  query: Joi.string().trim().min(2).max(100).required().messages({
    'string.min': 'Запрос должен содержать минимум 2 символа',
    'string.max': 'Запрос не может превышать 100 символов',
    'any.required': 'Поисковая строка обязательна'
  }),
  role: Joi.string().valid('barista', 'manager').optional(),
  coffeeShopId: objectIdSchema.required().messages({
    'any.required': 'ID кофейни обязателен',
    'string.hex': 'ID кофейни должен быть в hex формате',
    'string.length': 'ID кофейни должен содержать 24 символа'
  }),
  limit: Joi.number().integer().min(1).max(15).default(15)
});

export const assignVacancyCandidatesSchema = Joi.object({
  candidates: Joi.array()
    .items(
      Joi.object({
        userId: objectIdSchema.required().messages({
          'any.required': 'ID сотрудника обязателен'
        }),
        contact: Joi.string().trim().min(2).max(200).required().messages({
          'string.min': 'Контакт должен содержать минимум 2 символа',
          'string.max': 'Контакт не может превышать 200 символов',
          'any.required': 'Контакт обязателен'
        })
      })
    )
    .min(1)
    .max(15)
    .required()
    .messages({
      'array.min': 'Нужно указать хотя бы одного кандидата',
      'array.max': 'Нельзя добавить больше 15 кандидатов за раз'
    })
});

export const vacancyIdSchema = Joi.object({
  id: objectIdSchema.required()
});

export const assignmentIdSchema = Joi.object({
  id: objectIdSchema.required(),
  assignmentId: objectIdSchema.required()
});

export const deleteVacancySchema = Joi.object({
  reason: Joi.string().trim().min(2).max(500).optional().messages({
    'string.min': 'Причина отмены должна содержать минимум 2 символа',
    'string.max': 'Причина отмены не может превышать 500 символов'
  })
}).optional();

export const queryMoonlightingSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(200).default(50),
  coffeeShop: objectIdSchema.optional(),
  dateFrom: Joi.date().iso().optional(),
  dateTo: Joi.date().iso().optional()
});
