import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { Shift } from '../models/Shift';
import { getDashboardSummary, getUserSummary } from './statsController';
import { getIdentityCoffeeShopById, getIdentityUsersByIds } from '../services/identityService';
import { composePersonFullName } from '../utils/personName';
import { getShiftTypeFilterValues } from '../utils/shiftType';

const asSingleString = (value: unknown): string | undefined => {
    if (Array.isArray(value)) {
        return typeof value[0] === 'string' ? value[0] : undefined;
    }

    return typeof value === 'string' ? value : undefined;
};

const asIsoDateString = (value: unknown): string | undefined => {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().slice(0, 10);
    }

    const stringValue = asSingleString(value);
    if (!stringValue) {
        return undefined;
    }

    return stringValue.slice(0, 10);
};

const extractId = (value: any): string => {
    if (!value) {
        return '';
    }

    if (typeof value === 'string') {
        return value;
    }

    if (typeof value === 'object') {
        return String(value.id || value._id || '');
    }

    return String(value);
};

const parseCsvValues = (value: unknown): string[] => {
    if (Array.isArray(value)) {
        return value
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean);
    }

    const raw = asSingleString(value);
    if (typeof raw !== 'string') {
        return [];
    }

    return raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
};

const capitalize = (value: string): string => {
    if (!value) {
        return value;
    }

    return value.charAt(0).toUpperCase() + value.slice(1);
};

const sanitizeFilePart = (value: string): string => {
    return value.replace(/[^\w\u0400-\u04FF-]+/g, '_');
};

const normalizeDateForQuery = (dateString: string, endOfDay = false): Date => {
    const date = new Date(dateString);
    if (endOfDay) {
        date.setHours(23, 59, 59, 999);
    } else {
        date.setHours(0, 0, 0, 0);
    }
    return date;
};

const toObjectIdFilterValues = (values: string[]): string[] => {
    return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
};

const buildScheduleTypeFilter = (values: string[]): string[] => {
    const normalized = values.flatMap((value) => getShiftTypeFilterValues(value));
    return Array.from(new Set(normalized));
};

const formatScheduleDateParts = (value: unknown): { dateLabel: string; dayLabel: string; sortKey: number } => {
    const date = value instanceof Date ? value : new Date(String(value || ''));

    if (Number.isNaN(date.getTime())) {
        return {
            dateLabel: '',
            dayLabel: '',
            sortKey: 0
        };
    }

    const dateLabel = capitalize(
        new Intl.DateTimeFormat('ru-RU', {
            day: 'numeric',
            month: 'long'
        }).format(date)
    );
    const dayLabel = capitalize(
        new Intl.DateTimeFormat('ru-RU', {
            weekday: 'long'
        }).format(date)
    );

    return {
        dateLabel,
        dayLabel,
        sortKey: date.getTime()
    };
};

const formatHours = (value: number): number => {
    const normalized = Number.isFinite(value) ? value : 0;
    return Number(normalized.toFixed(2));
};

const scheduleBorder = {
    top: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
    left: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
    bottom: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
    right: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } }
};

const applyScheduleCellStyle = (
    cell: ExcelJS.Cell,
    options: {
        bold?: boolean;
        align?: 'left' | 'center' | 'right';
        wrapText?: boolean;
    } = {}
) => {
    cell.border = scheduleBorder;
    cell.alignment = {
        vertical: 'middle',
        horizontal: options.align || 'center',
        wrapText: Boolean(options.wrapText)
    };

    if (options.bold) {
        cell.font = { ...(cell.font || {}), bold: true };
    }
};

const buildScheduleDateColumns = (dateFrom?: string, dateTo?: string): Array<{ key: string; label: string }> => {
    if (!dateFrom || !dateTo) {
        return [];
    }

    const start = new Date(dateFrom);
    const end = new Date(dateTo);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start.getTime() > end.getTime()) {
        return [];
    }

    const dates: Array<{ key: string; label: string }> = [];
    const cursor = new Date(start);

    while (cursor.getTime() <= end.getTime()) {
        const key = cursor.toISOString().slice(0, 10);
        const label = capitalize(
            new Intl.DateTimeFormat('ru-RU', {
                day: 'numeric',
                month: 'long'
            }).format(cursor)
        );

        dates.push({ key, label });
        cursor.setDate(cursor.getDate() + 1);
    }

    return dates;
};

