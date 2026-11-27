type OpenApiObject = Record<string, any>;

const OBJECT_ID_PATTERN = '^[a-fA-F0-9]{24}$';
const OBJECT_ID_EXAMPLE = '000000000000000000000002';

const bearerSecurity = [{ bearerAuth: [] }];
const serviceTokenSecurity = [{ serviceTokenAuth: [] }];

const jsonResponse = (description: string, schemaRef: string, example?: unknown): OpenApiObject => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: schemaRef },
      ...(example !== undefined ? { example } : {})
    }
  }
});

const xlsxResponse: OpenApiObject = {
  description: 'Excel-файл с выгрузкой статистики',
  content: {
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
      schema: { type: 'string', format: 'binary' }
    }
  }
};

export const openApiComponents: OpenApiObject = {
  schemas: {
    ObjectId: {
      type: 'string',
      pattern: OBJECT_ID_PATTERN,
      description: 'MongoDB ObjectId',
      example: OBJECT_ID_EXAMPLE
    },
    Role: {
      type: 'string',
      enum: ['admin', 'manager', 'supervisor', 'barista'],
      description: 'Роль пользователя'
    },
    VacancyRole: {
      type: 'string',
      enum: ['barista', 'manager'],
      description: 'Роль, требуемая для вакансии'
    },
    VacancyState: {
      type: 'string',
      enum: ['open', 'candidate_found', 'filled', 'cancelled', 'deleted'],
      description: 'Состояние вакансии'
    },
    ErrorResponse: {
      type: 'object',
      required: ['success', 'message'],
      properties: {
        success: { type: 'boolean', example: false },
        message: { type: 'string', example: 'Validation error: поле email обязательно' },
        details: {
          description: 'Детали ошибки (может отсутствовать)',
          nullable: true
        }
      }
    },
    HealthResponse: {
      type: 'object',
      required: ['status', 'timestamp', 'environment'],
      properties: {
        status: { type: 'string', example: 'OK' },
        service: {
          type: 'string',
          example: 'api-gateway',
          description: 'Для monolith может отсутствовать'
        },
        timestamp: { type: 'string', format: 'date-time' },
        environment: { type: 'string', example: 'development' }
      }
    },
    Pagination: {
      type: 'object',
      required: ['page', 'limit', 'total', 'totalPages'],
      properties: {
        page: { type: 'integer', example: 1, minimum: 1 },
        limit: { type: 'integer', example: 10, minimum: 1, maximum: 500 },
        total: { type: 'integer', example: 57, minimum: 0 },
        totalPages: { type: 'integer', example: 6, minimum: 0 },
        hasNext: { type: 'boolean', example: true },
        hasPrev: { type: 'boolean', example: false }
      }
    },
    CoffeeShopShort: {
      type: 'object',
      required: ['id', '_id'],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        name: { type: 'string', example: 'Simple Coffee Тверская' }
      }
    },
    IdentityUserShort: {
      type: 'object',
      required: ['id', '_id', 'fullName', 'email', 'role', 'hourlyRate'],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        fullName: { type: 'string', example: 'Иван Петров' },
        lastName: {
          type: 'string',
          nullable: true,
          example: 'Петров',
          description: 'Фамилия сотрудника'
        },
        firstName: {
          type: 'string',
          nullable: true,
          example: 'Иван',
          description: 'Имя сотрудника'
        },
        patronymic: {
          type: 'string',
          nullable: true,
          example: 'Иванович',
          description: 'Отчество сотрудника'
        },
        email: { type: 'string', format: 'email', example: 'ivan@example.com' },
        role: { $ref: '#/components/schemas/Role' },
        hourlyRate: { type: 'number', example: 350, minimum: 0 },
        coffeeShop: {
          type: 'string',
          nullable: true,
          pattern: OBJECT_ID_PATTERN,
          example: OBJECT_ID_EXAMPLE
        }
      }
    },
    CoffeeShop: {
      type: 'object',
      required: [
        'id',
        '_id',
        'name',
        'address',
        'phone',
        'openTime',
        'closeTime',
        'timezone',
        'isActive',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        name: {
          type: 'string',
          example: 'Simple Coffee Тверская',
          description: 'Отображаемое название кофейни в системе.'
        },
        moodleName: {
          type: 'string',
          nullable: true,
          example: 'SC Тверская',
          description: 'Исходное название филиала из Moodle для синхронизации.'
        },
        srspch: {
          type: 'integer',
          minimum: 0,
          example: 14,
          description: 'СРСПЧ (ручной ввод, хранится в БД кофейни).'
        },
        address: { type: 'string', example: 'Москва, ул. Тверская, 10' },
        phone: { type: 'string', example: '+7 000 000-00-00' },
        managers: {
          type: 'array',
          items: { $ref: '#/components/schemas/IdentityUserShort' }
        },
        openTime: { type: 'string', example: '08:00' },
        closeTime: { type: 'string', example: '22:00' },
        timezone: { type: 'string', example: 'Asia/Yekaterinburg' },
        isActive: { type: 'boolean', example: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    User: {
      type: 'object',
      required: [
        'id',
        '_id',
        'email',
        'fullName',
        'role',
        'hourlyRate',
        'isActive',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        email: {
          type: 'string',
          format: 'email',
          example: 'barista@example.com',
          description:
            'Email пользователя. Если Moodle не вернул валидный email, используется fallback вида moodle-<id>@moodle.local.'
        },
        moodleId: {
          type: 'integer',
          nullable: true,
          example: 669,
          description: 'ID пользователя в Moodle. Для локальных пользователей обычно отсутствует.'
        },
        fullName: { type: 'string', example: 'Анна Смирнова' },
        lastName: {
          type: 'string',
          nullable: true,
          example: 'Смирнова',
          description:
            'Фамилия. Для новых пользователей из Moodle заполняется первым словом из fullname.'
        },
        firstName: {
          type: 'string',
          nullable: true,
          example: 'Анна',
          description:
            'Имя. Для новых пользователей из Moodle заполняется вторым словом из fullname.'
        },
        patronymic: {
          type: 'string',
          nullable: true,
          example: 'Сергеевна',
          description:
            'Отчество. Если в fullName больше двух слов, сюда попадают слова начиная с третьего.'
        },
        birthDate: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '1998-04-15T00:00:00.000Z'
        },
        role: { $ref: '#/components/schemas/Role' },
        coffeeShop: {
          description:
            'Кофейня пользователя. Для Moodle sync/login назначается по customfield branch с привязкой к coffeeShop.moodleName (если задано) либо legacy-сопоставлением по имени.',
          nullable: true,
          oneOf: [
            { $ref: '#/components/schemas/ObjectId' },
            { $ref: '#/components/schemas/CoffeeShopShort' },
            { $ref: '#/components/schemas/CoffeeShop' }
          ]
        },
        hourlyRate: { type: 'number', example: 320, minimum: 0 },
        phone: {
          type: 'string',
          nullable: true,
          maxLength: 30,
          example: '+7 000 000-00-00'
        },
        position: {
          type: 'string',
          nullable: true,
          example: 'Стажер',
          description:
            'Синхронизируется с role. Для role=barista или role=manager: при trainingCenterCompletedAt=null значение "Стажер", после аттестации — "Бариста" или "Менеджер".'
        },
        employmentDate: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-01-15T00:00:00.000Z'
        },
        adaptationCompletedAt: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-02-01T00:00:00.000Z'
        },
        trainingCenterStartedAt: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-02-05T00:00:00.000Z'
        },
        trainingCenterCompletedAt: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-02-20T00:00:00.000Z'
        },
        medicalExamExpiresAt: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-06-15T00:00:00.000Z'
        },
        medicalBookStatus: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум'],
          example: 'Пройден'
        },
        medicalBookAdmissionAt: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-03-01T00:00:00.000Z'
        },
        medicalBookFluorographyAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookTherapistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookDermatovenerologistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookSyphilisAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookLorAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookDentistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookBacAnalysisAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookTyphoidAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookHelminthsAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookStaphylococcusAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookSanMinimumAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalReminderDays: {
          type: 'integer',
          minimum: 1,
          maximum: 365,
          example: 14,
          description: 'За сколько дней до окончания медосмотра включать ежедневные напоминания.'
        },
        medicalCertificates: {
          type: 'array',
          items: { $ref: '#/components/schemas/MedicalCertificate' }
        },
        terminationDate: {
          type: 'string',
          format: 'date-time',
          nullable: true,
          example: '2026-12-31T00:00:00.000Z',
          description: 'После этой даты доступ к сервису блокируется автоматически.'
        },
        employmentStatus: {
          type: 'string',
          nullable: true,
          example: 'Работает'
        },
        staffComment: {
          type: 'string',
          nullable: true,
          maxLength: 250,
          example: 'Сильная утренняя смена'
        },
        isActive: { type: 'boolean', example: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
        __v: {
          type: 'integer',
          example: 0,
          description: 'Служебное поле версии документа MongoDB (может присутствовать в ответе).'
        }
      }
    },
    AuthLoginUser: {
      type: 'object',
      required: [
        'id',
        'email',
        'fullName',
        'role',
        'coffeeShop',
        'hourlyRate',
        'isActive',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        email: { type: 'string', format: 'email', example: 'barista@example.com' },
        fullName: { type: 'string', example: 'Тестовый Бариста для интеграции' },
        lastName: { type: 'string', nullable: true, example: 'Бариста' },
        firstName: { type: 'string', nullable: true, example: 'Тестовый' },
        patronymic: { type: 'string', nullable: true, example: null },
        role: { $ref: '#/components/schemas/Role' },
        moodleId: {
          type: 'integer',
          nullable: true,
          example: 669,
          description:
            'ID пользователя в Moodle. Может отсутствовать для legacy локального пользователя.'
        },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true
        },
        hourlyRate: { type: 'number', minimum: 0, example: 0 },
        isActive: { type: 'boolean', example: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    AuthMeUser: {
      type: 'object',
      required: [
        'id',
        'email',
        'fullName',
        'role',
        'coffeeShop',
        'hourlyRate',
        'isActive',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        email: { type: 'string', format: 'email', example: 'admin@example.com' },
        fullName: { type: 'string', example: 'Администратор Системы' },
        lastName: { type: 'string', nullable: true, example: 'Системы' },
        firstName: { type: 'string', nullable: true, example: 'Администратор' },
        patronymic: { type: 'string', nullable: true, example: null },
        role: { $ref: '#/components/schemas/Role' },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true
        },
        hourlyRate: { type: 'number', minimum: 0, example: 0 },
        isActive: { type: 'boolean', example: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    MedicalCertificate: {
      type: 'object',
      required: ['name', 'expiresAt'],
      properties: {
        name: { type: 'string', example: 'Флюорография', maxLength: 120 },
        expiresAt: {
          type: 'string',
          format: 'date-time',
          example: '2026-06-15T00:00:00.000Z',
          description: 'Дата окончания действия справки'
        }
      }
    },
    WorkDuration: {
      type: 'object',
      required: ['formatted', 'years', 'months', 'days', 'totalDays'],
      properties: {
        formatted: { type: 'string', example: '1:2:05', description: 'Формат Y:M:DD' },
        years: { type: 'integer', example: 1, minimum: 0 },
        months: { type: 'integer', example: 2, minimum: 0 },
        days: { type: 'integer', example: 5, minimum: 0 },
        totalDays: { type: 'integer', example: 430, minimum: 0 }
      }
    },
    MedicalExamStatus: {
      type: 'object',
      required: ['status', 'link', 'reminderDays', 'shouldNotifyDaily'],
      properties: {
        status: {
          type: 'string',
          enum: ['Медосмотр пройден', 'Нужно пройти медосмотр', 'Нельзя допускать до работы', 'Нет данных']
        },
        link: {
          type: 'string',
          example: '/api/users/000000000000000000000002/medical-card'
        },
        nearestExpiryAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        minDaysLeft: {
          type: 'integer',
          nullable: true
        },
        reminderDays: {
          type: 'integer',
          minimum: 1,
          maximum: 365,
          example: 14
        },
        shouldNotifyDaily: {
          type: 'boolean',
          example: true
        }
      }
    },
    StaffTableRow: {
      type: 'object',
      required: [
        'id',
        'userId',
        'hasMoodleAccount',
        'coffeeShop',
        'coffeeShopName',
        'position',
        'fullName',
        'medicalExamStatus',
        'status',
        'comment',
        'isActive',
        'role'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        userId: { $ref: '#/components/schemas/ObjectId' },
        coffeeShop: {
          type: 'object',
          required: ['id', 'name'],
          properties: {
            id: {
              allOf: [{ $ref: '#/components/schemas/ObjectId' }],
              nullable: true
            },
            name: { type: 'string', nullable: true, example: 'Simple Coffee Арбат' }
          }
        },
        hasMoodleAccount: {
          type: 'boolean',
          example: true,
          description: 'true, если у пользователя привязан аккаунт Moodle; false, если аккаунт отсутствует'
        },
        coffeeShopName: { type: 'string', nullable: true, example: 'Simple Coffee Арбат' },
        position: {
          type: 'string',
          nullable: true,
          example: 'Стажер',
          description:
            'Должность из синхронизации role/trainingCenterCompletedAt (например, Стажер для barista/manager без аттестации).'
        },
        fullName: { type: 'string', example: 'Анна Смирнова' },
        lastName: { type: 'string', nullable: true, example: 'Смирнова' },
        firstName: { type: 'string', nullable: true, example: 'Анна' },
        patronymic: { type: 'string', nullable: true, example: 'Сергеевна' },
        employmentDate: {
          type: 'string',
          nullable: true,
          example: '15:01:2026',
          description: 'Формат DD:MM:YYYY'
        },
        adaptationCompletedAt: {
          type: 'string',
          nullable: true,
          example: '01:02:2026',
          description: 'Формат DD:MM:YYYY'
        },
        trainingCenterStartedAt: {
          type: 'string',
          nullable: true,
          example: '05:02:2026',
          description: 'Формат DD:MM:YYYY'
        },
        trainingCenterCompletedAt: {
          type: 'string',
          nullable: true,
          example: '20:02:2026',
          description: 'Формат DD:MM:YYYY'
        },
        medicalExamExpiresAt: {
          type: 'string',
          nullable: true,
          example: '15:06:2026',
          description: 'Формат DD:MM:YYYY'
        },
        medicalExamStatus: { $ref: '#/components/schemas/MedicalExamStatus' },
        terminationDate: {
          type: 'string',
          nullable: true,
          example: '31:12:2026',
          description: 'Формат DD:MM:YYYY'
        },
        status: { type: 'string', example: 'Работает' },
        workDuration: {
          allOf: [{ $ref: '#/components/schemas/WorkDuration' }],
          nullable: true
        },
        dismissedAtStage: {
          type: 'string',
          nullable: true,
          enum: [
            'После работы',
            'После адаптации не дошёл до ТЦ',
            'На этапе адаптации',
            'На этапе обучения в ТЦ'
          ]
        },
        comment: { type: 'string', nullable: true, maxLength: 250 },
        isActive: { type: 'boolean', example: true },
        role: { $ref: '#/components/schemas/Role' }
      }
    },
    StaffTableResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['rows', 'pagination'],
          properties: {
            rows: {
              type: 'array',
              items: { $ref: '#/components/schemas/StaffTableRow' }
            },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    MedicalWorkersTableRow: {
      type: 'object',
      required: [
        'number',
        'userId',
        'fullName',
        'coffeeShop',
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
      ],
      properties: {
        number: { type: 'integer', minimum: 1, example: 1 },
        userId: { $ref: '#/components/schemas/ObjectId' },
        fullName: { type: 'string', example: 'Иван Иванов' },
        coffeeShop: {
          type: 'object',
          required: ['id', 'name'],
          properties: {
            id: {
              allOf: [{ $ref: '#/components/schemas/ObjectId' }],
              nullable: true
            },
            name: { type: 'string', nullable: true, example: 'Simple Coffee Арбат' }
          }
        },
        status: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        admissionAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        fluorographyAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        therapistAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        dermatovenerologistAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        syphilisAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        lorAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        dentistAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        bacAnalysisAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        typhoidAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        helminthsAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        staphylococcusAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        sanMinimumAt: { type: 'string', nullable: true, example: '15:03:2026', description: 'DD:MM:YYYY' },
        externalProfosmotr: { $ref: '#/components/schemas/ExternalProfosmotrSnapshot' }
      }
    },
    MedicalWorkersTableResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['rows', 'pagination'],
          properties: {
            rows: {
              type: 'array',
              items: { $ref: '#/components/schemas/MedicalWorkersTableRow' }
            },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    StaffSummaryRow: {
      type: 'object',
      required: [
        'coffeeShop',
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
      ],
      properties: {
        coffeeShop: {
          type: 'object',
          required: ['id', 'name'],
          properties: {
            id: {
              allOf: [{ $ref: '#/components/schemas/ObjectId' }],
              nullable: true
            },
            name: { type: 'string', nullable: true, example: 'Simple Coffee Арбат' }
          }
        },
        coffeeShopName: { type: 'string', example: 'Simple Coffee Арбат' },
        srspch: { type: 'integer', minimum: 0, example: 14, description: 'СРСПЧ' },
        working: { type: 'integer', minimum: 0, example: 11, description: 'Работающих' },
        dismissed: { type: 'integer', minimum: 0, example: 2, description: 'Уволено за период' },
        hired: { type: 'integer', minimum: 0, example: 3, description: 'Принято за период' },
        need: { type: 'integer', minimum: 0, example: 3, description: 'Потребность' },
        needPercent: {
          type: 'number',
          format: 'float',
          minimum: 0,
          example: 21.43,
          description: 'Потребность от СРСПЧ, % (need/srspch*100)'
        },
        turnoverRate: {
          type: 'number',
          format: 'float',
          minimum: 0,
          example: 14.29,
          description: 'КТ, % (dismissed/srspch*100)'
        },
        dismissedUnder14Days: { type: 'integer', minimum: 0, example: 1 },
        dismissedUnder30Days: { type: 'integer', minimum: 0, example: 1 },
        dismissedAtAdaptation: { type: 'integer', minimum: 0, example: 0 },
        dismissedAfterAdaptationNoTc: { type: 'integer', minimum: 0, example: 1 },
        dismissedDuringTrainingCenter: { type: 'integer', minimum: 0, example: 0 },
        dismissedAfterWork: { type: 'integer', minimum: 0, example: 1 }
      }
    },
    StaffSummaryResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['period', 'rows', 'totals'],
          properties: {
            period: {
              type: 'object',
              required: ['dateFrom', 'dateTo'],
              properties: {
                dateFrom: { type: 'string', format: 'date-time', nullable: true },
                dateTo: { type: 'string', format: 'date-time', nullable: true }
              }
            },
            rows: {
              type: 'array',
              items: { $ref: '#/components/schemas/StaffSummaryRow' }
            },
            totals: { $ref: '#/components/schemas/StaffSummaryRow' }
          }
        }
      }
    },
    UserMedicalCardResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['userId', 'fullName', 'email', 'coffeeShop', 'position', 'role'],
          properties: {
            userId: { $ref: '#/components/schemas/ObjectId' },
            fullName: { type: 'string', example: 'Анна Смирнова' },
            lastName: { type: 'string', nullable: true, example: 'Смирнова' },
            firstName: { type: 'string', nullable: true, example: 'Анна' },
            patronymic: { type: 'string', nullable: true, example: 'Сергеевна' },
            birthDate: {
              type: 'string',
              nullable: true,
              example: '15:04:1998',
              description: 'Формат DD:MM:YYYY'
            },
            coffeeShop: {
              type: 'object',
              required: ['id', 'name'],
              properties: {
                id: {
                  allOf: [{ $ref: '#/components/schemas/ObjectId' }],
                  nullable: true
                },
                name: { type: 'string', nullable: true, example: 'Simple Coffee Арбат' }
              }
            },
            role: { $ref: '#/components/schemas/Role' },
            position: { type: 'string', nullable: true, example: 'Стажер' },
            email: { type: 'string', format: 'email', example: 'trainee@example.com' },
            phone: { type: 'string', nullable: true, example: '+7 000 000-00-00' },
            employmentDate: {
              type: 'string',
              nullable: true,
              example: '15:01:2026',
              description: 'Формат DD:MM:YYYY'
            },
            workDuration: {
              type: 'object',
              nullable: true,
              required: ['formatted', 'years', 'months', 'days', 'totalDays', 'human'],
              properties: {
                formatted: { type: 'string', example: '1:2:05' },
                years: { type: 'integer', example: 1 },
                months: { type: 'integer', example: 2 },
                days: { type: 'integer', example: 5 },
                totalDays: { type: 'integer', example: 430 },
                human: { type: 'string', example: '1г 2м 5д' }
              }
            },
            adaptationCompletedAt: {
              type: 'string',
              nullable: true,
              example: '01:02:2026',
              description: 'Формат DD:MM:YYYY'
            },
            trainingCenterStartedAt: {
              type: 'string',
              nullable: true,
              example: '05:02:2026',
              description: 'Формат DD:MM:YYYY'
            },
            trainingCenterCompletedAt: {
              type: 'string',
              nullable: true,
              example: '20:02:2026',
              description: 'Формат DD:MM:YYYY'
            },
            terminationDate: {
              type: 'string',
              nullable: true,
              example: '31:12:2026',
              description: 'Формат DD:MM:YYYY'
            },
            externalProfosmotr: { $ref: '#/components/schemas/ExternalProfosmotrSnapshot' }
          }
        }
      }
    },
    MedicalBookPayload: {
      type: 'object',
      properties: {
        medicalBookStatus: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        medicalBookAdmissionAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookFluorographyAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookTherapistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookDermatovenerologistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookSyphilisAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookLorAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookDentistAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookBacAnalysisAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookTyphoidAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookHelminthsAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookStaphylococcusAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        },
        medicalBookSanMinimumAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        }
      }
    },
    ExternalProfosmotrSnapshot: {
      type: 'object',
      nullable: true,
      properties: {
        organizationRef: {
          type: 'string',
          nullable: true,
          example: '00000000-0000-4000-8000-000000000001'
        },
        organizationName: {
          type: 'string',
          nullable: true,
          example: 'Демонстрационный предприниматель'
        },
        department: {
          type: 'string',
          nullable: true,
          example: 'Демонстрационный предприниматель'
        },
        examDate: {
          type: 'string',
          nullable: true,
          example: '13:07:2023',
          description: 'Формат DD:MM:YYYY'
        },
        status: {
          type: 'string',
          nullable: true,
          example: 'Заключение выдано'
        },
        type: {
          type: 'string',
          nullable: true,
          example: 'Периодический'
        },
        birthday: {
          type: 'string',
          nullable: true,
          example: '08:11:1986',
          description: 'Формат DD:MM:YYYY'
        },
        syncedAt: {
          type: 'string',
          format: 'date-time',
          nullable: true
        }
      }
    },
    UpdateUserMedicalBookRequest: {
      allOf: [{ $ref: '#/components/schemas/MedicalBookPayload' }],
      description:
        'Обновление медкнижки. Можно передать любое подмножество полей. Даты принимаются в ISO или DD:MM:YYYY.',
      example: {
        medicalBookStatus: 'Пройден',
        medicalBookAdmissionAt: '2026-03-15T00:00:00.000Z',
        medicalBookFluorographyAt: '15:03:2026'
      }
    },
    UserMedicalBookResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['userId'],
          allOf: [
            {
              type: 'object',
              properties: {
                userId: { $ref: '#/components/schemas/ObjectId' }
              }
            },
            { $ref: '#/components/schemas/MedicalBookPayload' }
          ],
          properties: {
            externalProfosmotr: { $ref: '#/components/schemas/ExternalProfosmotrSnapshot' }
          }
        }
      }
    },
    Shift: {
      type: 'object',
      required: [
        'id',
        '_id',
        'user',
        'coffeeShop',
        'date',
        'type',
        'durationHours',
        'hourlyRate',
        'createdBy',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        user: { $ref: '#/components/schemas/IdentityUserShort' },
        coffeeShop: { $ref: '#/components/schemas/CoffeeShopShort' },
        date: { type: 'string', format: 'date-time' },
        type: {
          type: 'string',
          enum: ['work'],
          example: 'work'
        },
        startTime: { type: 'string', example: '09:00', nullable: true },
        endTime: { type: 'string', example: '18:00', nullable: true },
        durationHours: { type: 'number', example: 9 },
        hourlyRate: { type: 'number', example: 320, minimum: 0 },
        comment: { type: 'string', nullable: true, example: 'Подмена по договоренности' },
        createdBy: { $ref: '#/components/schemas/IdentityUserShort' },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    VacancyCandidate: {
      type: 'object',
      required: ['id', '_id', 'fullName'],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        fullName: { type: 'string', example: 'Иван Петров' },
        role: {
          type: 'string',
          nullable: true,
          enum: ['barista', 'manager', 'supervisor', 'admin'],
          example: 'barista'
        },
        position: { type: 'string', nullable: true, example: 'Бариста' },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/CoffeeShopShort' }],
          nullable: true
        }
      }
    },
    VacancyAssignment: {
      type: 'object',
      required: ['id', 'user', 'assignedAt'],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        user: { $ref: '#/components/schemas/VacancyCandidate' },
        userSnapshot: {
          type: 'object',
          required: ['fullName', 'role'],
          properties: {
            fullName: { type: 'string', nullable: true, example: 'Иван Петров' },
            role: {
              type: 'string',
              nullable: true,
              enum: ['barista', 'manager', 'supervisor', 'admin'],
              example: 'barista'
            },
            coffeeShopId: {
              allOf: [{ $ref: '#/components/schemas/ObjectId' }],
              nullable: true
            }
          }
        },
        assignedAt: { type: 'string', format: 'date-time' },
        contact: { type: 'string', nullable: true, example: '+7 000 000-00-00' },
        shiftId: { allOf: [{ $ref: '#/components/schemas/ObjectId' }], nullable: true },
        removedAt: { type: 'string', format: 'date-time', nullable: true },
        removedBy: {
          type: 'object',
          nullable: true,
          required: ['id', '_id'],
          properties: {
            id: { $ref: '#/components/schemas/ObjectId' },
            _id: { $ref: '#/components/schemas/ObjectId' }
          }
        },
        removedReason: { type: 'string', nullable: true, example: 'Отказ от смены' }
      }
    },
    Vacancy: {
      type: 'object',
      required: [
        'id',
        '_id',
        'coffeeShop',
        'date',
        'startTime',
        'endTime',
        'peopleNeeded',
        'roleNeeded',
        'contact',
        'state',
        'status',
        'assignments',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        coffeeShop: { $ref: '#/components/schemas/CoffeeShopShort' },
        date: { type: 'string', format: 'date-time' },
        startTime: { type: 'string', example: '10:00' },
        endTime: { type: 'string', example: '18:00' },
        peopleNeeded: { type: 'integer', minimum: 1, example: 2 },
        roleNeeded: { $ref: '#/components/schemas/VacancyRole' },
        contact: { type: 'string', example: '@manager' },
        state: { $ref: '#/components/schemas/VacancyState' },
        status: { type: 'string', example: 'Открыта' },
        cancellationReason: {
          type: 'string',
          nullable: true,
          example: 'Отменили из-за снижения потока'
        },
        assignments: { type: 'array', items: { $ref: '#/components/schemas/VacancyAssignment' } },
        activeAssignmentsCount: { type: 'integer', example: 1 },
        remainingSlots: { type: 'integer', example: 1 },
        telegramPost: {
          type: 'object',
          nullable: true,
          properties: {
            chatId: { type: 'string', example: '-1001234567890' },
            messageId: { type: 'integer', example: 321 },
            postedAt: { type: 'string', format: 'date-time' }
          }
        },
        vkPost: {
          type: 'object',
          nullable: true,
          properties: {
            deliveryMode: { type: 'string', enum: ['chat', 'subscribers'], example: 'chat' },
            peerId: { type: 'string', example: '2000000001' },
            messageId: { type: 'integer', example: 456 },
            conversationMessageId: { type: 'integer', nullable: true, example: 78 },
            postedAt: { type: 'string', format: 'date-time' },
            contentHash: { type: 'string', nullable: true, example: 'd8b1f6c3f9e0c1c0f1f8f6a7b3c0e2d4' },
            deliveries: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  peerId: { type: 'string', example: '123456789' },
                  messageId: { type: 'integer', example: 789 },
                  conversationMessageId: { type: 'integer', nullable: true, example: 56 },
                  postedAt: { type: 'string', format: 'date-time' }
                }
              }
            }
          }
        },
        deletedAt: { type: 'string', format: 'date-time', nullable: true },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    VacancyMoonlightingItem: {
      type: 'object',
      required: ['vacancyId', 'coffeeShop', 'date', 'startTime', 'endTime', 'assignedAt', 'user'],
      properties: {
        vacancyId: { $ref: '#/components/schemas/ObjectId' },
        coffeeShop: { $ref: '#/components/schemas/CoffeeShopShort' },
        date: { type: 'string', format: 'date-time' },
        startTime: { type: 'string', example: '10:00' },
        endTime: { type: 'string', example: '18:00' },
        assignedAt: { type: 'string', format: 'date-time' },
        contact: { type: 'string', nullable: true },
        shiftId: { allOf: [{ $ref: '#/components/schemas/ObjectId' }], nullable: true },
        user: { $ref: '#/components/schemas/VacancyCandidate' }
      }
    },
    Wish: {
      type: 'object',
      required: [
        'id',
        '_id',
        'user',
        'coffeeShop',
        'date',
        'type',
        'status',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        user: { $ref: '#/components/schemas/IdentityUserShort' },
        coffeeShop: { $ref: '#/components/schemas/CoffeeShopShort' },
        date: { type: 'string', format: 'date-time' },
        type: {
          type: 'string',
          enum: ['work', 'swap'],
          example: 'work'
        },
        status: {
          type: 'string',
          enum: ['pending', 'approved', 'rejected'],
          example: 'pending'
        },
        startTime: { type: 'string', nullable: true, example: '10:00' },
        endTime: { type: 'string', nullable: true, example: '18:00' },
        comment: { type: 'string', nullable: true, example: 'Нужно к врачу утром' },
        swapWithUser: {
          allOf: [{ $ref: '#/components/schemas/IdentityUserShort' }],
          nullable: true
        },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    Penalty: {
      type: 'object',
      required: [
        'id',
        '_id',
        'user',
        'coffeeShop',
        'amount',
        'reason',
        'date',
        'issuedBy',
        'createdAt',
        'updatedAt'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        user: { $ref: '#/components/schemas/IdentityUserShort' },
        coffeeShop: { $ref: '#/components/schemas/CoffeeShopShort' },
        amount: { type: 'number', minimum: 0.01, example: 500 },
        reason: { type: 'string', example: 'Опоздание на смену' },
        date: { type: 'string', format: 'date-time' },
        notes: { type: 'string', nullable: true, example: 'Повторное нарушение' },
        issuedBy: { $ref: '#/components/schemas/IdentityUserShort' },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' }
      }
    },
    SimpleSuccessResponse: {
      type: 'object',
      required: ['success', 'message'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Операция выполнена успешно' }
      }
    },
    DeleteByIdResponse: {
      type: 'object',
      required: ['success', 'message', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Сущность удалена' },
        data: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { $ref: '#/components/schemas/ObjectId' }
          }
        }
      }
    },
    AuthLoginResponse: {
      type: 'object',
      required: ['success', 'message', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Login successful' },
        data: {
          type: 'object',
          required: ['user', 'token', 'refreshToken'],
          properties: {
            user: { $ref: '#/components/schemas/AuthLoginUser' },
            token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
            refreshToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' }
          }
        }
      }
    },
    AuthRefreshResponse: {
      type: 'object',
      required: ['success', 'message', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Token refreshed successfully' },
        data: {
          type: 'object',
          required: ['token'],
          properties: {
            token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' }
          }
        }
      }
    },
    AuthMeResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['user'],
          properties: {
            user: { $ref: '#/components/schemas/AuthMeUser' }
          }
        }
      }
    },
    MoodleSyncCriteria: {
      type: 'object',
      required: ['key', 'value'],
      properties: {
        key: { type: 'string', example: 'email' },
        value: { type: 'string', example: '%' }
      }
    },
    MoodleSyncResult: {
      type: 'object',
      required: ['criteria', 'totalFetched', 'created', 'updated', 'skipped', 'skippedServiceUsers'],
      properties: {
        criteria: { $ref: '#/components/schemas/MoodleSyncCriteria' },
        totalFetched: { type: 'integer', minimum: 0, example: 120 },
        created: { type: 'integer', minimum: 0, example: 7 },
        updated: {
          type: 'integer',
          minimum: 0,
          example: 0,
          description:
            'Синхронизация работает в create-only режиме: существующие пользователи не обновляются.'
        },
        skipped: { type: 'integer', minimum: 0, example: 113 },
        skippedServiceUsers: { type: 'integer', minimum: 0, example: 2 }
      }
    },
    AdminMoodleSyncResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: { $ref: '#/components/schemas/MoodleSyncResult' }
      }
    },
    AdminMoodleRawUsersResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['criteria', 'payload'],
          properties: {
            criteria: { $ref: '#/components/schemas/MoodleSyncCriteria' },
            payload: {
              type: 'object',
              additionalProperties: true,
              description: 'Сырой payload Moodle core_user_get_users'
            }
          }
        }
      }
    },
    AdminMoodleRawUsersByFieldResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['field', 'values', 'payload'],
          properties: {
            field: { type: 'string', example: 'email' },
            values: {
              type: 'array',
              items: { type: 'string' },
              example: ['barista1@example.com', 'barista2@example.com']
            },
            payload: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: true
              },
              description: 'Сырой payload Moodle core_user_get_users_by_field'
            }
          }
        }
      }
    },
    AdminMoodleTraineeCreatorCoffeeShop: {
      type: 'object',
      required: ['id', '_id', 'name'],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        name: { type: 'string', example: 'Филармония' },
        moodleName: {
          type: 'string',
          nullable: true,
          example: 'Филармония',
          description:
            'Название филиала для customfield branch в Moodle. Если null, используется обычное название кофейни.'
        }
      }
    },
    AdminMoodleTraineeCreatorCoffeeShopsResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['coffeeShops'],
          properties: {
            coffeeShops: {
              type: 'array',
              items: { $ref: '#/components/schemas/AdminMoodleTraineeCreatorCoffeeShop' }
            }
          }
        }
      }
    },
    AdminMoodleCreateTraineeRequest: {
      type: 'object',
      required: ['lastName', 'firstName', 'patronymic', 'email', 'phone'],
      properties: {
        lastName: { type: 'string', maxLength: 100, example: 'Иванов' },
        firstName: { type: 'string', maxLength: 100, example: 'Иван' },
        patronymic: { type: 'string', maxLength: 100, example: 'Иванович' },
        email: { type: 'string', format: 'email', example: 'ivanov@example.com' },
        phone: {
          type: 'string',
          pattern: '^8\\d{10}$',
          example: '80000000000',
          description: 'Телефон в формате 8XXXXXXXXXX. Используется как логин Moodle.'
        },
        coffeeShopId: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          description:
            'Обязательно для admin. Для supervisor игнорируется и всегда используется своя кофейня.'
        }
      }
    },
    AdminMoodleCreateTraineeResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: [
            'moodleUserId',
            'login',
            'generatedPassword',
            'email',
            'fullName',
            'branchName',
            'enrolledCourseIds',
            'coffeeShop'
          ],
          properties: {
            moodleUserId: { type: 'integer', example: 12345 },
            login: { type: 'string', example: '80000000000' },
            generatedPassword: { type: 'string', example: '12345678' },
            email: { type: 'string', format: 'email', example: 'ivanov@example.com' },
            fullName: { type: 'string', example: 'Иванов Иван Иванович' },
            branchName: { type: 'string', example: 'Филармония' },
            enrolledCourseIds: {
              type: 'array',
              items: { type: 'integer' },
              example: [14, 15, 17, 30, 26, 31, 18]
            },
            cohortId: {
              type: 'integer',
              nullable: true,
              example: 8
            },
            coffeeShop: {
              type: 'object',
              required: ['id', '_id', 'name'],
              properties: {
                id: { $ref: '#/components/schemas/ObjectId' },
                _id: { $ref: '#/components/schemas/ObjectId' },
                name: { type: 'string', example: 'Филармония' }
              }
            }
          }
        }
      }
    },

    ProfosmotrSyncResult: {
      type: 'object',
      required: [
        'organizationsProcessed',
        'totalFetched',
        'createdRecords',
        'updatedRecords',
        'matchedRecords',
        'unmatchedRecords',
        'ambiguousRecords',
        'birthDateConflicts',
        'userBirthDatesUpdated',
        'medicalBooksUpdated'
      ],
      properties: {
        organizationsProcessed: { type: 'integer', minimum: 0, example: 5 },
        totalFetched: { type: 'integer', minimum: 0, example: 253 },
        createdRecords: { type: 'integer', minimum: 0, example: 240 },
        updatedRecords: { type: 'integer', minimum: 0, example: 13 },
        matchedRecords: { type: 'integer', minimum: 0, example: 221 },
        unmatchedRecords: { type: 'integer', minimum: 0, example: 22 },
        ambiguousRecords: { type: 'integer', minimum: 0, example: 6 },
        birthDateConflicts: { type: 'integer', minimum: 0, example: 4 },
        userBirthDatesUpdated: { type: 'integer', minimum: 0, example: 18 },
        medicalBooksUpdated: { type: 'integer', minimum: 0, example: 221 }
      }
    },
    ProfosmotrOrganization: {
      type: 'object',
      required: ['ref', 'name'],
      properties: {
        ref: {
          type: 'string',
          example: '00000000-0000-4000-8000-000000000001'
        },
        name: {
          type: 'string',
          nullable: true,
          example: 'Демонстрационный предприниматель'
        }
      }
    },
    ProfosmotrRawRecord: {
      type: 'object',
      additionalProperties: true,
      example: {
        _id: '000000000000000000000001',
        ref: '00000000-0000-4000-8000-000000000002',
        contragent: '00000000-0000-4000-8000-000000000001',
        date: '01.01.2026',
        department: 'Демонстрационный предприниматель',
        status: 'Заключение выдано',
        type: 'Периодический',
        name: 'Демонстрационный Сотрудник',
        birthday: '01.01.2000'
      }
    },
    AdminProfosmotrSyncResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: { $ref: '#/components/schemas/ProfosmotrSyncResult' }
      }
    },
    AdminProfosmotrRawResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['organization', 'totalFetched', 'records'],
          properties: {
            organization: { $ref: '#/components/schemas/ProfosmotrOrganization' },
            totalFetched: { type: 'integer', minimum: 0, example: 58 },
            records: {
              type: 'array',
              items: { $ref: '#/components/schemas/ProfosmotrRawRecord' }
            }
          }
        }
      }
    },
    UsersListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['users', 'pagination'],
          properties: {
            users: { type: 'array', items: { $ref: '#/components/schemas/User' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    UserResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Пользователь успешно создан' },
        data: {
          type: 'object',
          required: ['user'],
          properties: {
            user: { $ref: '#/components/schemas/User' }
          }
        }
      }
    },
    CoffeeShopsListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['coffeeShops', 'pagination'],
          properties: {
            coffeeShops: { type: 'array', items: { $ref: '#/components/schemas/CoffeeShop' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    CoffeeShopResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Кофейня успешно обновлена' },
        data: {
          type: 'object',
          required: ['coffeeShop'],
          properties: {
            coffeeShop: { $ref: '#/components/schemas/CoffeeShop' }
          }
        }
      }
    },
    ShiftsListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['shifts', 'pagination'],
          properties: {
            shifts: { type: 'array', items: { $ref: '#/components/schemas/Shift' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    ShiftResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Смена успешно создана' },
        data: {
          type: 'object',
          required: ['shift'],
          properties: {
            shift: { $ref: '#/components/schemas/Shift' }
          }
        }
      }
    },
    AttendanceSnapshot: {
      type: 'object',
      required: [
        'id',
        '_id',
        'shiftId',
        'userId',
        'coffeeShopId',
        'scheduledDate',
        'scheduledStartAt',
        'scheduledEndAt',
        'scheduledMinutes',
        'actualStartAt',
        'actualEndAt',
        'actualMinutes',
        'lateMinutes',
        'creditedMinutes',
        'status',
        'isHomeCoffeeShop',
        'attendanceScope'
      ],
      properties: {
        id: { $ref: '#/components/schemas/ObjectId' },
        _id: { $ref: '#/components/schemas/ObjectId' },
        shiftId: { $ref: '#/components/schemas/ObjectId' },
        userId: { $ref: '#/components/schemas/ObjectId' },
        coffeeShopId: { $ref: '#/components/schemas/ObjectId' },
        homeCoffeeShopId: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true
        },
        scheduledDate: { type: 'string', format: 'date-time' },
        scheduledStartAt: { type: 'string', format: 'date-time' },
        scheduledEndAt: { type: 'string', format: 'date-time' },
        scheduledMinutes: { type: 'integer', minimum: 0, example: 480 },
        actualStartAt: { type: 'string', format: 'date-time' },
        actualEndAt: { type: 'string', format: 'date-time', nullable: true },
        actualMinutes: { type: 'integer', minimum: 0, example: 465 },
        lateMinutes: { type: 'integer', minimum: 0, example: 15 },
        creditedMinutes: { type: 'integer', minimum: 0, example: 465 },
        startIp: { type: 'string', nullable: true, example: '192.168.0.15' },
        endIp: { type: 'string', nullable: true, example: '192.168.0.15' },
        completionSource: {
          type: 'string',
          enum: ['employee', 'auto', 'manager', 'supervisor', 'admin'],
          nullable: true,
          example: 'employee'
        },
        status: { type: 'string', enum: ['active', 'completed'], example: 'completed' },
        isHomeCoffeeShop: { type: 'boolean', example: true },
        attendanceScope: { type: 'string', enum: ['all', 'home', 'other'], example: 'all' }
      }
    },
    AttendanceActionResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['attendance'],
          properties: {
            attendance: { $ref: '#/components/schemas/AttendanceSnapshot' }
          }
        }
      }
    },
    AttendancesListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['attendances'],
          properties: {
            attendances: {
              type: 'array',
              items: { $ref: '#/components/schemas/AttendanceSnapshot' }
            }
          }
        }
      }
    },
    VacanciesListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['vacancies', 'pagination'],
          properties: {
            vacancies: { type: 'array', items: { $ref: '#/components/schemas/Vacancy' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    VacancyResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['vacancy'],
          properties: {
            vacancy: { $ref: '#/components/schemas/Vacancy' }
          }
        }
      }
    },
    VacancyCandidatesResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['users'],
          properties: {
            users: { type: 'array', items: { $ref: '#/components/schemas/VacancyCandidate' } }
          }
        }
      }
    },
    VacancyMoonlightingResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['items', 'pagination'],
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/VacancyMoonlightingItem' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    WishesListResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['wishes', 'pagination'],
          properties: {
            wishes: { type: 'array', items: { $ref: '#/components/schemas/Wish' } },
            pagination: { $ref: '#/components/schemas/Pagination' }
          }
        }
      }
    },
    WishResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Заявка одобрена' },
        data: {
          type: 'object',
          required: ['wish'],
          properties: {
            wish: { $ref: '#/components/schemas/Wish' }
          }
        }
      }
    },
    PenaltiesListResponse: {
      type: 'object',
      required: ['success', 'totalPages', 'currentPage', 'totalItems', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        totalPages: { type: 'integer', example: 5 },
        currentPage: { type: 'integer', example: 1 },
        totalItems: { type: 'integer', example: 42 },
        data: {
          type: 'array',
          items: { $ref: '#/components/schemas/Penalty' }
        }
      }
    },
    PenaltyResponse: {
      type: 'object',
      required: ['success', 'message', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Штраф успешно наложен' },
        data: { $ref: '#/components/schemas/Penalty' }
      }
    },
    StatsDashboardResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: [
            'totalShifts',
            'totalShiftHours',
            'pendingWishesCount',
            'activeBaristasCount',
            'totalPayroll',
            'totalPenaltiesInPeriod',
            'netLaborCost'
          ],
          properties: {
            totalShifts: { type: 'integer', example: 120 },
            totalShiftHours: { type: 'number', example: 860.5 },
            pendingWishesCount: { type: 'integer', example: 7 },
            activeBaristasCount: { type: 'integer', example: 18 },
            totalPayroll: { type: 'number', example: 301200 },
            totalPenaltiesInPeriod: { type: 'number', example: 2500 },
            netLaborCost: { type: 'number', example: 298700 }
          }
        }
      }
    },
    StatsUserSummaryResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: [
            'userId',
            'totalShiftsInPeriod',
            'totalHoursInPeriod',
            'wishesSubmitted',
            'hourlyRate',
            'totalIncome',
            'totalPenaltiesAmount',
            'netEarnings',
            'pastShiftsCount',
            'futurePublishedShiftsCount'
          ],
          properties: {
            userId: { $ref: '#/components/schemas/ObjectId' },
            totalShiftsInPeriod: { type: 'integer', example: 22 },
            totalHoursInPeriod: { type: 'number', example: 176 },
            wishesSubmitted: { type: 'integer', example: 4 },
            hourlyRate: { type: 'number', example: 350 },
            totalIncome: { type: 'number', example: 61600 },
            totalPenaltiesAmount: { type: 'number', example: 1000 },
            netEarnings: { type: 'number', example: 60600 },
            pastShiftsCount: { type: 'integer', example: 18 },
            futurePublishedShiftsCount: { type: 'integer', example: 4 }
          }
        }
      }
    },
    InternalIdentityAuthResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['user'],
          properties: {
            user: { $ref: '#/components/schemas/IdentityUserShort' }
          }
        }
      }
    },
    InternalIdentityUserResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['user'],
          properties: {
            user: { $ref: '#/components/schemas/IdentityUserShort' }
          }
        }
      }
    },
    InternalBaristasCountResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: ['count'],
          properties: {
            count: { type: 'integer', example: 12 }
          }
        }
      }
    },
    InternalSchedulingDashboardResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: [
            'totalShifts',
            'totalShiftHours',
            'pendingWishesCount',
            'totalPayroll',
            'totalPenaltiesInPeriod',
            'netLaborCost'
          ],
          properties: {
            totalShifts: { type: 'integer', example: 120 },
            totalShiftHours: { type: 'number', example: 860.5 },
            pendingWishesCount: { type: 'integer', example: 7 },
            totalPayroll: { type: 'number', example: 301200 },
            totalPenaltiesInPeriod: { type: 'number', example: 2500 },
            netLaborCost: { type: 'number', example: 298700 }
          }
        }
      }
    },
    InternalSchedulingUserSummaryResponse: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', example: true },
        data: {
          type: 'object',
          required: [
            'totalShiftsInPeriod',
            'totalHoursInPeriod',
            'wishesSubmitted',
            'totalPenaltiesAmount',
            'pastShiftsCount',
            'futureShiftsCount'
          ],
          properties: {
            totalShiftsInPeriod: { type: 'integer', example: 22 },
            totalHoursInPeriod: { type: 'number', example: 176 },
            wishesSubmitted: { type: 'integer', example: 4 },
            totalPenaltiesAmount: { type: 'number', example: 1000 },
            pastShiftsCount: { type: 'integer', example: 18 },
            futureShiftsCount: { type: 'integer', example: 4 }
          }
        }
      }
    },
    LoginRequest: {
      type: 'object',
      required: ['password'],
      anyOf: [{ required: ['login'] }, { required: ['email'] }],
      properties: {
        login: {
          type: 'string',
          example: 'test.barista',
          description: 'Логин (username) Moodle. Основной способ авторизации в Moodle.'
        },
        email: {
          type: 'string',
          format: 'email',
          example: 'admin@example.com',
          description:
            'Legacy поле для обратной совместимости: временный fallback для старой локальной email-авторизации.'
        },
        password: { type: 'string', minLength: 6, example: '<your-password>' }
      }
    },
    RefreshRequest: {
      type: 'object',
      required: ['refreshToken'],
      properties: {
        refreshToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' }
      }
    },
    CreateUserRequest: {
      type: 'object',
      required: ['email', 'fullName'],
      anyOf: [{ required: ['password'] }, { required: ['moodleId'] }],
      properties: {
        email: { type: 'string', format: 'email', example: 'barista@example.com' },
        moodleId: {
          type: 'integer',
          minimum: 1,
          example: 669,
          description: 'Опциональный ID Moodle. Вместо пароля можно передать moodleId.'
        },
        password: { type: 'string', minLength: 6, example: 'securePass123' },
        fullName: { type: 'string', minLength: 2, maxLength: 100, example: 'Анна Смирнова' },
        lastName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Смирнова'
        },
        firstName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Анна'
        },
        patronymic: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Сергеевна'
        },
        birthDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:04:1998'
        },
        phone: {
          type: 'string',
          nullable: true,
          maxLength: 30,
          example: '+7 000 000-00-00'
        },
        role: { allOf: [{ $ref: '#/components/schemas/Role' }], default: 'barista' },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true
        },
        hourlyRate: { type: 'number', minimum: 0, example: 0, default: 0 },
        position: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Стажер',
          description:
            'Синхронизируется с role. Допустимые значения: Администратор, Менеджер, Управляющий, Бариста, Стажер.'
        },
        employmentDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:01:2026'
        },
        adaptationCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '01:02:2026'
        },
        trainingCenterStartedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '05:02:2026'
        },
        trainingCenterCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '20:02:2026'
        },
        medicalExamExpiresAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:06:2026'
        },
        medicalBookStatus: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        medicalBookAdmissionAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookFluorographyAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTherapistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDermatovenerologistAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSyphilisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookLorAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDentistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookBacAnalysisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTyphoidAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookHelminthsAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookStaphylococcusAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSanMinimumAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalReminderDays: { type: 'integer', minimum: 1, maximum: 365, example: 14 },
        medicalCertificates: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'date'],
            properties: {
              name: { type: 'string', maxLength: 120, example: 'Флюорография' },
              date: {
                type: 'string',
                description: 'ISO дата или DD:MM:YYYY',
                example: '15:06:2026'
              }
            }
          }
        },
        terminationDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '31:12:2026'
        },
        employmentStatus: { type: 'string', nullable: true, maxLength: 100, example: 'Работает' },
        staffComment: { type: 'string', nullable: true, maxLength: 250, example: 'Уверенный старт' }
      }
    },
    UpdateUserRequest: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', example: 'updated@example.com' },
        moodleId: {
          type: 'integer',
          minimum: 1,
          example: 670
        },
        password: { type: 'string', minLength: 6, example: 'newPass123' },
        fullName: { type: 'string', minLength: 2, maxLength: 100, example: 'Анна Смирнова' },
        lastName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Смирнова'
        },
        firstName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Анна'
        },
        patronymic: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Сергеевна'
        },
        birthDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:04:1998'
        },
        phone: {
          type: 'string',
          nullable: true,
          maxLength: 30,
          example: '+7 000 000-00-00'
        },
        role: { $ref: '#/components/schemas/Role' },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true
        },
        hourlyRate: { type: 'number', minimum: 0, example: 350 },
        position: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Бариста',
          description:
            'Синхронизируется с role. Допустимые значения: Администратор, Менеджер, Управляющий, Бариста, Стажер.'
        },
        employmentDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:01:2026'
        },
        adaptationCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '01:02:2026'
        },
        trainingCenterStartedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '05:02:2026'
        },
        trainingCenterCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '20:02:2026'
        },
        medicalExamExpiresAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:06:2026'
        },
        medicalBookStatus: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        medicalBookAdmissionAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookFluorographyAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTherapistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDermatovenerologistAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSyphilisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookLorAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDentistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookBacAnalysisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTyphoidAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookHelminthsAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookStaphylococcusAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSanMinimumAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalReminderDays: { type: 'integer', minimum: 1, maximum: 365, example: 14 },
        medicalCertificates: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'date'],
            properties: {
              name: { type: 'string', maxLength: 120, example: 'Флюорография' },
              date: {
                type: 'string',
                description: 'ISO дата или DD:MM:YYYY',
                example: '15:06:2026'
              }
            }
          }
        },
        terminationDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '31:12:2026'
        },
        employmentStatus: { type: 'string', nullable: true, maxLength: 100, example: 'Работает' },
        staffComment: { type: 'string', nullable: true, maxLength: 250, example: 'Уверенный старт' },
        isActive: { type: 'boolean', example: true }
      }
    },
    UpdateStaffProfileRequest: {
      type: 'object',
      minProperties: 1,
      properties: {
        email: {
          type: 'string',
          format: 'email',
          example: 'trainee@example.com',
          description: 'Email сотрудника. Доступно admin/manager/supervisor в рамках своей кофейни.'
        },
        role: {
          allOf: [{ $ref: '#/components/schemas/Role' }],
          description: 'Изменение роли. Доступно только admin.'
        },
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          nullable: true,
          description:
            'Изменение привязки к кофейне. Admin может менять свободно; manager/supervisor — только в рамках своей кофейни.'
        },
        fullName: { type: 'string', minLength: 2, maxLength: 100, example: 'Анна Смирнова' },
        lastName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Смирнова'
        },
        firstName: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Анна'
        },
        patronymic: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Сергеевна'
        },
        birthDate: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY',
          example: '15:04:1998'
        },
        phone: {
          type: 'string',
          nullable: true,
          maxLength: 30,
          example: '+7 000 000-00-00'
        },
        position: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Стажер',
          description:
            'Изменение должности может менять role для явных значений (Бариста, Менеджер, Управляющий, Администратор). "Стажер" не меняет role, но требует trainingCenterCompletedAt=null; доступен для barista и manager.'
        },
        employmentDate: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        adaptationCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        trainingCenterStartedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        trainingCenterCompletedAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalExamExpiresAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookStatus: {
          type: 'string',
          nullable: true,
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        medicalBookAdmissionAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookFluorographyAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTherapistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDermatovenerologistAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSyphilisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookLorAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookDentistAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookBacAnalysisAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookTyphoidAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookHelminthsAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalBookStaphylococcusAt: {
          type: 'string',
          nullable: true,
          description: 'ISO дата или DD:MM:YYYY'
        },
        medicalBookSanMinimumAt: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        medicalReminderDays: { type: 'integer', minimum: 1, maximum: 365, example: 14 },
        medicalCertificates: {
          type: 'array',
          nullable: true,
          items: {
            type: 'object',
            required: ['name', 'date'],
            properties: {
              name: { type: 'string', maxLength: 120, example: 'Флюорография' },
              date: {
                type: 'string',
                description: 'ISO дата или DD:MM:YYYY'
              }
            }
          }
        },
        terminationDate: { type: 'string', nullable: true, description: 'ISO дата или DD:MM:YYYY' },
        status: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Работает',
          description: 'Короткий alias поля employmentStatus'
        },
        employmentStatus: {
          type: 'string',
          nullable: true,
          maxLength: 100,
          example: 'Работает',
          description: 'Статус сотрудника'
        },
        comment: {
          type: 'string',
          nullable: true,
          maxLength: 250,
          example: 'Комментарий',
          description: 'Короткий alias поля staffComment'
        },
        staffComment: {
          type: 'string',
          nullable: true,
          maxLength: 250,
          example: 'Комментарий',
          description: 'Комментарий менеджера/администратора'
        }
      }
    },
    CreateCoffeeShopRequest: {
      type: 'object',
      required: ['name', 'address', 'phone'],
      properties: {
        name: { type: 'string', maxLength: 100, example: 'Simple Coffee Арбат' },
        moodleName: {
          type: 'string',
          maxLength: 100,
          nullable: true,
          example: 'SC Арбат',
          description: 'Исходное название филиала из Moodle для стабильной синхронизации.'
        },
        srspch: {
          type: 'integer',
          minimum: 0,
          example: 12,
          description: 'СРСПЧ (ручной ввод).'
        },
        address: { type: 'string', maxLength: 255, example: 'Москва, ул. Арбат, 12' },
        phone: { type: 'string', maxLength: 20, example: '+7 000 000-00-00' },
        openTime: { type: 'string', pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$', example: '08:00' },
        closeTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '22:00'
        },
        timezone: { type: 'string', example: 'Asia/Yekaterinburg' }
      }
    },
    UpdateCoffeeShopRequest: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 100, example: 'Simple Coffee Арбат' },
        moodleName: {
          type: 'string',
          maxLength: 100,
          nullable: true,
          example: 'SC Арбат'
        },
        srspch: {
          type: 'integer',
          minimum: 0,
          example: 15,
          description: 'СРСПЧ (ручной ввод).'
        },
        address: { type: 'string', maxLength: 255, example: 'Москва, ул. Арбат, 12' },
        phone: { type: 'string', maxLength: 20, example: '+7 000 000-00-00' },
        openTime: { type: 'string', pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$', example: '09:00' },
        closeTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '23:00'
        },
        timezone: { type: 'string', example: 'Asia/Yekaterinburg' },
        isActive: { type: 'boolean', example: true }
      }
    },
    CreateShiftRequest: {
      type: 'object',
      required: ['user', 'coffeeShop', 'date', 'type'],
      properties: {
        user: { $ref: '#/components/schemas/ObjectId' },
        coffeeShop: { $ref: '#/components/schemas/ObjectId' },
        date: {
          type: 'string',
          format: 'date-time',
          example: '2026-02-20T00:00:00.000Z'
        },
        type: {
          type: 'string',
          enum: ['work'],
          example: 'work'
        },
        startTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '09:00',
          description: 'Обязательно для type=work'
        },
        endTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '18:00',
          description: 'Обязательно для type=work'
        },
        comment: { type: 'string', example: 'Подмена по договоренности' }
      }
    },
    UpdateShiftRequest: {
      type: 'object',
      properties: {
        user: { $ref: '#/components/schemas/ObjectId' },
        coffeeShop: { $ref: '#/components/schemas/ObjectId' },
        date: { type: 'string', format: 'date-time' },
        type: {
          type: 'string',
          enum: ['work']
        },
        startTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '10:00'
        },
        endTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '19:00'
        },
        comment: { type: 'string', example: 'Смена времени начала' }
      }
    },
    CreateVacancyRequest: {
      type: 'object',
      required: ['date', 'startTime', 'endTime', 'peopleNeeded', 'roleNeeded', 'contact'],
      properties: {
        coffeeShop: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          description:
            'ID кофейни. Для admin можно передать любую кофейню; для manager/supervisor игнорируется и берется из профиля.'
        },
        date: { type: 'string', format: 'date-time', example: '2026-02-20T00:00:00.000Z' },
        startTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '12:00'
        },
        endTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '16:00'
        },
        peopleNeeded: { type: 'integer', minimum: 1, example: 2 },
        roleNeeded: { $ref: '#/components/schemas/VacancyRole' },
        contact: { type: 'string', example: '@manager' }
      }
    },
    CancelVacancyRequest: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          minLength: 2,
          maxLength: 500,
          nullable: true,
          example: 'Отмена из-за изменения загрузки кофейни'
        }
      }
    },
    AssignVacancyCandidatesRequest: {
      type: 'object',
      required: ['candidates'],
      properties: {
        candidates: {
          type: 'array',
          minItems: 1,
          maxItems: 15,
          items: {
            type: 'object',
            required: ['userId', 'contact'],
            properties: {
              userId: { $ref: '#/components/schemas/ObjectId' },
              contact: { type: 'string', example: '+7 000 000-00-00' }
            }
          }
        }
      }
    },
    CreateWishRequest: {
      type: 'object',
      required: ['date', 'type'],
      properties: {
        date: { type: 'string', format: 'date-time', example: '2026-02-21T00:00:00.000Z' },
        type: {
          type: 'string',
          enum: ['work', 'swap'],
          example: 'work'
        },
        startTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '10:00',
          description: 'Для work-заявок'
        },
        endTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$',
          example: '18:00',
          description: 'Для work-заявок'
        },
        comment: { type: 'string', example: 'Нужно позже начать смену' },
        swapWithUser: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          description: 'Обязательно для type=swap'
        }
      }
    },
    UpdateWishRequest: {
      type: 'object',
      properties: {
        date: { type: 'string', format: 'date-time' },
        type: {
          type: 'string',
          enum: ['work', 'swap']
        },
        startTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$'
        },
        endTime: {
          type: 'string',
          pattern: '^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$'
        },
        comment: { type: 'string' },
        swapWithUser: { $ref: '#/components/schemas/ObjectId' }
      }
    },
    UpdateWishStatusRequest: {
      type: 'object',
      required: ['status'],
      properties: {
        status: {
          type: 'string',
          enum: ['approved', 'rejected'],
          example: 'approved'
        }
      }
    },
    CreatePenaltyRequest: {
      type: 'object',
      required: ['userId', 'amount', 'reason', 'date'],
      properties: {
        userId: { $ref: '#/components/schemas/ObjectId' },
        coffeeShopId: {
          allOf: [{ $ref: '#/components/schemas/ObjectId' }],
          description: 'Для admin обязателен, для manager/supervisor игнорируется'
        },
        amount: { type: 'number', minimum: 0.01, example: 500 },
        reason: { type: 'string', minLength: 3, maxLength: 255, example: 'Опоздание на смену' },
        date: { type: 'string', format: 'date-time', example: '2026-02-14T09:30:00.000Z' },
        notes: { type: 'string', maxLength: 500, example: 'Повторный случай за месяц' }
      }
    },
    InternalAuthenticateRequest: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email', example: 'admin@example.com' },
        password: { type: 'string', example: '<your-password>' }
      }
    }
  },
  parameters: {
    IdPathParam: {
      name: 'id',
      in: 'path',
      required: true,
      description: 'ID сущности',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    UserIdPathParam: {
      name: 'userId',
      in: 'path',
      required: true,
      description: 'ID пользователя',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    PageQuery: {
      name: 'page',
      in: 'query',
      description: 'Номер страницы',
      schema: { type: 'integer', minimum: 1, default: 1 }
    },
    LimitQuery: {
      name: 'limit',
      in: 'query',
      description: 'Размер страницы',
      schema: { type: 'integer', minimum: 1, maximum: 500, default: 10 }
    },
    RoleQuery: {
      name: 'role',
      in: 'query',
      description: 'Фильтр по роли',
      schema: { $ref: '#/components/schemas/Role' }
    },
    SearchQuery: {
      name: 'search',
      in: 'query',
      description: 'Поиск по имени/email/названию',
      schema: { type: 'string', minLength: 1, maxLength: 100 }
    },
    VacancySearchQuery: {
      name: 'query',
      in: 'query',
      description: 'Поиск кандидатов по ФИО',
      schema: { type: 'string', minLength: 2, maxLength: 100 }
    },
    VacancyRoleQuery: {
      name: 'roleNeeded',
      in: 'query',
      description: 'Фильтр по требуемой роли вакансии',
      schema: { $ref: '#/components/schemas/VacancyRole' }
    },
    VacancyStateQuery: {
      name: 'state',
      in: 'query',
      description: 'Фильтр по состоянию вакансии',
      schema: { $ref: '#/components/schemas/VacancyState' }
    },
    VacancyCandidateRoleQuery: {
      name: 'role',
      in: 'query',
      description: 'Фильтр кандидатов по роли',
      schema: { $ref: '#/components/schemas/VacancyRole' }
    },
    IncludeDeletedQuery: {
      name: 'includeDeleted',
      in: 'query',
      description: 'Показывать удаленные записи',
      schema: { type: 'boolean' }
    },
    MoodleCriteriaKeyQuery: {
      name: 'criteriaKey',
      in: 'query',
      description:
        'Ключ критерия Moodle для core_user_get_users. По умолчанию используется значение из MOODLE_SYNC_CRITERIA_KEY (обычно email).',
      schema: { type: 'string', example: 'email' }
    },
    MoodleCriteriaValueQuery: {
      name: 'criteriaValue',
      in: 'query',
      description:
        'Значение критерия Moodle для core_user_get_users. По умолчанию используется MOODLE_SYNC_CRITERIA_VALUE (обычно %).',
      schema: { type: 'string', example: '%' }
    },
    MoodleFieldQuery: {
      name: 'field',
      in: 'query',
      required: true,
      description: 'Название поля Moodle для core_user_get_users_by_field.',
      schema: { type: 'string', example: 'email' }
    },
    MoodleValuesQuery: {
      name: 'values',
      in: 'query',
      required: true,
      description:
        'Список значений для core_user_get_users_by_field. Передается строкой через запятую.',
      schema: { type: 'string', example: 'barista1@example.com,barista2@example.com' }
    },
    ProfosmotrOrganizationRefQuery: {
      name: 'organizationRef',
      in: 'query',
      description:
        'Ref организации в lk.profosmotrekb.ru. Если не передан для sync, будут обработаны все организации из PROFOSMOTR_ORGANIZATIONS.',
      schema: {
        type: 'string',
        example: '00000000-0000-4000-8000-000000000001'
      }
    },
    IsActiveQuery: {
      name: 'isActive',
      in: 'query',
      description: 'Фильтр активных сущностей',
      schema: { type: 'boolean' }
    },
    CoffeeShopQuery: {
      name: 'coffeeShop',
      in: 'query',
      description: 'Фильтр по кофейне',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    StaffCoffeeShopQuery: {
      name: 'coffeeShop',
      in: 'query',
      description:
        'Фильтр по кофейням для staff-table. Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: { $ref: '#/components/schemas/ObjectId' },
        example: [OBJECT_ID_EXAMPLE, '000000000000000000000003']
      }
    },
    StaffSummaryCoffeeShopQuery: {
      name: 'coffeeShop',
      in: 'query',
      description:
        'Фильтр по кофейням для staff-summary. Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: { $ref: '#/components/schemas/ObjectId' },
        example: [OBJECT_ID_EXAMPLE, '000000000000000000000003']
      }
    },
    StaffPositionQuery: {
      name: 'position',
      in: 'query',
      description:
        'Фильтр по должностям (Администратор, Менеджер, Управляющий, Бариста, Стажер). Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: { type: 'string' },
        example: ['Стажер', 'Управляющий']
      }
    },
    StaffMedicalExamStatusQuery: {
      name: 'medicalExamStatus',
      in: 'query',
      description:
        'Фильтр по статусу медосмотра. Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['Медосмотр пройден', 'Нужно пройти медосмотр', 'Нельзя допускать до работы', 'Нет данных']
        },
        example: ['Нужно пройти медосмотр', 'Нельзя допускать до работы']
      }
    },
    StaffEmployeeStatusQuery: {
      name: 'employeeStatus',
      in: 'query',
      description:
        'Фильтр по статусу сотрудника. Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: { type: 'string' },
        example: ['Активен', 'Уволен']
      }
    },
    MedicalBookStatusQuery: {
      name: 'status',
      in: 'query',
      description:
        'Фильтр по статусу медкнижки. Можно передать несколько значений через запятую.',
      style: 'form',
      explode: false,
      schema: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
        },
        example: ['Пройден', 'Просрочен']
      }
    },
    CoffeeShopIdQuery: {
      name: 'coffeeShopId',
      in: 'query',
      description: 'ID кофейни',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    UserQuery: {
      name: 'user',
      in: 'query',
      description: 'Фильтр по пользователю',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    PenaltyUserIdQuery: {
      name: 'userId',
      in: 'query',
      description: 'Фильтр по пользователю',
      schema: { $ref: '#/components/schemas/ObjectId' }
    },
    DateFromQuery: {
      name: 'dateFrom',
      in: 'query',
      description: 'Начальная дата периода (ISO)',
      schema: { type: 'string', format: 'date-time' }
    },
    DateToQuery: {
      name: 'dateTo',
      in: 'query',
      description: 'Конечная дата периода (ISO)',
      schema: { type: 'string', format: 'date-time' }
    },
    ShiftTypeQuery: {
      name: 'type',
      in: 'query',
      description: 'Тип смены',
      schema: {
        type: 'string',
        enum: ['work']
      }
    },
    WishTypeQuery: {
      name: 'type',
      in: 'query',
      description: 'Тип пожелания',
      schema: {
        type: 'string',
        enum: ['work', 'swap']
      }
    },
    WishStatusQuery: {
      name: 'status',
      in: 'query',
      description: 'Статус пожелания',
      schema: {
        type: 'string',
        enum: ['pending', 'approved', 'rejected']
      }
    }
  },
  requestBodies: {
    LoginRequestBody: {
      required: true,
      description: 'Данные для входа',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/LoginRequest' }
        }
      }
    },
    RefreshRequestBody: {
      required: true,
      description: 'Refresh-токен для обновления access-токена',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/RefreshRequest' }
        }
      }
    },
    CreateUserRequestBody: {
      required: true,
      description: 'Данные нового пользователя',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateUserRequest' }
        }
      }
    },
    UpdateUserRequestBody: {
      required: true,
      description: 'Поля для обновления пользователя',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateUserRequest' }
        }
      }
    },
    UpdateStaffProfileRequestBody: {
      required: true,
      description:
        'Обновление кадровых полей сотрудника (для admin, manager и supervisor; manager/supervisor ограничены своей кофейней).',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateStaffProfileRequest' }
        }
      }
    },
    UpdateUserMedicalBookRequestBody: {
      required: true,
      description:
        'Обновление полей медкнижки сотрудника (для admin, manager и supervisor; manager/supervisor ограничены своей кофейней).',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateUserMedicalBookRequest' }
        }
      }
    },
    CreateCoffeeShopRequestBody: {
      required: true,
      description: 'Данные новой кофейни',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateCoffeeShopRequest' }
        }
      }
    },
    UpdateCoffeeShopRequestBody: {
      required: true,
      description: 'Поля для обновления кофейни',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateCoffeeShopRequest' }
        }
      }
    },
    CreateShiftRequestBody: {
      required: true,
      description: 'Данные новой смены',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateShiftRequest' }
        }
      }
    },
    UpdateShiftRequestBody: {
      required: true,
      description: 'Поля для обновления смены',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateShiftRequest' }
        }
      }
    },
    CreateVacancyRequestBody: {
      required: true,
      description: 'Данные новой вакансии',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateVacancyRequest' }
        }
      }
    },
    CancelVacancyRequestBody: {
      required: false,
      description:
        'Причина отмены вакансии. Обязательна, если на вакансию уже записаны сотрудники.',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CancelVacancyRequest' }
        }
      }
    },
    AssignVacancyCandidatesRequestBody: {
      required: true,
      description: 'Назначение кандидатов на вакансию',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/AssignVacancyCandidatesRequest' }
        }
      }
    },
    CreateWishRequestBody: {
      required: true,
      description: 'Данные пожелания бариста',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreateWishRequest' }
        }
      }
    },
    UpdateWishRequestBody: {
      required: true,
      description: 'Поля для редактирования пожелания',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateWishRequest' }
        }
      }
    },
    UpdateWishStatusRequestBody: {
      required: true,
      description: 'Изменение статуса пожелания',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateWishStatusRequest' }
        }
      }
    },
    CreatePenaltyRequestBody: {
      required: true,
      description: 'Данные для создания штрафа',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/CreatePenaltyRequest' }
        }
      }
    },
    InternalAuthenticateRequestBody: {
      required: true,
      description: 'Служебная аутентификация пользователя',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/InternalAuthenticateRequest' }
        }
      }
    }
  },
  responses: {
    UnauthorizedError: jsonResponse(
      'Требуется авторизация или токен невалиден',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Invalid or expired token' }
    ),
    ForbiddenError: jsonResponse(
      'Недостаточно прав для выполнения операции',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Insufficient permissions' }
    ),
    ValidationError: jsonResponse(
      'Ошибка валидации входных данных',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Validation error: \"email\" is required' }
    ),
    NotFoundError: jsonResponse(
      'Сущность не найдена',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Пользователь не найден' }
    ),
    ConflictError: jsonResponse(
      'Конфликт данных (например, дубликат)',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Пользователь с таким email уже существует' }
    ),
    InternalError: jsonResponse(
      'Внутренняя ошибка сервера',
      '#/components/schemas/ErrorResponse',
      { success: false, message: 'Internal server error' }
    )
  }
};

