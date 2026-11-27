import Joi from 'joi';

const ddmmyyyyDatePattern = /^\d{2}:\d{2}:\d{4}$/;
const objectIdListPattern = /^[a-fA-F0-9]{24}(,[a-fA-F0-9]{24})+$/;
const staffDateSchema = Joi.alternatives()
  .try(
    Joi.date().iso(),
    Joi.string().pattern(ddmmyyyyDatePattern)
  )
  .allow(null)
  .messages({
    'alternatives.match': 'Дата должна быть в формате ISO или DD:MM:YYYY',
    'string.pattern.base': 'Дата должна быть в формате DD:MM:YYYY'
  });

const medicalCertificatesSchema = Joi.array()
  .items(
    Joi.object({
      name: Joi.string()
        .trim()
        .min(1)
        .max(120)
        .required()
        .messages({
          'any.required': 'Название справки обязательно',
          'string.min': 'Название справки не может быть пустым',
          'string.max': 'Название справки не может превышать 120 символов'
        }),
      date: staffDateSchema.required()
    })
  )
  .max(20)
  .optional()
  .allow(null);

const multiStringFilterSchema = Joi.alternatives()
  .try(
    Joi.string().trim().min(1).max(100),
    Joi.array().items(Joi.string().trim().min(1).max(100)).min(1)
  )
  .messages({
    'alternatives.match': 'Фильтр должен быть строкой или массивом строк'
  });

const medicalBookStatusSchema = Joi.string()
  .valid('Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум')
  .optional()
  .allow(null, '')
  .messages({
    'any.only':
      'Статус медкнижки должен быть одним из: Пройден, Выдано направление, Просрочен, Сан.Минимум'
  });

export const createUserSchema = Joi.object({
  email: Joi.string()
    .email()
    .required()
    .messages({
      'string.email': 'Некорректный формат email',
      'any.required': 'Email обязателен для заполнения'
    }),
  moodleId: Joi.number()
    .integer()
    .positive()
    .optional()
    .messages({
      'number.base': 'Moodle ID должен быть числом',
      'number.integer': 'Moodle ID должен быть целым числом',
      'number.positive': 'Moodle ID должен быть положительным числом'
    }),
  password: Joi.string()
    .min(6)
    .optional()
    .messages({
      'string.min': 'Пароль должен содержать минимум 6 символов'
    }),
  fullName: Joi.string()
    .min(2)
    .max(100)
    .required()
    .messages({
      'string.min': 'ФИО должно содержать минимум 2 символа',
      'string.max': 'ФИО должно содержать максимум 100 символов',
      'any.required': 'ФИО обязательно для заполнения'
    }),
  lastName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Фамилия не может превышать 100 символов'
    }),
  firstName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Имя не может превышать 100 символов'
    }),
  patronymic: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Отчество не может превышать 100 символов'
    }),
  birthDate: staffDateSchema.optional(),
  phone: Joi.string()
    .trim()
    .max(30)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер телефона не может превышать 30 символов'
    }),
  medicalBookNumber: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер медкнижки не может превышать 100 символов'
    }),
  role: Joi.string()
    .valid('barista', 'manager', 'supervisor', 'admin')
    .optional()
    .default('barista')
    .messages({
      'any.only': 'Роль должна быть одной из: barista, manager, supervisor, admin'
    }),
  coffeeShop: Joi.string()
    .hex()
    .length(24)
    .optional()
    .allow(null)
    .messages({
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа'
    }),
  hourlyRate: Joi.number()
    .min(0)
    .optional()
    .default(0)
    .messages({
      'number.min': 'Почасовая ставка не может быть отрицательной'
    }),
  position: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Должность не может превышать 100 символов'
    }),
  employmentDate: staffDateSchema.optional(),
  adaptationCompletedAt: staffDateSchema.optional(),
  trainingCenterStartedAt: staffDateSchema.optional(),
  trainingCenterCompletedAt: staffDateSchema.optional(),
  medicalExamExpiresAt: staffDateSchema.optional(),
  medicalBookStatus: medicalBookStatusSchema,
  medicalBookAdmissionAt: staffDateSchema.optional(),
  medicalBookFluorographyAt: staffDateSchema.optional(),
  medicalBookTherapistAt: staffDateSchema.optional(),
  medicalBookDermatovenerologistAt: staffDateSchema.optional(),
  medicalBookSyphilisAt: staffDateSchema.optional(),
  medicalBookLorAt: staffDateSchema.optional(),
  medicalBookDentistAt: staffDateSchema.optional(),
  medicalBookBacAnalysisAt: staffDateSchema.optional(),
  medicalBookTyphoidAt: staffDateSchema.optional(),
  medicalBookHelminthsAt: staffDateSchema.optional(),
  medicalBookStaphylococcusAt: staffDateSchema.optional(),
  medicalBookSanMinimumAt: staffDateSchema.optional(),
  medicalReminderDays: Joi.number()
    .integer()
    .min(1)
    .max(365)
    .optional()
    .messages({
      'number.base': 'Количество дней напоминаний должно быть числом',
      'number.integer': 'Количество дней напоминаний должно быть целым числом',
      'number.min': 'Количество дней напоминаний должно быть не менее 1',
      'number.max': 'Количество дней напоминаний должно быть не более 365'
    }),
  medicalCertificates: medicalCertificatesSchema,
  terminationDate: staffDateSchema.optional(),
  employmentStatus: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Статус не может превышать 100 символов'
    }),
  staffComment: Joi.string()
    .trim()
    .max(250)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Комментарий не может превышать 250 символов'
    })
}).or('password', 'moodleId').messages({
  'object.missing': 'Укажите пароль для локального пользователя или moodleId для Moodle'
});