const normalizeScheduleTime = (value: unknown): string => {
    if (typeof value !== 'string') {
        return '';
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return '';
    }

    const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (match) {
        return `${match[1].padStart(2, '0')}:${match[2]}`;
    }

    return trimmed;
};

const compareScheduleTimeValues = (left: string, right: string): number => {
    const parseMinutes = (value: string): number | null => {
        const match = value.match(/^(\d{1,2}):(\d{2})$/);
        if (!match) {
            return null;
        }

        return Number(match[1]) * 60 + Number(match[2]);
    };

    const leftMinutes = parseMinutes(left);
    const rightMinutes = parseMinutes(right);

    if (leftMinutes === null && rightMinutes === null) {
        return left.localeCompare(right, 'ru-RU');
    }

    if (leftMinutes === null) {
        return -1;
    }

    if (rightMinutes === null) {
        return 1;
    }

    return leftMinutes - rightMinutes;
};

const toScheduleDateKey = (value: unknown): string => {
    if (!value) {
        return '';
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
    }

    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) {
            return '';
        }

        return trimmed.slice(0, 10);
    }

    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
};

const summarizeDayShifts = (shifts: any[]): { startTime: string; endTime: string; totalHours: number } => {
    const normalizedShifts = shifts
        .map((shift) => ({
            startTime: normalizeScheduleTime(shift.startTime),
            endTime: normalizeScheduleTime(shift.endTime),
            durationHours: Number(shift.durationHours || 0)
        }))
        .filter((shift) => shift.startTime || shift.endTime);

    if (normalizedShifts.length === 0) {
        return {
            startTime: '',
            endTime: '',
            totalHours: 0
        };
    }

    const sortedByStart = [...normalizedShifts].sort((left, right) =>
        compareScheduleTimeValues(left.startTime, right.startTime)
    );
    const sortedByEnd = [...normalizedShifts].sort((left, right) =>
        compareScheduleTimeValues(left.endTime, right.endTime)
    );

    return {
        startTime: sortedByStart[0]?.startTime || '',
        endTime: sortedByEnd[sortedByEnd.length - 1]?.endTime || '',
        totalHours: normalizedShifts.reduce(
            (sum, shift) => sum + (Number.isFinite(shift.durationHours) ? shift.durationHours : 0),
            0
        )
    };
};