const commonAuthErrors = {
  '401': { $ref: '#/components/responses/UnauthorizedError' },
  '403': { $ref: '#/components/responses/ForbiddenError' },
  '500': { $ref: '#/components/responses/InternalError' }
};

export const healthPath: OpenApiObject = {
  '/health': {
    get: {
      tags: ['Health'],
      summary: 'Проверка состояния сервиса',
      description: 'Возвращает техническую информацию о доступности сервиса.',
      operationId: 'getHealth',
      responses: {
        '200': jsonResponse(
          'Сервис доступен',
          '#/components/schemas/HealthResponse',
          {
            status: 'OK',
            service: 'api-gateway',
            timestamp: '2026-02-17T19:30:53.299Z',
            environment: 'development'
          }
        )
      }
    }
  }
};

export const authPaths: OpenApiObject = {
  '/api/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Вход пользователя',
      description:
        'Авторизация в Moodle идет по логину (username) и паролю, рекомендуется передавать `login`. Поле `email` временно поддерживается для legacy local email/password fallback. Если Moodle-пользователь отсутствует локально, он создается автоматически. Существующие локальные пользователи при входе не перезаписываются данными из Moodle. Email и branch могут быть обогащены через профиль Moodle (`core_user_get_users_by_field`), branch используется для назначения кофейни только при создании нового пользователя.',
      operationId: 'authLogin',
      requestBody: { $ref: '#/components/requestBodies/LoginRequestBody' },
      responses: {
        '200': jsonResponse('Успешный вход', '#/components/schemas/AuthLoginResponse'),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/auth/refresh': {
    post: {
      tags: ['Auth'],
      summary: 'Обновление access-токена',
      description: 'Получение нового access-токена по refresh-токену.',
      operationId: 'authRefresh',
      requestBody: { $ref: '#/components/requestBodies/RefreshRequestBody' },
      responses: {
        '200': jsonResponse(
          'Access-токен обновлен',
          '#/components/schemas/AuthRefreshResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' }
      }
    }
  },
  '/api/auth/logout': {
    post: {
      tags: ['Auth'],
      summary: 'Выход пользователя',
      description: 'Инвалидирует текущий access-токен и удаляет refresh-токен.',
      operationId: 'authLogout',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Выход выполнен',
          '#/components/schemas/SimpleSuccessResponse',
          { success: true, message: 'Logout successful' }
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/auth/me': {
    get: {
      tags: ['Auth'],
      summary: 'Текущий пользователь',
      description: 'Возвращает профиль авторизованного пользователя.',
      operationId: 'authMe',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Профиль пользователя',
          '#/components/schemas/AuthMeResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const usersPaths: OpenApiObject = {
  '/api/users/staff-table': {
    get: {
      tags: ['Users'],
      summary: 'Таблица сотрудников для admin/manager/supervisor',
      description:
        'Возвращает кадровую таблицу для интерфейса руководителя и администратора. Поддерживает сортировку по всем колонкам и мультифильтры: coffeeShop, position, medicalExamStatus, employeeStatus (передаются списком через запятую). Manager/supervisor видит только свою кофейню.',
      operationId: 'getStaffTable',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/StaffCoffeeShopQuery' },
        { $ref: '#/components/parameters/StaffPositionQuery' },
        { $ref: '#/components/parameters/StaffMedicalExamStatusQuery' },
        { $ref: '#/components/parameters/StaffEmployeeStatusQuery' },
        { $ref: '#/components/parameters/RoleQuery' },
        { $ref: '#/components/parameters/IsActiveQuery' },
        { $ref: '#/components/parameters/SearchQuery' },
        {
          name: 'sortBy',
          in: 'query',
          description: 'Поле сортировки',
          schema: {
            type: 'string',
            enum: [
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
            ],
            default: 'fullName'
          }
        },
        {
          name: 'sortOrder',
          in: 'query',
          description: 'Направление сортировки',
          schema: {
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'asc'
          }
        }
      ],
      responses: {
        '200': jsonResponse(
          'Таблица сотрудников',
          '#/components/schemas/StaffTableResponse'
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/users/medical-table': {
    get: {
      tags: ['Users'],
      summary: 'Таблица медкнижек сотрудников для admin/manager/supervisor',
      description:
        'Возвращает таблицу сотрудников с данными медкнижки. Поддерживает сортировку по всем колонкам, фильтр по кофейням и фильтр по статусу медкнижки. Manager/supervisor видит только свою кофейню.',
      operationId: 'getMedicalWorkersTable',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/StaffCoffeeShopQuery' },
        { $ref: '#/components/parameters/MedicalBookStatusQuery' },
        { $ref: '#/components/parameters/SearchQuery' },
        {
          name: 'sortBy',
          in: 'query',
          description: 'Поле сортировки',
          schema: {
            type: 'string',
            enum: [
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
            ],
            default: 'fullName'
          }
        },
        {
          name: 'sortOrder',
          in: 'query',
          description: 'Направление сортировки',
          schema: {
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'asc'
          }
        }
      ],
      responses: {
        '200': jsonResponse(
          'Таблица медкнижек сотрудников',
          '#/components/schemas/MedicalWorkersTableResponse'
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/users/staff-summary': {
    get: {
      tags: ['Users'],
      summary: 'Сводная кадровая таблица по кофейням (admin)',
      description:
        'Возвращает сводные метрики по кофейням за период. Доступно только admin. Поддерживает фильтрацию по кофейням (одна или несколько), фильтр периода dateFrom/dateTo и сортировку по всем колонкам. Значение СРСПЧ берется из поля кофейни и хранится в БД.',
      operationId: 'getStaffSummaryTable',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/StaffSummaryCoffeeShopQuery' },
        {
          name: 'sortBy',
          in: 'query',
          description: 'Поле сортировки',
          schema: {
            type: 'string',
            enum: [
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
            ],
            default: 'coffeeShopName'
          }
        },
        {
          name: 'sortOrder',
          in: 'query',
          description: 'Направление сортировки',
          schema: {
            type: 'string',
            enum: ['asc', 'desc'],
            default: 'asc'
          }
        }
      ],
      responses: {
        '200': jsonResponse(
          'Сводная кадровая таблица',
          '#/components/schemas/StaffSummaryResponse'
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/users': {
    get: {
      tags: ['Users'],
      summary: 'Список пользователей',
      description: 'Доступно только admin. Поддерживает пагинацию и фильтры.',
      operationId: 'getUsers',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/RoleQuery' },
        { $ref: '#/components/parameters/CoffeeShopQuery' },
        { $ref: '#/components/parameters/IsActiveQuery' },
        { $ref: '#/components/parameters/SearchQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список пользователей с пагинацией',
          '#/components/schemas/UsersListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['Users'],
      summary: 'Создание пользователя',
      description: 'Доступно только admin.',
      operationId: 'createUser',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreateUserRequestBody' },
      responses: {
        '201': jsonResponse(
          'Пользователь создан',
          '#/components/schemas/UserResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    }
  },
  '/api/users/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Users'],
      summary: 'Пользователь по ID',
      description: 'Доступно только admin.',
      operationId: 'getUserById',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Данные пользователя',
          '#/components/schemas/UserResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    put: {
      tags: ['Users'],
      summary: 'Обновление пользователя',
      description: 'Доступно только admin.',
      operationId: 'updateUser',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateUserRequestBody' },
      responses: {
        '200': jsonResponse(
          'Пользователь обновлен',
          '#/components/schemas/UserResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    },
    delete: {
      tags: ['Users'],
      summary: 'Удаление пользователя',
      description: 'Полное удаление пользователя (не soft delete). Доступно только admin.',
      operationId: 'deleteUser',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Пользователь удален',
          '#/components/schemas/DeleteByIdResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/users/{id}/medical-card': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Users'],
      summary: 'Карточка сотрудника для PopUp',
      description:
        'Детальная карточка сотрудника для PopUp. Доступно admin, manager и supervisor (manager/supervisor только для сотрудников своей кофейни).',
      operationId: 'getUserMedicalCard',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Карточка сотрудника',
          '#/components/schemas/UserMedicalCardResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/users/{id}/medical-book': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Users'],
      summary: 'Данные медкнижки сотрудника',
      description:
        'Возвращает статус и даты медкнижки. Доступно admin, manager и supervisor (manager/supervisor только для сотрудников своей кофейни).',
      operationId: 'getUserMedicalBook',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Данные медкнижки сотрудника',
          '#/components/schemas/UserMedicalBookResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    patch: {
      tags: ['Users'],
      summary: 'Обновление медкнижки сотрудника',
      description:
        'Обновляет даты и статус медкнижки. Доступно admin, manager и supervisor (manager/supervisor только для сотрудников своей кофейни).',
      operationId: 'updateUserMedicalBook',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateUserMedicalBookRequestBody' },
      responses: {
        '200': jsonResponse(
          'Медкнижка сотрудника обновлена',
          '#/components/schemas/UserMedicalBookResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/users/{id}/staff-profile': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    patch: {
      tags: ['Users'],
      summary: 'Обновление кадрового профиля сотрудника',
      description:
        'Обновляет кадровые поля сотрудника. Доступно admin, manager и supervisor (manager/supervisor только для сотрудников своей кофейни). Поля role и coffeeShop может менять только admin. Поля медкнижки поддерживаются для обратной совместимости, но рекомендуется использовать /api/users/{id}/medical-book.',
      operationId: 'updateUserStaffProfile',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateStaffProfileRequestBody' },
      responses: {
        '200': jsonResponse(
          'Профиль сотрудника обновлен',
          '#/components/schemas/UserResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const gatewayAdminMoodlePaths: OpenApiObject = {
  '/api/admin/moodle/sync': {
    post: {
      tags: ['Moodle Sync'],
      summary: 'Запуск синхронизации пользователей из Moodle',
      description:
        'Доступно только admin. Синхронизация работает в create-only режиме: существующие пользователи не обновляются, создаются только новые.',
      operationId: 'adminMoodleSyncUsers',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleCriteriaKeyQuery' },
        { $ref: '#/components/parameters/MoodleCriteriaValueQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Синхронизация выполнена',
          '#/components/schemas/AdminMoodleSyncResponse'
        ),
        ...commonAuthErrors,
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/moodle/raw-users': {
    get: {
      tags: ['Moodle Sync'],
      summary: 'Сырые пользователи Moodle по критерию',
      description:
        'Доступно только admin. Возвращает сырой payload Moodle (`core_user_get_users`) без записи в БД.',
      operationId: 'adminMoodleGetRawUsers',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleCriteriaKeyQuery' },
        { $ref: '#/components/parameters/MoodleCriteriaValueQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сырые пользователи Moodle',
          '#/components/schemas/AdminMoodleRawUsersResponse'
        ),
        ...commonAuthErrors,
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/moodle/raw-users-by-field': {
    get: {
      tags: ['Moodle Sync'],
      summary: 'Сырые пользователи Moodle по полю',
      description:
        'Доступно только admin. Проксирует `core_user_get_users_by_field`, запись в БД не выполняется.',
      operationId: 'adminMoodleGetRawUsersByField',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleFieldQuery' },
        { $ref: '#/components/parameters/MoodleValuesQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сырые пользователи Moodle по полю',
          '#/components/schemas/AdminMoodleRawUsersByFieldResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/moodle/trainee/coffee-shops': {
    get: {
      tags: ['Moodle Sync'],
      summary: 'Список кофеен для создания стажера в Moodle',
      description:
        'Доступно admin и supervisor. Admin получает все активные кофейни, supervisor только свою.',
      operationId: 'adminMoodleTraineeCreatorCoffeeShops',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Список кофеен',
          '#/components/schemas/AdminMoodleTraineeCreatorCoffeeShopsResponse'
        ),
        ...commonAuthErrors,
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/moodle/trainees': {
    post: {
      tags: ['Moodle Sync'],
      summary: 'Создание аккаунта стажера в Moodle',
      description:
        'Доступно admin и supervisor. Создает пользователя Moodle, назначает курсы и добавляет в cohort по конфигурации. Логин равен телефону, пароль рассчитывается по формуле старого Telegram-бота.',
      operationId: 'adminMoodleCreateTrainee',
      security: bearerSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/AdminMoodleCreateTraineeRequest' }
          }
        }
      },
      responses: {
        '201': jsonResponse(
          'Аккаунт стажера создан',
          '#/components/schemas/AdminMoodleCreateTraineeResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/profosmotr/sync': {
    post: {
      tags: ['Profosmotr Sync'],
      summary: 'Ручной запуск синхронизации профосмотров',
      description:
        'Доступно только admin. Если organizationRef не передан, синхронизация выполняется по всем организациям из PROFOSMOTR_ORGANIZATIONS.',
      operationId: 'adminProfosmotrSync',
      security: bearerSecurity,
      parameters: [{ $ref: '#/components/parameters/ProfosmotrOrganizationRefQuery' }],
      responses: {
        '200': jsonResponse(
          'Синхронизация профосмотров выполнена',
          '#/components/schemas/AdminProfosmotrSyncResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/api/admin/profosmotr/raw': {
    get: {
      tags: ['Profosmotr Sync'],
      summary: 'Сырой exportOrganization по организации',
      description:
        'Доступно только admin. Возвращает сырой JSON из lk.profosmotrekb.ru без записи в базу.',
      operationId: 'adminProfosmotrRaw',
      security: bearerSecurity,
      parameters: [{ $ref: '#/components/parameters/ProfosmotrOrganizationRefQuery' }],
      responses: {
        '200': jsonResponse(
          'Сырой ответ профосмотров',
          '#/components/schemas/AdminProfosmotrRawResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
};

export const coffeeShopsPaths: OpenApiObject = {
  '/api/coffee-shops': {
    get: {
      tags: ['CoffeeShops'],
      summary: 'Список кофеен',
      description: 'Доступно только admin.',
      operationId: 'getCoffeeShops',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/IsActiveQuery' },
        { $ref: '#/components/parameters/SearchQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список кофеен с пагинацией',
          '#/components/schemas/CoffeeShopsListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['CoffeeShops'],
      summary: 'Создание кофейни',
      description: 'Доступно только admin.',
      operationId: 'createCoffeeShop',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreateCoffeeShopRequestBody' },
      responses: {
        '201': jsonResponse(
          'Кофейня создана',
          '#/components/schemas/CoffeeShopResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    }
  },
  '/api/coffee-shops/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['CoffeeShops'],
      summary: 'Кофейня по ID',
      description: 'Доступно только admin.',
      operationId: 'getCoffeeShopById',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Данные кофейни',
          '#/components/schemas/CoffeeShopResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    put: {
      tags: ['CoffeeShops'],
      summary: 'Обновление кофейни',
      description: 'Доступно только admin.',
      operationId: 'updateCoffeeShop',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateCoffeeShopRequestBody' },
      responses: {
        '200': jsonResponse(
          'Кофейня обновлена',
          '#/components/schemas/CoffeeShopResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '409': { $ref: '#/components/responses/ConflictError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    delete: {
      tags: ['CoffeeShops'],
      summary: 'Удаление кофейни',
      description:
        'Полное удаление кофейни с отвязкой сотрудников. Доступно только admin.',
      operationId: 'deleteCoffeeShop',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Кофейня удалена',
          '#/components/schemas/DeleteByIdResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const shiftsPaths: OpenApiObject = {
  '/api/shifts': {
    get: {
      tags: ['Shifts'],
      summary: 'Список смен',
      description:
        'Возвращает смены с учетом роли: manager/supervisor видят только свою кофейню, barista может запросить свои смены в любой кофейне через параметр user.',
      operationId: 'getShifts',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/CoffeeShopQuery' },
        { $ref: '#/components/parameters/UserQuery' },
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/ShiftTypeQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список смен с пагинацией',
          '#/components/schemas/ShiftsListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['Shifts'],
      summary: 'Создание смены',
      description: 'Доступно ролям admin, manager и supervisor.',
      operationId: 'createShift',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreateShiftRequestBody' },
      responses: {
        '201': jsonResponse('Смена создана', '#/components/schemas/ShiftResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/shifts/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Shifts'],
      summary: 'Смена по ID',
      operationId: 'getShiftById',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse('Данные смены', '#/components/schemas/ShiftResponse'),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    put: {
      tags: ['Shifts'],
      summary: 'Обновление смены',
      description: 'Доступно ролям admin, manager и supervisor.',
      operationId: 'updateShift',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateShiftRequestBody' },
      responses: {
        '200': jsonResponse('Смена обновлена', '#/components/schemas/ShiftResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    delete: {
      tags: ['Shifts'],
      summary: 'Удаление смены',
      description: 'Доступно ролям admin, manager и supervisor.',
      operationId: 'deleteShift',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Смена удалена',
          '#/components/schemas/SimpleSuccessResponse',
          { success: true, message: 'Смена успешно удалена' }
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const attendancePaths: OpenApiObject = {
  '/api/attendance': {
    get: {
      tags: ['Attendance'],
      summary: 'Attendance для администратора и управляющего',
      description:
        'Возвращает attendance-сессии по выбранному периоду. Admin может смотреть все кофейни, manager/supervisor автоматически ограничиваются своей кофейней.',
      operationId: 'getAttendances',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/CoffeeShopIdQuery' },
        {
          in: 'query',
          name: 'user',
          schema: { $ref: '#/components/schemas/ObjectId' },
          description: 'ID сотрудника для дополнительного фильтра'
        }
      ],
      responses: {
        '200': jsonResponse(
          'Список attendance-сессий',
          '#/components/schemas/AttendancesListResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/attendance/mine': {
    get: {
      tags: ['Attendance'],
      summary: 'Attendance текущего пользователя',
      description:
        'Возвращает attendance-сессии текущего авторизованного сотрудника за выбранный период. Используется для управления кнопками начала и завершения смены в личном расписании.',
      operationId: 'getMyAttendances',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список attendance-сессий пользователя',
          '#/components/schemas/AttendancesListResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/attendance/start': {
    post: {
      tags: ['Attendance'],
      summary: 'Начать смену из кофейни',
      description:
        'Доступно только с разрешенного IP кофейни. Начать можно не раньше чем за 20 минут до начала смены и не позже ее окончания.',
      operationId: 'startAttendance',
      security: bearerSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['shiftId'],
              properties: {
                shiftId: { $ref: '#/components/schemas/ObjectId' }
              }
            }
          }
        }
      },
      responses: {
        '201': jsonResponse('Attendance-сессия создана', '#/components/schemas/AttendanceActionResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '403': { $ref: '#/components/responses/ForbiddenError' },
        '404': { $ref: '#/components/responses/NotFoundError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    }
  },
  '/api/attendance/finish': {
    post: {
      tags: ['Attendance'],
      summary: 'Завершить смену из кофейни',
      description:
        'Завершает активную attendance-сессию текущего пользователя и рассчитывает фактическое и засчитанное время.',
      operationId: 'finishAttendance',
      security: bearerSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['shiftId'],
              properties: {
                shiftId: { $ref: '#/components/schemas/ObjectId' }
              }
            }
          }
        }
      },
      responses: {
        '200': jsonResponse('Attendance-сессия завершена', '#/components/schemas/AttendanceActionResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '403': { $ref: '#/components/responses/ForbiddenError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/attendance/force-finish': {
    post: {
      tags: ['Attendance'],
      summary: 'Принудительно завершить смену',
      description:
        'Позволяет admin, manager или supervisor принудительно завершить активную attendance-сессию после окончания смены. Используется, если сотрудник не завершил смену из кофейни.',
      operationId: 'forceFinishAttendance',
      security: bearerSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['shiftId'],
              properties: {
                shiftId: { $ref: '#/components/schemas/ObjectId' }
              }
            }
          }
        }
      },
      responses: {
        '200': jsonResponse('Attendance-сессия принудительно завершена', '#/components/schemas/AttendanceActionResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '403': { $ref: '#/components/responses/ForbiddenError' },
        '404': { $ref: '#/components/responses/NotFoundError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    }
  }
};

export const vacanciesPaths: OpenApiObject = {
  '/api/vacancies': {
    get: {
      tags: ['Vacancies'],
      summary: 'Список вакансий',
      description:
        'Для manager/supervisor возвращает вакансии только своей кофейни. Admin может фильтровать по кофейне.',
      operationId: 'getVacancies',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/CoffeeShopQuery' },
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/VacancyStateQuery' },
        { $ref: '#/components/parameters/VacancyRoleQuery' },
        { $ref: '#/components/parameters/IncludeDeletedQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список вакансий',
          '#/components/schemas/VacanciesListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['Vacancies'],
      summary: 'Создание вакансии',
      description:
        'Доступно ролям admin, manager и supervisor. Для admin можно указать coffeeShop в body (в том числе если в профиле нет кофейни).',
      operationId: 'createVacancy',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreateVacancyRequestBody' },
      responses: {
        '201': jsonResponse(
          'Вакансия создана',
          '#/components/schemas/VacancyResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/vacancies/candidates': {
    get: {
      tags: ['Vacancies'],
      summary: 'Поиск кандидатов',
      description:
        'Поиск сотрудников по части ФИО. Возвращает до 15 записей. Поля: ФИО, должность, кофейня.',
      operationId: 'searchVacancyCandidates',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/VacancySearchQuery' },
        { $ref: '#/components/parameters/VacancyCandidateRoleQuery' },
        { $ref: '#/components/parameters/LimitQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Найденные кандидаты',
          '#/components/schemas/VacancyCandidatesResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/vacancies/moonlighting': {
    get: {
      tags: ['Vacancies'],
      summary: 'Подработки сотрудников',
      description:
        'Список подработок сотрудников выбранной кофейни (для manager/supervisor — только своей).',
      operationId: 'getMoonlighting',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/CoffeeShopQuery' },
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список подработок',
          '#/components/schemas/VacancyMoonlightingResponse'
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/vacancies/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Vacancies'],
      summary: 'Вакансия по ID',
      operationId: 'getVacancyById',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse('Данные вакансии', '#/components/schemas/VacancyResponse'),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    delete: {
      tags: ['Vacancies'],
      summary: 'Удаление или отмена вакансии',
      description:
        'Если на вакансию никто не назначен — она удаляется. Если есть назначенные сотрудники — вакансия отменяется, и reason обязателен.',
      operationId: 'deleteVacancy',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CancelVacancyRequestBody' },
      responses: {
        '200': jsonResponse('Вакансия удалена или отменена', '#/components/schemas/VacancyResponse'),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/vacancies/{id}/assign': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    post: {
      tags: ['Vacancies'],
      summary: 'Назначение кандидатов на вакансию',
      description: 'Создает смены выбранным сотрудникам.',
      operationId: 'assignVacancyCandidates',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/AssignVacancyCandidatesRequestBody' },
      responses: {
        '200': jsonResponse(
          'Кандидаты назначены',
          '#/components/schemas/VacancyResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' }
      }
    }
  },
  '/api/vacancies/{id}/assignments/{assignmentId}': {
    parameters: [
      { $ref: '#/components/parameters/IdPathParam' },
      {
        name: 'assignmentId',
        in: 'path',
        required: true,
        description: 'ID назначения',
        schema: { $ref: '#/components/schemas/ObjectId' }
      }
    ],
    delete: {
      tags: ['Vacancies'],
      summary: 'Удаление кандидата из вакансии',
      operationId: 'removeVacancyAssignment',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Кандидат удален',
          '#/components/schemas/VacancyResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const wishesPaths: OpenApiObject = {
  '/api/wishes': {
    get: {
      tags: ['Wishes'],
      summary: 'Список пожеланий',
      description:
        'Список заявок с учетом роли. barista видит только свои заявки, manager/supervisor своей кофейни.',
      operationId: 'getWishes',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/CoffeeShopQuery' },
        { $ref: '#/components/parameters/UserQuery' },
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/WishTypeQuery' },
        { $ref: '#/components/parameters/WishStatusQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список пожеланий с пагинацией',
          '#/components/schemas/WishesListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['Wishes'],
      summary: 'Создание пожелания',
      description: 'Доступно только barista.',
      operationId: 'createWish',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreateWishRequestBody' },
      responses: {
        '201': jsonResponse('Пожелание создано', '#/components/schemas/WishResponse'),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '409': { $ref: '#/components/responses/ConflictError' }
      }
    }
  },
  '/api/wishes/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Wishes'],
      summary: 'Пожелание по ID',
      operationId: 'getWishById',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Данные пожелания',
          '#/components/schemas/WishResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    put: {
      tags: ['Wishes'],
      summary: 'Редактирование пожелания',
      description: 'Доступно только владельцу-barista, пока заявка в статусе pending.',
      operationId: 'updateWish',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateWishRequestBody' },
      responses: {
        '200': jsonResponse(
          'Пожелание обновлено',
          '#/components/schemas/WishResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    },
    delete: {
      tags: ['Wishes'],
      summary: 'Удаление пожелания',
      description: 'Владелец, manager/supervisor своей кофейни или admin.',
      operationId: 'deleteWish',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Пожелание удалено',
          '#/components/schemas/SimpleSuccessResponse',
          { success: true, message: 'Удалено' }
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/wishes/{id}/status': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    patch: {
      tags: ['Wishes'],
      summary: 'Одобрить/отклонить пожелание',
      description:
        'Доступно manager/supervisor/admin. При approved может автоматически создать/изменить смену.',
      operationId: 'updateWishStatus',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/UpdateWishStatusRequestBody' },
      responses: {
        '200': jsonResponse(
          'Статус пожелания обновлен',
          '#/components/schemas/WishResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const penaltiesPaths: OpenApiObject = {
  '/api/penalties': {
    get: {
      tags: ['Penalties'],
      summary: 'Список штрафов',
      description:
        'Для manager/supervisor автоматически применяется фильтр по его кофейне. Поддерживает фильтры и пагинацию.',
      operationId: 'getPenalties',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/PageQuery' },
        { $ref: '#/components/parameters/LimitQuery' },
        { $ref: '#/components/parameters/PenaltyUserIdQuery' },
        { $ref: '#/components/parameters/CoffeeShopIdQuery' },
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список штрафов',
          '#/components/schemas/PenaltiesListResponse'
        ),
        ...commonAuthErrors
      }
    },
    post: {
      tags: ['Penalties'],
      summary: 'Создание штрафа',
      description: 'Доступно ролям admin, manager и supervisor.',
      operationId: 'createPenalty',
      security: bearerSecurity,
      requestBody: { $ref: '#/components/requestBodies/CreatePenaltyRequestBody' },
      responses: {
        '201': jsonResponse(
          'Штраф успешно создан',
          '#/components/schemas/PenaltyResponse'
        ),
        ...commonAuthErrors,
        '400': { $ref: '#/components/responses/ValidationError' },
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/penalties/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    delete: {
      tags: ['Penalties'],
      summary: 'Удаление штрафа',
      description: 'Доступно ролям admin, manager и supervisor.',
      operationId: 'deletePenalty',
      security: bearerSecurity,
      responses: {
        '200': jsonResponse(
          'Штраф удален',
          '#/components/schemas/SimpleSuccessResponse',
          { success: true, message: 'Штраф успешно удален' }
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const statsPaths: OpenApiObject = {
  '/api/stats/dashboard-summary': {
    get: {
      tags: ['Stats'],
      summary: 'Сводка по дашборду',
      description:
        'Ключевые метрики по сменам/штрафам/пожеланиям. Для manager/supervisor статистика ограничивается его кофейней.',
      operationId: 'getDashboardSummary',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/CoffeeShopIdQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сводка успешно получена',
          '#/components/schemas/StatsDashboardResponse'
        ),
        ...commonAuthErrors
      }
    }
  },
  '/api/stats/dashboard-summary/export': {
    get: {
      tags: ['Stats'],
      summary: 'Экспорт сводки по дашборду',
      description: 'Возвращает Excel-файл.',
      operationId: 'exportDashboardSummary',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/CoffeeShopIdQuery' }
      ],
      responses: {
        '200': xlsxResponse,
        ...commonAuthErrors
      }
    }
  },
  '/api/stats/schedule/export': {
    post: {
      tags: ['Stats'],
      summary: 'Экспорт расписания',
      description:
        'Возвращает Excel-файл с расписанием по выбранной неделе, кофейне, сотрудникам и типам смен.',
      operationId: 'exportSchedule',
      security: bearerSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['dateFrom', 'dateTo'],
              properties: {
                dateFrom: { type: 'string', format: 'date', example: '2026-06-03' },
                dateTo: { type: 'string', format: 'date', example: '2026-06-09' },
                coffeeShopId: {
                  type: 'string',
                  pattern: OBJECT_ID_PATTERN,
                  example: OBJECT_ID_EXAMPLE
                },
                employeeIds: {
                  type: 'array',
                  items: { type: 'string', pattern: OBJECT_ID_PATTERN },
                  description: 'Список ID сотрудников для экспорта'
                },
                shiftTypes: {
                  type: 'array',
                  items: { type: 'string', enum: ['work', 'barista', 'manager'] },
                  description: 'Список типов смен'
                }
              }
            }
          }
        }
      },
      responses: {
        '200': xlsxResponse,
        ...commonAuthErrors
      }
    }
  },
  '/api/stats/user-summary/{userId}': {
    parameters: [{ $ref: '#/components/parameters/UserIdPathParam' }],
    get: {
      tags: ['Stats'],
      summary: 'Сводка по пользователю',
      description:
        'Детальная статистика по конкретному пользователю. barista может смотреть только себя.',
      operationId: 'getUserSummary',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Статистика пользователя',
          '#/components/schemas/StatsUserSummaryResponse'
        ),
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  },
  '/api/stats/user-summary/{userId}/export': {
    parameters: [{ $ref: '#/components/parameters/UserIdPathParam' }],
    get: {
      tags: ['Stats'],
      summary: 'Экспорт сводки по пользователю',
      description: 'Возвращает Excel-файл со статистикой пользователя.',
      operationId: 'exportUserSummary',
      security: bearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': xlsxResponse,
        ...commonAuthErrors,
        '404': { $ref: '#/components/responses/NotFoundError' }
      }
    }
  }
};

export const internalIdentityPaths: OpenApiObject = {
  '/internal/identity/authenticate': {
    post: {
      tags: ['Internal Identity'],
      summary: 'Служебная аутентификация',
      description:
        'Внутренний endpoint для проверки email/пароля. Используется auth-service.',
      operationId: 'internalAuthenticateIdentityUser',
      security: serviceTokenSecurity,
      requestBody: { $ref: '#/components/requestBodies/InternalAuthenticateRequestBody' },
      responses: {
        '200': jsonResponse(
          'Учетные данные валидны',
          '#/components/schemas/InternalIdentityAuthResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/users/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPathParam' }],
    get: {
      tags: ['Internal Identity'],
      summary: 'Получить пользователя по ID (внутренний)',
      operationId: 'internalGetIdentityUserById',
      security: serviceTokenSecurity,
      responses: {
        '200': jsonResponse(
          'Пользователь найден',
          '#/components/schemas/InternalIdentityUserResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '404': { $ref: '#/components/responses/NotFoundError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/users/search': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Поиск пользователей (внутренний)',
      operationId: 'internalSearchIdentityUsers',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/VacancySearchQuery' },
        { $ref: '#/components/parameters/VacancyCandidateRoleQuery' },
        { $ref: '#/components/parameters/LimitQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Список пользователей',
          '#/components/schemas/VacancyCandidatesResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/baristas/count': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Количество активных бариста (внутренний)',
      operationId: 'internalCountActiveBaristas',
      security: serviceTokenSecurity,
      parameters: [{ $ref: '#/components/parameters/CoffeeShopIdQuery' }],
      responses: {
        '200': jsonResponse(
          'Количество получено',
          '#/components/schemas/InternalBaristasCountResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/moodle/sync': {
    post: {
      tags: ['Internal Identity'],
      summary: 'Синхронизация пользователей из Moodle (внутренний)',
      description:
        'Служебный endpoint. Работает в create-only режиме: существующие пользователи не обновляются.',
      operationId: 'internalMoodleSyncUsers',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleCriteriaKeyQuery' },
        { $ref: '#/components/parameters/MoodleCriteriaValueQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Синхронизация выполнена',
          '#/components/schemas/AdminMoodleSyncResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/moodle/raw-users': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Сырые пользователи Moodle по критерию (внутренний)',
      operationId: 'internalMoodleGetRawUsers',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleCriteriaKeyQuery' },
        { $ref: '#/components/parameters/MoodleCriteriaValueQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сырые пользователи Moodle',
          '#/components/schemas/AdminMoodleRawUsersResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/moodle/raw-users-by-field': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Сырые пользователи Moodle по полю (внутренний)',
      operationId: 'internalMoodleGetRawUsersByField',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/MoodleFieldQuery' },
        { $ref: '#/components/parameters/MoodleValuesQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сырые пользователи Moodle по полю',
          '#/components/schemas/AdminMoodleRawUsersByFieldResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/trainee-creator/coffee-shops': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Список кофеен для формы создания стажера (внутренний)',
      operationId: 'internalTraineeCreatorCoffeeShops',
      security: serviceTokenSecurity,
      parameters: [
        {
          in: 'query',
          name: 'role',
          required: true,
          schema: { type: 'string', enum: ['admin', 'supervisor'] },
          description: 'Роль текущего пользователя из gateway.'
        },
        {
          in: 'query',
          name: 'coffeeShopId',
          required: false,
          schema: { $ref: '#/components/schemas/ObjectId' },
          description: 'ID кофейни пользователя (обязательно для supervisor).'
        }
      ],
      responses: {
        '200': jsonResponse(
          'Список кофеен',
          '#/components/schemas/AdminMoodleTraineeCreatorCoffeeShopsResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/moodle/create-trainee': {
    post: {
      tags: ['Internal Identity'],
      summary: 'Создание стажера в Moodle (внутренний)',
      description:
        'Служебный endpoint для gateway. Создает пользователя в Moodle, назначает курсы и добавляет в cohort.',
      operationId: 'internalMoodleCreateTrainee',
      security: serviceTokenSecurity,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: [
                'lastName',
                'firstName',
                'patronymic',
                'email',
                'phone',
                'requesterRole'
              ],
              properties: {
                lastName: { type: 'string' },
                firstName: { type: 'string' },
                patronymic: { type: 'string' },
                email: { type: 'string', format: 'email' },
                phone: { type: 'string', pattern: '^8\\d{10}$' },
                coffeeShopId: { $ref: '#/components/schemas/ObjectId' },
                requesterRole: { type: 'string', enum: ['admin', 'supervisor'] },
                requesterCoffeeShopId: { $ref: '#/components/schemas/ObjectId' }
              }
            }
          }
        }
      },
      responses: {
        '201': jsonResponse(
          'Аккаунт стажера создан',
          '#/components/schemas/AdminMoodleCreateTraineeResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '403': { $ref: '#/components/responses/ForbiddenError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/profosmotr/sync': {
    post: {
      tags: ['Internal Identity'],
      summary: 'Синхронизация профосмотров (внутренний)',
      operationId: 'internalProfosmotrSync',
      security: serviceTokenSecurity,
      parameters: [{ $ref: '#/components/parameters/ProfosmotrOrganizationRefQuery' }],
      responses: {
        '200': jsonResponse(
          'Синхронизация профосмотров выполнена',
          '#/components/schemas/AdminProfosmotrSyncResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/identity/profosmotr/raw': {
    get: {
      tags: ['Internal Identity'],
      summary: 'Сырой exportOrganization профосмотров (внутренний)',
      operationId: 'internalProfosmotrRaw',
      security: serviceTokenSecurity,
      parameters: [{ $ref: '#/components/parameters/ProfosmotrOrganizationRefQuery' }],
      responses: {
        '200': jsonResponse(
          'Сырой ответ профосмотров',
          '#/components/schemas/AdminProfosmotrRawResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
};

export const internalSchedulingPaths: OpenApiObject = {
  '/internal/scheduling/dashboard-summary': {
    get: {
      tags: ['Internal Scheduling'],
      summary: 'Служебная сводка дашборда',
      operationId: 'internalGetSchedulingDashboardSummary',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' },
        { $ref: '#/components/parameters/CoffeeShopIdQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сводка получена',
          '#/components/schemas/InternalSchedulingDashboardResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  },
  '/internal/scheduling/users/{userId}/summary': {
    parameters: [{ $ref: '#/components/parameters/UserIdPathParam' }],
    get: {
      tags: ['Internal Scheduling'],
      summary: 'Служебная сводка по пользователю',
      operationId: 'internalGetSchedulingUserSummary',
      security: serviceTokenSecurity,
      parameters: [
        { $ref: '#/components/parameters/DateFromQuery' },
        { $ref: '#/components/parameters/DateToQuery' }
      ],
      responses: {
        '200': jsonResponse(
          'Сводка пользователя получена',
          '#/components/schemas/InternalSchedulingUserSummaryResponse'
        ),
        '400': { $ref: '#/components/responses/ValidationError' },
        '401': { $ref: '#/components/responses/UnauthorizedError' },
        '500': { $ref: '#/components/responses/InternalError' }
      }
    }
  }
};

export const publicApiPaths: OpenApiObject = {
  ...authPaths,
  ...usersPaths,
  ...coffeeShopsPaths,
  ...shiftsPaths,
  ...attendancePaths,
  ...vacanciesPaths,
  ...wishesPaths,
  ...penaltiesPaths,
  ...statsPaths
};

export const publicApiTags = [
  { name: 'Health', description: 'Технические эндпоинты проверки состояния сервиса' },
  { name: 'Auth', description: 'Аутентификация и работа с JWT-токенами' },
  { name: 'Users', description: 'Управление сотрудниками (admin + кадровые endpoint для manager/supervisor)' },
  { name: 'CoffeeShops', description: 'Управление кофейнями (только admin)' },
  { name: 'Shifts', description: 'Планирование и управление сменами' },
  { name: 'Attendance', description: 'Старт, завершение и просмотр факта выхода на смену из кофейни' },
  { name: 'Vacancies', description: 'Вакансии и подработки между кофейнями' },
  { name: 'Wishes', description: 'Пожелания сотрудников по графику' },
  { name: 'Penalties', description: 'Учет штрафов сотрудников' },
  { name: 'Stats', description: 'Статистика и Excel-выгрузки' }
];

export const gatewayTags = [
  ...publicApiTags,
  {
    name: 'Moodle Sync',
    description:
      'Административные endpoint-ы синхронизации Moodle и создания аккаунтов стажеров'
  },
  {
    name: 'Profosmotr Sync',
    description:
      'Административные endpoint-ы синхронизации данных профосмотров из внешнего кабинета'
  }
];

export const authServiceTags = [
  { name: 'Health', description: 'Технические эндпоинты проверки состояния сервиса' },
  { name: 'Auth', description: 'Аутентификация и работа с JWT-токенами' }
];

export const identityServiceTags = [
  { name: 'Health', description: 'Технические эндпоинты проверки состояния сервиса' },
  { name: 'Users', description: 'Управление сотрудниками (admin + кадровые endpoint для manager/supervisor)' },
  { name: 'CoffeeShops', description: 'Управление кофейнями (только admin)' },
  { name: 'Internal Identity', description: 'Служебные endpoint для межсервисного взаимодействия' }
];

export const schedulingServiceTags = [
  { name: 'Health', description: 'Технические эндпоинты проверки состояния сервиса' },
  { name: 'Shifts', description: 'Планирование и управление сменами' },
  { name: 'Attendance', description: 'Фиксация фактического выхода и завершения смены' },
  { name: 'Vacancies', description: 'Вакансии и подработки между кофейнями' },
  { name: 'Wishes', description: 'Пожелания сотрудников по графику' },
  { name: 'Penalties', description: 'Учет штрафов сотрудников' },
  { name: 'Internal Scheduling', description: 'Служебные endpoint для межсервисной статистики' }
];

export const statsServiceTags = [
  { name: 'Health', description: 'Технические эндпоинты проверки состояния сервиса' },
  { name: 'Stats', description: 'Сводная статистика и выгрузки в Excel' }
];