export const updateUserSchema = Joi.object({
  email: Joi.string()
    .email()
    .optional()
    .allow(null, '')
    .messages({
      'string.email': 'Некорректный формат email'
    }),
  moodleId: Joi.number()
    .integer()
    .positive()
    .optional()
    .messages({
      'number.base': 'Moodle ID должен быть числом',
      'number.integer': 'Moodle ID должен быть целым числом',
      'number.positive': 'Moodle ID должен быть положительным числом'
    }),
  password: Joi.string()
    .min(6)
    .optional()
    .messages({
      'string.min': 'Пароль должен содержать минимум 6 символов'
    }),
  fullName: Joi.string()
    .min(2)
    .max(100)
    .optional()
    .messages({
      'string.min': 'ФИО должно содержать минимум 2 символа',
      'string.max': 'ФИО должно содержать максимум 100 символов'
    }),
  lastName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Фамилия не может превышать 100 символов'
    }),
  firstName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Имя не может превышать 100 символов'
    }),
  patronymic: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Отчество не может превышать 100 символов'
    }),
  birthDate: staffDateSchema.optional(),
  phone: Joi.string()
    .trim()
    .max(30)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер телефона не может превышать 30 символов'
    }),
  medicalBookNumber: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер медкнижки не может превышать 100 символов'
    }),
  role: Joi.string()
    .valid('barista', 'manager', 'supervisor', 'admin')
    .optional()
    .messages({
      'any.only': 'Роль должна быть одной из: barista, manager, supervisor, admin'
    }),
  coffeeShop: Joi.string()
    .hex()
    .length(24)
    .optional()
    .allow(null)
    .messages({
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа'
    }),
  hourlyRate: Joi.number()
    .min(0)
    .optional()
    .messages({
      'number.min': 'Почасовая ставка не может быть отрицательной'
    }),
  position: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Должность не может превышать 100 символов'
    }),
  employmentDate: staffDateSchema.optional(),
  adaptationCompletedAt: staffDateSchema.optional(),
  trainingCenterStartedAt: staffDateSchema.optional(),
  trainingCenterCompletedAt: staffDateSchema.optional(),
  medicalExamExpiresAt: staffDateSchema.optional(),
  medicalBookStatus: medicalBookStatusSchema,
  medicalBookAdmissionAt: staffDateSchema.optional(),
  medicalBookFluorographyAt: staffDateSchema.optional(),
  medicalBookTherapistAt: staffDateSchema.optional(),
  medicalBookDermatovenerologistAt: staffDateSchema.optional(),
  medicalBookSyphilisAt: staffDateSchema.optional(),
  medicalBookLorAt: staffDateSchema.optional(),
  medicalBookDentistAt: staffDateSchema.optional(),
  medicalBookBacAnalysisAt: staffDateSchema.optional(),
  medicalBookTyphoidAt: staffDateSchema.optional(),
  medicalBookHelminthsAt: staffDateSchema.optional(),
  medicalBookStaphylococcusAt: staffDateSchema.optional(),
  medicalBookSanMinimumAt: staffDateSchema.optional(),
  medicalReminderDays: Joi.number()
    .integer()
    .min(1)
    .max(365)
    .optional()
    .messages({
      'number.base': 'Количество дней напоминаний должно быть числом',
      'number.integer': 'Количество дней напоминаний должно быть целым числом',
      'number.min': 'Количество дней напоминаний должно быть не менее 1',
      'number.max': 'Количество дней напоминаний должно быть не более 365'
    }),
  medicalCertificates: medicalCertificatesSchema,
  terminationDate: staffDateSchema.optional(),
  employmentStatus: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Статус не может превышать 100 символов'
    }),
  staffComment: Joi.string()
    .trim()
    .max(250)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Комментарий не может превышать 250 символов'
    }),
  isActive: Joi.boolean()
    .optional()
});