// ===== Функция помощник: отправка Excel =====
const sendWorkbook = async (res: Response, workbook: ExcelJS.Workbook, fileName: string) => {
    const asciiFallback = sanitizeFilePart(fileName)
        .replace(/[^\x20-\x7E]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '') || 'export.xlsx';
    const encodedFileName = encodeURIComponent(fileName).replace(/['()]/g, escape).replace(/\*/g, '%2A');

    res.removeHeader('Content-Type');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFileName}`
    );

    await workbook.xlsx.writeBuffer().then((buffer) => res.send(Buffer.from(buffer)));
    res.end();
};

const resolveScheduleCoffeeShopId = (authUser: any, requestedCoffeeShopId?: string): string | undefined => {
    if (authUser?.role === 'admin') {
        return requestedCoffeeShopId || undefined;
    }

    const authCoffeeShopId = typeof authUser?.coffeeShop === 'string'
        ? authUser.coffeeShop.trim()
        : String(authUser?.coffeeShop?._id || authUser?.coffeeShop?.id || '').trim();

    return authCoffeeShopId || undefined;
};

const buildScheduleWorkbook = async (params: {
    shifts: any[];
    employeeIds: string[];
    dateFrom?: string;
    dateTo?: string;
}): Promise<ExcelJS.Workbook> => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Simple Coffee';
    workbook.created = new Date();
    workbook.modified = new Date();

    const sheet = workbook.addWorksheet('Расписание', {
        views: [{ state: 'frozen', xSplit: 2, ySplit: 2 }]
    });

    const dateColumns = buildScheduleDateColumns(params.dateFrom, params.dateTo);
    const shiftUserIds = Array.from(new Set(
        params.shifts
            .map((shift) => extractId(shift.user))
            .filter(Boolean)
    ));
    const employeeIds = Array.from(new Set(
        (params.employeeIds.length > 0 ? params.employeeIds : shiftUserIds)
            .map((id) => id.trim())
            .filter(Boolean)
    ));

    const usersById = await getIdentityUsersByIds(employeeIds);
    const uniqueCoffeeShopIds = Array.from(new Set(
        employeeIds
            .map((employeeId) => usersById[employeeId]?.coffeeShopId || '')
            .filter(Boolean)
    ));

    const coffeeShopEntries = await Promise.all(uniqueCoffeeShopIds.map(async (coffeeShopId) => {
        const coffeeShop = await getIdentityCoffeeShopById(coffeeShopId);
        return [coffeeShopId, coffeeShop] as const;
    }));
    const coffeeShopsById = Object.fromEntries(coffeeShopEntries) as Record<string, any>;

    const shiftsByEmployeeAndDate = new Map<string, Map<string, any[]>>();
    params.shifts.forEach((shift) => {
        const userId = extractId(shift.user);
        const dateKey = toScheduleDateKey(shift.date);

        if (!userId || !dateKey) {
            return;
        }

        if (!shiftsByEmployeeAndDate.has(userId)) {
            shiftsByEmployeeAndDate.set(userId, new Map());
        }

        const employeeDateMap = shiftsByEmployeeAndDate.get(userId)!;
        if (!employeeDateMap.has(dateKey)) {
            employeeDateMap.set(dateKey, []);
        }

        employeeDateMap.get(dateKey)!.push(shift);
    });

    const totalColumns = 2 + (dateColumns.length * 2) + 1;
    sheet.columns = Array.from({ length: totalColumns }, (_, index) => {
        if (index === 0) {
            return { width: 30 };
        }

        if (index === 1) {
            return { width: 28 };
        }

        if (index === totalColumns - 1) {
            return { width: 15 };
        }

        return { width: 11 };
    });

    sheet.getRow(1).height = 26;
    sheet.getRow(2).height = 22;

    sheet.getCell(1, 1).value = 'Сотрудник';
    sheet.getCell(1, 2).value = 'Кофейня';
    sheet.mergeCells(1, 1, 2, 1);
    sheet.mergeCells(1, 2, 2, 2);
    applyScheduleCellStyle(sheet.getCell(1, 1), { bold: true, align: 'center', wrapText: true });
    applyScheduleCellStyle(sheet.getCell(1, 2), { bold: true, align: 'center', wrapText: true });

    const dateStartColumn = 3;
    dateColumns.forEach((dateColumn, index) => {
        const startColumnIndex = dateStartColumn + (index * 2);
        const endColumnIndex = startColumnIndex + 1;

        sheet.mergeCells(1, startColumnIndex, 1, endColumnIndex);
        sheet.getCell(1, startColumnIndex).value = dateColumn.label;
        sheet.getCell(2, startColumnIndex).value = 'Начало';
        sheet.getCell(2, endColumnIndex).value = 'Конец';

        applyScheduleCellStyle(sheet.getCell(1, startColumnIndex), { bold: true, align: 'center', wrapText: true });
        applyScheduleCellStyle(sheet.getCell(2, startColumnIndex), { bold: true, align: 'center', wrapText: true });
        applyScheduleCellStyle(sheet.getCell(2, endColumnIndex), { bold: true, align: 'center', wrapText: true });
    });

    const totalHoursColumnIndex = totalColumns;
    sheet.mergeCells(1, totalHoursColumnIndex, 2, totalHoursColumnIndex);
    sheet.getCell(1, totalHoursColumnIndex).value = 'Часы за неделю';
    applyScheduleCellStyle(sheet.getCell(1, totalHoursColumnIndex), { bold: true, align: 'center', wrapText: true });

    const rows = employeeIds.length > 0 ? employeeIds : shiftUserIds;
    const employeeRows = rows.map((employeeId) => {
        const user = usersById[employeeId];
        const employeeName = user?.fullName || 'Сотрудник';
        const coffeeShopId = user?.coffeeShopId || '';
        const coffeeShop = coffeeShopId ? coffeeShopsById[coffeeShopId] : null;
        const coffeeShopName = coffeeShop?.name || 'Кофейня';
        const employeeDateMap = shiftsByEmployeeAndDate.get(employeeId) || new Map<string, any[]>();

        const rowValues = new Array(totalColumns).fill('');
        rowValues[0] = employeeName;
        rowValues[1] = coffeeShopName;

        let totalHours = 0;

        dateColumns.forEach((dateColumn, index) => {
            const daySummary = summarizeDayShifts(employeeDateMap.get(dateColumn.key) || []);
            const startColumnIndex = 2 + (index * 2);

            rowValues[startColumnIndex] = daySummary.startTime;
            rowValues[startColumnIndex + 1] = daySummary.endTime;
            totalHours += daySummary.totalHours;
        });

        rowValues[totalHoursColumnIndex - 1] = formatHours(totalHours);

        return {
            employeeName,
            coffeeShopName,
            rowValues
        };
    }).sort((left, right) => {
        const byCoffeeShop = left.coffeeShopName.localeCompare(right.coffeeShopName, 'ru-RU', {
            sensitivity: 'base'
        });
        if (byCoffeeShop !== 0) {
            return byCoffeeShop;
        }

        return left.employeeName.localeCompare(right.employeeName, 'ru-RU', {
            sensitivity: 'base'
        });
    });

    if (employeeRows.length === 0) {
        const row = sheet.addRow(['Нет сотрудников по выбранным фильтрам']);
        sheet.mergeCells(row.number, 1, row.number, totalColumns);
        row.height = 22;
        row.eachCell({ includeEmpty: true }, (cell) => {
            applyScheduleCellStyle(cell, { align: 'center', wrapText: true });
        });
    } else {
        employeeRows.forEach((employeeRow) => {
            const row = sheet.addRow(employeeRow.rowValues);
            row.height = 22;
            row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
                const align = columnNumber === 1 || columnNumber === 2 ? 'left' : 'center';
                const wrapText = columnNumber === 1 || columnNumber === 2;
                applyScheduleCellStyle(cell, {
                    align: align as 'left' | 'center' | 'right',
                    wrapText
                });
            });
            row.getCell(totalHoursColumnIndex).numFmt = '0.00';
        });
    }

    return workbook;
};

// ===== DASHBOARD EXPORT =====
export const exportDashboardSummary = async (req: Request, res: Response) => {
    try {
        let statsData: any = null;

        // Изолированный mock объект
        const mockRes: any = {
            status() { return this; },
            json(payload: any) {
                statsData = payload.data;
                return this;
            }
        };
        
        // Вызываем контроллер
        await getDashboardSummary(req, mockRes);

        if (!statsData) {
            return res.status(404).json({ success: false, message: 'Статистика не найдена' });
        }

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Dashboard Summary');

        sheet.columns = [
            { header: 'Метрика', key: 'metric', width: 35 },
            { header: 'Значение', key: 'value', width: 20 },
        ];

        // Превращаем JSON в строки таблицы
        const rows = [
            { metric: 'Всего смен', value: statsData.totalShifts },
            { metric: 'Общее кол-во часов', value: statsData.totalShiftHours },
            { metric: 'Пожеланий в ожидании', value: statsData.pendingWishesCount },
            { metric: 'Активных бариста', value: statsData.activeBaristasCount },
            { metric: 'ФОТ (Payroll)', value: statsData.totalPayroll },
            { metric: 'Штрафы', value: statsData.totalPenaltiesInPeriod },
            { metric: 'Чистые затраты', value: statsData.netLaborCost },
            { metric: 'Attendance часов', value: statsData.attendanceTotalHoursInPeriod || 0 },
            { metric: 'Attendance часов дома', value: statsData.attendanceHomeHoursInPeriod || 0 },
            { metric: 'Attendance часов в других', value: statsData.attendanceOtherHoursInPeriod || 0 },
            { metric: 'Attendance late minutes', value: statsData.attendanceLateMinutesInPeriod || 0 },
            { metric: 'Attendance payroll', value: statsData.attendancePayroll || 0 }
        ];

        sheet.addRows(rows);
        sheet.getRow(1).font = { bold: true };

        await sendWorkbook(res, workbook, 'dashboard_stats.xlsx');

    } catch (err) {
        console.error('exportDashboardSummary error:', err);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'Ошибка генерации Excel' });
        }
    }
};

// ===== SCHEDULE EXPORT =====
export const exportSchedule = async (req: Request, res: Response) => {
    try {
        const authUser = req.user as any;
        const scheduleInput = (req as any).validatedBody || req.validatedQuery || {};
        const dateFrom = asIsoDateString(scheduleInput.dateFrom);
        const dateTo = asIsoDateString(scheduleInput.dateTo);
        const requestedCoffeeShopId = asSingleString(scheduleInput.coffeeShopId);
        const resolvedCoffeeShopId = resolveScheduleCoffeeShopId(authUser, requestedCoffeeShopId);

        const employeeFilterProvided = typeof scheduleInput.employeeIds !== 'undefined';
        const shiftTypeFilterProvided = typeof scheduleInput.shiftTypes !== 'undefined';
        const employeeIds = toObjectIdFilterValues(parseCsvValues(scheduleInput.employeeIds));
        const shiftTypes = buildScheduleTypeFilter(parseCsvValues(scheduleInput.shiftTypes));

        const filter: Record<string, unknown> = {};

        if (resolvedCoffeeShopId) {
            filter.coffeeShop = resolvedCoffeeShopId;
        }

        if (dateFrom || dateTo) {
            filter.date = {};
            if (dateFrom) {
                (filter.date as Record<string, Date>).$gte = normalizeDateForQuery(dateFrom);
            }
            if (dateTo) {
                (filter.date as Record<string, Date>).$lte = normalizeDateForQuery(dateTo, true);
            }
        }

        if (employeeFilterProvided) {
            filter.user = employeeIds.length > 0 ? { $in: employeeIds } : { $in: [] };
        }

        if (shiftTypeFilterProvided) {
            filter.type = shiftTypes.length > 0 ? { $in: shiftTypes } : { $in: [] };
        }

        const shiftDocs = await Shift.find(filter)
            .sort({ date: 1, startTime: 1, user: 1 })
            .lean();

        const workbook = await buildScheduleWorkbook({
            shifts: Array.isArray(shiftDocs) ? shiftDocs : [],
            employeeIds,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined
        });

        const coffeeShopName = resolvedCoffeeShopId
            ? (await getIdentityCoffeeShopById(resolvedCoffeeShopId))?.name || 'coffee_shop'
            : 'all_shops';

        const dateFromPart = dateFrom ? dateFrom.replace(/-/g, '') : 'from';
        const dateToPart = dateTo ? dateTo.replace(/-/g, '') : 'to';
        const filename = `schedule_${sanitizeFilePart(coffeeShopName)}_${dateFromPart}_${dateToPart}.xlsx`;

        await sendWorkbook(res, workbook, filename);
    } catch (err) {
        console.error('exportSchedule error:', err);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'Ошибка генерации Excel расписания' });
        }
    }
};

// ===== USER EXPORT =====
export const exportUserSummary = async (req: Request, res: Response) => {
    try {
        let statsData: any = null;

        const mockRes: any = {
            status() { return this; },
            json(payload: any) {
                statsData = payload.data;
                return this;
            }
        };

        await getUserSummary(req, mockRes);

        if (!statsData) {
            return res.status(404).json({ success: false, message: 'Статистика пользователя не найдена' });
        }

        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('User Stats');

        sheet.columns = [
            { header: 'Параметр', key: 'metric', width: 35 },
            { header: 'Значение', key: 'value', width: 20 },
        ];

        const rows = [
            { metric: 'ID Пользователя', value: statsData.userId },
            { metric: 'Смен в периоде', value: statsData.totalShiftsInPeriod },
            { metric: 'Часов отработано', value: statsData.totalHoursInPeriod },
            { metric: 'Подано пожеланий', value: statsData.wishesSubmitted },
            { metric: 'Ставка (час)', value: statsData.hourlyRate },
            { metric: 'Начислено', value: statsData.totalIncome },
            { metric: 'Штрафов (сумма)', value: statsData.totalPenaltiesAmount },
            { metric: 'К выплате', value: statsData.netEarnings },
            { metric: 'Attendance часов', value: statsData.attendanceTotalHoursInPeriod || 0 },
            { metric: 'Attendance часов дома', value: statsData.attendanceHomeHoursInPeriod || 0 },
            { metric: 'Attendance часов в других', value: statsData.attendanceOtherHoursInPeriod || 0 },
            { metric: 'Attendance late minutes', value: statsData.attendanceLateMinutesInPeriod || 0 },
            { metric: 'Attendance payroll', value: statsData.attendancePayroll || 0 },
            { metric: 'Attendance начислено', value: statsData.attendanceIncome || 0 },
            { metric: 'Attendance к выплате', value: statsData.attendanceNetEarnings || 0 }
        ];

        sheet.addRows(rows);
        sheet.getRow(1).font = { bold: true };

        await sendWorkbook(res, workbook, `user_stats_${statsData.userId}.xlsx`);

    } catch (err) {
        console.error('exportUserSummary error:', err);
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: 'Ошибка формирования файла' });
        }
    }
};