export const userIdSchema = Joi.object({
  id: Joi.string()
    .hex()
    .length(24)
    .required()
    .messages({
      'string.hex': 'ID пользователя должен быть в hex формате',
      'string.length': 'ID пользователя должен содержать 24 символа',
      'any.required': 'ID пользователя обязателен'
    })
});

export const queryUsersSchema = Joi.object({
  page: Joi.number()
    .integer()
    .min(1)
    .default(1)
    .messages({
      'number.min': 'Номер страницы должен быть не менее 1'
    }),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(500)
    .default(10)
    .messages({
      'number.min': 'Лимит должен быть не менее 1',
      'number.max': 'Лимит не может превышать 500'
    }),
  role: Joi.string()
    .valid('barista', 'manager', 'supervisor', 'admin')
    .optional()
    .messages({
      'any.only': 'Роль должна быть одной из: barista, manager, supervisor, admin'
    }),
  coffeeShop: Joi.string()
    .hex()
    .length(24)
    .optional()
    .messages({
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа'
    }),
  isActive: Joi.boolean()
    .optional(),
  search: Joi.string()
    .min(1)
    .max(100)
    .optional()
    .messages({
      'string.min': 'Поисковый запрос должен содержать минимум 1 символ',
      'string.max': 'Поисковый запрос должен содержать максимум 100 символов'
    })
});

export const queryStaffTableSchema = Joi.object({
  page: Joi.number()
    .integer()
    .min(1)
    .default(1),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(500)
    .default(20),
  coffeeShop: Joi.alternatives()
    .try(
      Joi.string().hex().length(24),
      Joi.string().pattern(objectIdListPattern),
      Joi.array().items(Joi.string().hex().length(24)).min(1)
    )
    .optional()
    .messages({
      'alternatives.match':
        'Фильтр coffeeShop должен быть ObjectId, списком ObjectId через запятую или массивом ObjectId',
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа',
      'string.pattern.base':
        'Список ID кофеен должен быть в формате id1,id2,... и каждый id длиной 24 символа'
    }),
  position: multiStringFilterSchema.optional(),
  medicalExamStatus: multiStringFilterSchema.optional(),
  employeeStatus: multiStringFilterSchema.optional(),
  status: multiStringFilterSchema.optional(),
  role: Joi.string()
    .valid('barista', 'manager', 'supervisor', 'admin')
    .optional()
    .messages({
      'any.only': 'Роль должна быть одной из: barista, manager, supervisor, admin'
    }),
  isActive: Joi.boolean().optional(),
  search: Joi.string()
    .min(1)
    .max(100)
    .optional()
    .messages({
      'string.min': 'Поисковый запрос должен содержать минимум 1 символ',
      'string.max': 'Поисковый запрос должен содержать максимум 100 символов'
    }),
  sortBy: Joi.string()
    .valid(
      'coffeeShopName',
      'position',
      'fullName',
      'employmentDate',
      'adaptationCompletedAt',
      'trainingCenterStartedAt',
      'trainingCenterCompletedAt',
      'medicalExamExpiresAt',
      'medicalExamStatus',
      'terminationDate',
      'status',
      'workDuration',
      'dismissedAtStage',
      'comment'
    )
    .default('fullName')
    .messages({
      'any.only': 'Недопустимое поле сортировки'
    }),
  sortOrder: Joi.string()
    .valid('asc', 'desc')
    .default('asc')
    .messages({
      'any.only': 'sortOrder должен быть asc или desc'
    })
});

export const queryMedicalWorkersTableSchema = Joi.object({
  page: Joi.number()
    .integer()
    .min(1)
    .default(1),
  limit: Joi.number()
    .integer()
    .min(1)
    .max(500)
    .default(50),
  coffeeShop: Joi.alternatives()
    .try(
      Joi.string().hex().length(24),
      Joi.string().pattern(objectIdListPattern),
      Joi.array().items(Joi.string().hex().length(24)).min(1)
    )
    .optional()
    .messages({
      'alternatives.match':
        'Фильтр coffeeShop должен быть ObjectId, списком ObjectId через запятую или массивом ObjectId',
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа',
      'string.pattern.base':
        'Список ID кофеен должен быть в формате id1,id2,... и каждый id длиной 24 символа'
    }),
  status: multiStringFilterSchema.optional(),
  search: Joi.string()
    .min(1)
    .max(100)
    .optional()
    .messages({
      'string.min': 'Поисковый запрос должен содержать минимум 1 символ',
      'string.max': 'Поисковый запрос должен содержать максимум 100 символов'
    }),
  sortBy: Joi.string()
    .valid(
      'number',
      'fullName',
      'status',
      'admissionAt',
      'fluorographyAt',
      'therapistAt',
      'dermatovenerologistAt',
      'syphilisAt',
      'lorAt',
      'dentistAt',
      'bacAnalysisAt',
      'typhoidAt',
      'helminthsAt',
      'staphylococcusAt',
      'sanMinimumAt'
    )
    .default('fullName')
    .messages({
      'any.only': 'Недопустимое поле сортировки'
    }),
  sortOrder: Joi.string()
    .valid('asc', 'desc')
    .default('asc')
    .messages({
      'any.only': 'sortOrder должен быть asc или desc'
    })
});

export const exportTableRowsSchema = Joi.object({
  rows: Joi.array()
    .items(Joi.object().unknown(true))
    .required()
    .messages({
      'any.required': 'Список строк для экспорта обязателен',
      'array.base': 'Список строк для экспорта должен быть массивом'
    })
});

export const queryStaffSummarySchema = Joi.object({
  dateFrom: Joi.date().iso().optional(),
  dateTo: Joi.date().iso().optional(),
  coffeeShop: Joi.alternatives()
    .try(
      Joi.string().hex().length(24),
      Joi.string().pattern(objectIdListPattern),
      Joi.array().items(Joi.string().hex().length(24)).min(1)
    )
    .optional()
    .messages({
      'alternatives.match':
        'Фильтр coffeeShop должен быть ObjectId, списком ObjectId через запятую или массивом ObjectId',
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа',
      'string.pattern.base':
        'Список ID кофеен должен быть в формате id1,id2,... и каждый id длиной 24 символа'
    }),
  sortBy: Joi.string()
    .valid(
      'coffeeShopName',
      'srspch',
      'working',
      'dismissed',
      'hired',
      'need',
      'needPercent',
      'turnoverRate',
      'dismissedUnder14Days',
      'dismissedUnder30Days',
      'dismissedAtAdaptation',
      'dismissedAfterAdaptationNoTc',
      'dismissedDuringTrainingCenter',
      'dismissedAfterWork'
    )
    .default('coffeeShopName')
    .messages({
      'any.only': 'Недопустимое поле сортировки для сводной таблицы'
    }),
  sortOrder: Joi.string()
    .valid('asc', 'desc')
    .default('asc')
    .messages({
      'any.only': 'sortOrder должен быть asc или desc'
    })
}).custom((value, helpers) => {
  if (value.dateFrom && value.dateTo && new Date(value.dateFrom) > new Date(value.dateTo)) {
    return helpers.error('date.range');
  }

  return value;
}).messages({
  'date.range': 'dateFrom не может быть больше dateTo'
});

export const updateStaffProfileSchema = Joi.object({
  email: Joi.string()
    .email()
    .optional()
    .allow(null, '')
    .messages({
      'string.email': 'Некорректный формат email'
    }),
  role: Joi.string()
    .valid('barista', 'manager', 'supervisor', 'admin')
    .optional()
    .messages({
      'any.only': 'Роль должна быть одной из: barista, manager, supervisor, admin'
    }),
  coffeeShop: Joi.string()
    .hex()
    .length(24)
    .optional()
    .allow(null)
    .messages({
      'string.hex': 'ID кофейни должен быть в hex формате',
      'string.length': 'ID кофейни должен содержать 24 символа'
    }),
  fullName: Joi.string()
    .min(2)
    .max(100)
    .optional()
    .messages({
      'string.min': 'ФИО должно содержать минимум 2 символа',
      'string.max': 'ФИО должно содержать максимум 100 символов'
    }),
  lastName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Фамилия не может превышать 100 символов'
    }),
  firstName: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Имя не может превышать 100 символов'
    }),
  patronymic: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Отчество не может превышать 100 символов'
    }),
  birthDate: staffDateSchema.optional(),
  phone: Joi.string()
    .trim()
    .max(30)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер телефона не может превышать 30 символов'
    }),
  medicalBookNumber: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Номер медкнижки не может превышать 100 символов'
    }),
  position: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, '')
    .messages({
      'string.max': 'Должность не может превышать 100 символов'
    }),
  employmentDate: staffDateSchema.optional(),
  adaptationCompletedAt: staffDateSchema.optional(),
  trainingCenterStartedAt: staffDateSchema.optional(),
  trainingCenterCompletedAt: staffDateSchema.optional(),
  medicalExamExpiresAt: staffDateSchema.optional(),
  medicalBookStatus: medicalBookStatusSchema,
  medicalBookAdmissionAt: staffDateSchema.optional(),
  medicalBookFluorographyAt: staffDateSchema.optional(),
  medicalBookTherapistAt: staffDateSchema.optional(),
  medicalBookDermatovenerologistAt: staffDateSchema.optional(),
  medicalBookSyphilisAt: staffDateSchema.optional(),
  medicalBookLorAt: staffDateSchema.optional(),
  medicalBookDentistAt: staffDateSchema.optional(),
  medicalBookBacAnalysisAt: staffDateSchema.optional(),
  medicalBookTyphoidAt: staffDateSchema.optional(),
  medicalBookHelminthsAt: staffDateSchema.optional(),
  medicalBookStaphylococcusAt: staffDateSchema.optional(),
  medicalBookSanMinimumAt: staffDateSchema.optional(),
  medicalReminderDays: Joi.number()
    .integer()
    .min(1)
    .max(365)
    .optional(),
  medicalCertificates: medicalCertificatesSchema,
  terminationDate: staffDateSchema.optional(),
  status: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, ''),
  employmentStatus: Joi.string()
    .trim()
    .max(100)
    .optional()
    .allow(null, ''),
  comment: Joi.string()
    .trim()
    .max(250)
    .optional()
    .allow(null, ''),
  staffComment: Joi.string()
    .trim()
    .max(250)
    .optional()
    .allow(null, '')
}).min(1).messages({
  'object.min': 'Укажите хотя бы одно поле для обновления'
});

export const updateUserMedicalBookSchema = Joi.object({
  medicalBookStatus: medicalBookStatusSchema,
  medicalBookAdmissionAt: staffDateSchema.optional(),
  medicalBookFluorographyAt: staffDateSchema.optional(),
  medicalBookTherapistAt: staffDateSchema.optional(),
  medicalBookDermatovenerologistAt: staffDateSchema.optional(),
  medicalBookSyphilisAt: staffDateSchema.optional(),
  medicalBookLorAt: staffDateSchema.optional(),
  medicalBookDentistAt: staffDateSchema.optional(),
  medicalBookBacAnalysisAt: staffDateSchema.optional(),
  medicalBookTyphoidAt: staffDateSchema.optional(),
  medicalBookHelminthsAt: staffDateSchema.optional(),
  medicalBookStaphylococcusAt: staffDateSchema.optional(),
  medicalBookSanMinimumAt: staffDateSchema.optional()
}).min(1).messages({
  'object.min': 'Укажите хотя бы одно поле для обновления медкнижки'
});
