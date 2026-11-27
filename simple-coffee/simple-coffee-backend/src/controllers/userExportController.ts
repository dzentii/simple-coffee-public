import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { splitMoodleFullName } from '../utils/personName';
import { normalizeCoffeeShopName } from '../models/CoffeeShop';

type PersonnelRole = 'trainee' | 'barista' | 'supervisor' | 'manager' | 'admin';

type ReferralStatus = 'passed' | 'issued' | 'expired' | 'san_minimum' | 'no_data';

type ExportRequest = Request<Record<string, string>, any, { rows?: unknown[] }>;

interface StaffExportRow {
  id?: string;
  fullName?: string | null;
  coffeeShopName?: string | null;
  position?: string | null;
  role?: PersonnelRole | string | null;
  hasMoodleAccount?: boolean | null;
  employmentDate?: unknown;
  adaptationEndDate?: unknown;
  trainingStartDate?: unknown;
  attestationDate?: unknown;
  medicalStatus?: unknown;
  medicalEndDate?: unknown;
  dismissalDate?: unknown;
  terminationDate?: unknown;
  isDismissed?: boolean | null;
  comment?: string | null;
}

interface MedicalExportRow {
  id?: string;
  fullName?: string | null;
  coffeeShopName?: string | null;
  medicalBookNumber?: string | null;
  referralStatus?: ReferralStatus | string | null;
  admission?: unknown;
  fluorography?: unknown;
  therapist?: unknown;
  dermatovenerologist?: unknown;
  syphilis?: unknown;
  ent?: unknown;
  dentist?: unknown;
  bacterialTest?: unknown;
  typhoid?: unknown;
  helminths?: unknown;
  staphylococcus?: unknown;
  annualSanMinimum?: unknown;
  isDismissed?: boolean | null;
  terminationDate?: unknown;
  dismissalDate?: unknown;
}

const TEMPLATE_DIR = path.resolve(process.cwd(), 'tables');
const STAFF_TEMPLATE = path.join(TEMPLATE_DIR, 'Таблица персонала.xlsx');
const MEDICAL_TEMPLATE = path.join(TEMPLATE_DIR, 'Санитарки 2026.xlsx');

const STAFF_ROLE_LABELS: Record<PersonnelRole, string> = {
  trainee: 'Стажер',
  barista: 'Бариста',
  supervisor: 'Управляющий',
  manager: 'Менеджер',
  admin: 'Администратор'
};

const MEDICAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  passed: 'Пройден',
  issued: 'Выдано направление',
  expired: 'Просрочен',
  san_minimum: 'Сан.Минимум',
  no_data: ''
};

const LATIN_TO_CYRILLIC_SIMILAR: Record<string, string> = {
  A: 'А',
  B: 'В',
  C: 'С',
  E: 'Е',
  H: 'Н',
  K: 'К',
  M: 'М',
  O: 'О',
  P: 'Р',
  T: 'Т',
  X: 'Х',
  Y: 'У',
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у'
};

const replaceLatinConfusables = (value: string): string =>
  value
    .split('')
    .map((char) => LATIN_TO_CYRILLIC_SIMILAR[char] || char)
    .join('');

const normalizeText = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return replaceLatinConfusables(value).replace(/\s+/g, ' ').trim().toLowerCase();
};

const sanitizeFileName = (value: string): string =>
  value
    .replace(/[\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .trim();

const templateExists = (filePath: string): boolean => fs.existsSync(filePath);

const buildContentDisposition = (fileName: string): string => {
  const fallbackName = sanitizeFileName(fileName).replace(/[^ -~]+/g, '_') || 'export.xlsx';
  return `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
};

const sendWorkbook = async (res: Response, workbook: ExcelJS.Workbook, fileName: string): Promise<void> => {
  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', buildContentDisposition(fileName));
  res.status(200).send(Buffer.from(buffer));
};

const clearCellColumns = (
  worksheet: ExcelJS.Worksheet,
  startRow: number,
  endRow: number,
  columns: number[]
): void => {
  for (let rowNumber = startRow; rowNumber <= endRow; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    for (const column of columns) {
      row.getCell(column).value = null;
    }
  }
};

const columnNumberToName = (columnNumber: number): string => {
  let n = Math.max(1, Math.floor(columnNumber));
  let result = '';

  while (n > 0) {
    const remainder = (n - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    n = Math.floor((n - 1) / 26);
  }

  return result;
};

const cloneStyle = <T>(value: T): T => {
  if (value === null || value === undefined) {
    return value;
  }

  return JSON.parse(JSON.stringify(value)) as T;
};

const cloneRowStyle = (
  worksheet: ExcelJS.Worksheet,
  sourceRowNumber: number,
  targetRowNumber: number,
  columnCount: number
): void => {
  const sourceRow = worksheet.getRow(sourceRowNumber);
  const targetRow = worksheet.getRow(targetRowNumber);

  targetRow.height = sourceRow.height;
  targetRow.hidden = sourceRow.hidden;
  targetRow.outlineLevel = sourceRow.outlineLevel;

  for (let column = 1; column <= columnCount; column += 1) {
    const sourceCell = sourceRow.getCell(column);
    const targetCell = targetRow.getCell(column);
    targetCell.style = cloneStyle(sourceCell.style || {});
  }
};

const parseAutoFilterRange = (value: unknown): { startColumn: string; endColumn: string } | null => {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const match = value.match(/^\$?([A-Z]+)\$?\d+:\$?([A-Z]+)\$?\d+$/i);
  if (!match) {
    return null;
  }

  return {
    startColumn: match[1].toUpperCase(),
    endColumn: match[2].toUpperCase()
  };
};

const extendAutoFilter = (
  worksheet: ExcelJS.Worksheet,
  rowCount: number,
  fallbackColumnCount: number,
  templateAutoFilter?: unknown
): void => {
  const parsed = parseAutoFilterRange(templateAutoFilter ?? worksheet.autoFilter);
  if (!parsed) {
    return;
  }

  const lastRow = Math.max(2, rowCount);
  const endColumn = parsed.endColumn || columnNumberToName(fallbackColumnCount);
  worksheet.autoFilter = `${parsed.startColumn}1:${endColumn}${lastRow}`;
};

const parseDateCell = (value: unknown): Date | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }

    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }

    const utcDays = Math.floor(value - 25569);
    const utcValue = utcDays * 86400;
    const dateInfo = new Date(utcValue * 1000);
    return new Date(Date.UTC(dateInfo.getUTCFullYear(), dateInfo.getUTCMonth(), dateInfo.getUTCDate()));
  }

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed === '—') {
    return null;
  }

  const ddMmYyyy = trimmed.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})$/);
  if (ddMmYyyy) {
    const day = Number(ddMmYyyy[1]);
    const month = Number(ddMmYyyy[2]);
    let year = Number(ddMmYyyy[3]);
    if (year < 100) {
      year += 2000;
    }

    if (day > 0 && month > 0 && year > 0) {
      return new Date(Date.UTC(year, month - 1, day));
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
};

const setDateCell = (worksheet: ExcelJS.Worksheet, rowNumber: number, column: number, value: unknown): void => {
  const cell = worksheet.getRow(rowNumber).getCell(column);
  const dateValue = parseDateCell(value);
  if (dateValue) {
    const day = String(dateValue.getUTCDate()).padStart(2, '0');
    const month = String(dateValue.getUTCMonth() + 1).padStart(2, '0');
    const year = String(dateValue.getUTCFullYear());
    cell.value = `${day}.${month}.${year}`;
    return;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    cell.value = trimmed && trimmed !== '—' ? trimmed : null;
    return;
  }

  cell.value = null;
};

const setTextCell = (worksheet: ExcelJS.Worksheet, rowNumber: number, column: number, value: unknown): void => {
  const cell = worksheet.getRow(rowNumber).getCell(column);
  if (value === null || value === undefined) {
    cell.value = null;
    return;
  }

  const normalized = typeof value === 'string' ? value.trim() : String(value);
  cell.value = normalized || null;
};

const setBooleanCell = (worksheet: ExcelJS.Worksheet, rowNumber: number, column: number, value: boolean): void => {
  worksheet.getRow(rowNumber).getCell(column).value = value;
};

const clearWorksheetDecorations = (worksheet: ExcelJS.Worksheet): void => {
  const conditionalTarget = worksheet as ExcelJS.Worksheet & { conditionalFormattings?: unknown[] };
  conditionalTarget.conditionalFormattings = [];

  const model = worksheet.model as ExcelJS.Worksheet['model'] & { conditionalFormattings?: unknown[] };
  model.conditionalFormattings = [];
};

const stripWorksheetColors = (worksheet: ExcelJS.Worksheet): void => {
  const maxRowCount = Math.max(worksheet.rowCount || 0, (worksheet as ExcelJS.Worksheet & { actualRowCount?: number }).actualRowCount || 0);
  const maxColumnCount = Math.max(worksheet.actualColumnCount || 0, worksheet.columnCount || 0);

  for (let rowNumber = 1; rowNumber <= maxRowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    for (let column = 1; column <= maxColumnCount; column += 1) {
      const cell = row.getCell(column);
      const style = cloneStyle(cell.style || {});
      if (style && typeof style === 'object' && 'fill' in style) {
        delete (style as { fill?: unknown }).fill;
      }
      if (style && typeof style === 'object' && 'font' in style && style.font && typeof style.font === 'object') {
        const font = { ...(style.font as Record<string, unknown>) };
        if ('color' in font) {
          delete font.color;
        }
        style.font = font;
      }
      cell.style = style;
    }
  }
};

const DISMISSED_ROW_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FFE7E6E6' }
};

const isMeaningfulValue = (value: unknown): boolean => {
  if (value === null || value === undefined) {
    return false;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (value instanceof Date) {
    return !Number.isNaN(value.getTime());
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed !== '' && trimmed !== '—';
  }

  return true;
};

const isDismissedRow = (row: { dismissalDate?: unknown; terminationDate?: unknown }): boolean =>
  isMeaningfulValue(row.dismissalDate) || isMeaningfulValue(row.terminationDate);

const sortRowsWithDismissedLast = <T extends { isDismissed?: boolean | null; dismissalDate?: unknown; terminationDate?: unknown }>(rows: T[]): T[] =>
  rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftDismissed = isDismissedRow(left.row) ? 1 : 0;
      const rightDismissed = isDismissedRow(right.row) ? 1 : 0;
      return leftDismissed - rightDismissed || left.index - right.index;
    })
    .map(({ row }) => row);

const isMedicalDismissedRow = (row: { terminationDate?: unknown }): boolean =>
  isMeaningfulValue(row.terminationDate);

const sortMedicalRowsWithDismissedLast = <T extends { terminationDate?: unknown }>(rows: T[]): T[] =>
  rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftDismissed = isMedicalDismissedRow(left.row) ? 1 : 0;
      const rightDismissed = isMedicalDismissedRow(right.row) ? 1 : 0;
      return leftDismissed - rightDismissed || left.index - right.index;
    })
    .map(({ row }) => row);

const applyDismissedRowFill = (worksheet: ExcelJS.Worksheet, rowNumber: number, columnCount: number): void => {
  const row = worksheet.getRow(rowNumber);
  for (let column = 1; column <= columnCount; column += 1) {
    const cell = row.getCell(column);
    cell.fill = cloneStyle(DISMISSED_ROW_FILL);
  }
};

const splitDisplayName = (fullName: unknown): { lastName: string | null; firstName: string | null; patronymic: string | null } => {
  const name = splitMoodleFullName(fullName);
  return {
    lastName: name.lastName,
    firstName: name.firstName,
    patronymic: name.patronymic
  };
};

const normalizeCoffeeShopSheetKey = (value: unknown): string =>
  normalizeCoffeeShopName(normalizeText(value));

const sanitizeSheetName = (value: string, fallback: string): string => {
  const sanitized = value
    .replace(/[\\/?*\[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const truncated = sanitized.slice(0, 31);
  return truncated || fallback;
};

const makeWorkbook = async (templatePath: string): Promise<ExcelJS.Workbook> => {
  if (!templateExists(templatePath)) {
    throw new Error(`Шаблон Excel не найден: ${templatePath}`);
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(templatePath);
  return workbook;
};

const exportStaffRows = (rows: StaffExportRow[], workbook: ExcelJS.Workbook): void => {
  const worksheet = workbook.getWorksheet('Общий список сотрудников');
  if (!worksheet) {
    throw new Error('Лист "Общий список сотрудников" не найден в шаблоне');
  }

  const sortedRows = sortRowsWithDismissedLast(rows);
  const templateRowCount = worksheet.rowCount;
  const templateAutoFilter = worksheet.autoFilter;
  const dataColumnCount = Math.max(worksheet.actualColumnCount || 0, worksheet.columnCount || 0, 14);
  const totalRows = Math.max(templateRowCount, sortedRows.length + 1);
  const columns = Array.from({ length: dataColumnCount }, (_, index) => index + 1);

  clearCellColumns(worksheet, 2, totalRows, columns);

  sortedRows.forEach((row, index) => {
    const rowNumber = index + 2;
    if (rowNumber > templateRowCount) {
      cloneRowStyle(worksheet, 2, rowNumber, dataColumnCount);
    }

    const { lastName, firstName, patronymic } = splitDisplayName(row.fullName);
    const role = (typeof row.role === 'string' ? row.role : 'barista') as PersonnelRole;
    const positionLabel =
      typeof row.position === 'string' && row.position.trim()
        ? row.position.trim()
        : STAFF_ROLE_LABELS[role] || STAFF_ROLE_LABELS.barista;

    setTextCell(worksheet, rowNumber, 1, row.coffeeShopName);
    setTextCell(worksheet, rowNumber, 2, positionLabel);
    setTextCell(worksheet, rowNumber, 3, lastName);
    setTextCell(worksheet, rowNumber, 4, firstName);
    setTextCell(worksheet, rowNumber, 5, patronymic);
    setDateCell(worksheet, rowNumber, 6, row.employmentDate);
    setDateCell(worksheet, rowNumber, 7, row.adaptationEndDate);
    setDateCell(worksheet, rowNumber, 8, row.trainingStartDate);
    setDateCell(worksheet, rowNumber, 9, row.attestationDate);
    setDateCell(worksheet, rowNumber, 10, row.dismissalDate);
    setTextCell(worksheet, rowNumber, 14, row.comment);
  });

  clearWorksheetDecorations(worksheet);
  stripWorksheetColors(worksheet);

  sortedRows.forEach((row, index) => {
    if (isDismissedRow(row)) {
      applyDismissedRowFill(worksheet, index + 2, dataColumnCount);
    }
  });

  extendAutoFilter(worksheet, sortedRows.length + 1, dataColumnCount, templateAutoFilter);
};

const exportMedicalRows = (rows: MedicalExportRow[], workbook: ExcelJS.Workbook): void => {
  const sheetMap = new Map<string, ExcelJS.Worksheet>();
  for (const worksheet of workbook.worksheets) {
    sheetMap.set(normalizeCoffeeShopSheetKey(worksheet.name), worksheet);
  }

  const groupedRows = new Map<string, MedicalExportRow[]>();
  for (const row of rows) {
    const key = normalizeCoffeeShopSheetKey(row.coffeeShopName);
    if (!key) {
      continue;
    }

    const bucket = groupedRows.get(key) || [];
    bucket.push(row);
    groupedRows.set(key, bucket);
  }

  for (const [coffeeShopKey, coffeeShopRowsRaw] of groupedRows.entries()) {
    const coffeeShopRows = sortMedicalRowsWithDismissedLast(coffeeShopRowsRaw);
    const worksheet = sheetMap.get(coffeeShopKey);
    if (!worksheet) {
      continue;
    }

    const templateRowCount = worksheet.rowCount;
    const templateAutoFilter = worksheet.autoFilter;
    const dataColumnCount = Math.max(worksheet.actualColumnCount || 0, worksheet.columnCount || 0, 17);
    const totalRows = Math.max(templateRowCount, coffeeShopRows.length + 1);

    clearCellColumns(
      worksheet,
      2,
      totalRows,
      Array.from({ length: dataColumnCount }, (_, index) => index + 1)
    );

    coffeeShopRows.forEach((row, index) => {
      const rowNumber = index + 2;
      if (rowNumber > templateRowCount) {
        cloneRowStyle(worksheet, 2, rowNumber, dataColumnCount);
      }

      const statusLabel =
        typeof row.referralStatus === 'string' && row.referralStatus in MEDICAL_STATUS_LABELS
          ? MEDICAL_STATUS_LABELS[row.referralStatus as ReferralStatus]
          : '';

      setTextCell(worksheet, rowNumber, 1, null);
      setTextCell(worksheet, rowNumber, 2, row.medicalBookNumber);
      setTextCell(worksheet, rowNumber, 3, row.fullName);
      setTextCell(worksheet, rowNumber, 4, statusLabel);
      setDateCell(worksheet, rowNumber, 5, row.admission);
      setDateCell(worksheet, rowNumber, 6, row.fluorography);
      setDateCell(worksheet, rowNumber, 7, row.therapist);
      setDateCell(worksheet, rowNumber, 8, row.dermatovenerologist);
      setDateCell(worksheet, rowNumber, 9, row.syphilis);
      setDateCell(worksheet, rowNumber, 10, row.ent);
      setDateCell(worksheet, rowNumber, 11, row.dentist);
      setDateCell(worksheet, rowNumber, 12, row.bacterialTest);
      setDateCell(worksheet, rowNumber, 13, row.typhoid);
      setDateCell(worksheet, rowNumber, 14, row.helminths);
      setDateCell(worksheet, rowNumber, 15, row.staphylococcus);
      setDateCell(worksheet, rowNumber, 16, row.annualSanMinimum);
    });

    clearWorksheetDecorations(worksheet);
    stripWorksheetColors(worksheet);

    coffeeShopRows.forEach((row, index) => {
      if (isDismissedRow(row)) {
        applyDismissedRowFill(worksheet, index + 2, dataColumnCount);
      }
    });

    extendAutoFilter(worksheet, coffeeShopRows.length + 1, dataColumnCount, templateAutoFilter);
  }

  for (const worksheet of workbook.worksheets) {
    if (!groupedRows.has(normalizeCoffeeShopSheetKey(worksheet.name))) {
      clearWorksheetDecorations(worksheet);
      stripWorksheetColors(worksheet);
    }
  }
};


const STAFF_EXPORT_HEADERS = [
  'Кофейня',
  'Должность',
  'Фамилия',
  'Имя',
  'Отчество',
  'Дата трудоустройства',
  'Дата завершения адаптации',
  'Дата начала обучения в тренинг центре',
  'Дата аттестации в тренинг центре',
  'Дата увольнения',
  'Статус',
  'Продолжительность работы в сети',
  'Уволился на этапе',
  'Комментарий'
];

const MEDICAL_EXPORT_HEADERS = [
  'ЭЛМК/ЛМК',
  '№ медкнижки',
  'ФИО',
  'Статус',
  'ДОПУСК',
  'ФЛЮОРОГРАФИЯ',
  'ТЕРАПЕВТ',
  'ДЕРМАТОВЕНЕРОЛОГ',
  'СИФИЛИС',
  'ЛОР',
  'СТОМАТОЛОГ',
  'БАКАНАЛИЗ',
  'БРЮШНОЙ ТИФ',
  'ГЕЛЬМИНТЫ',
  'СТАФИЛОКОКК',
  'Санминимум раз в год'
];

type TableHorizontalAlignment = 'left' | 'center' | 'right';

const STAFF_COLUMN_WIDTHS = [18, 16, 16, 16, 16, 15, 17, 19, 18, 14, 12, 18, 18, 26];
const MEDICAL_COLUMN_WIDTHS = [12, 14, 24, 12, 12, 12, 12, 12, 12, 10, 12, 12, 12, 12, 12, 16];

const TABLE_BORDER = {
  top: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
  left: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
  bottom: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } },
  right: { style: 'thin' as const, color: { argb: 'FFD9D9D9' } }
};

const TABLE_FONT = { name: 'Arial', size: 10 };
const TABLE_HEADER_FONT = { name: 'Arial', size: 10, bold: true };
const STAFF_HEADER_HEIGHT = 34;
const STAFF_ROW_HEIGHT = 22;
const MEDICAL_HEADER_HEIGHT = 42;
const MEDICAL_ROW_HEIGHT = 22;
const STAFF_ALIGNMENTS: TableHorizontalAlignment[] = [
  'left',
  'left',
  'left',
  'left',
  'left',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'left',
  'left'
];
const MEDICAL_ALIGNMENTS: TableHorizontalAlignment[] = [
  'center',
  'center',
  'left',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center',
  'center'
];

const loadTemplateSheetNames = async (templatePath: string): Promise<string[]> => {
  const workbook = await makeWorkbook(templatePath);
  return workbook.worksheets.map((worksheet) => worksheet.name);
};

const formatDateDisplayValue = (value: unknown): string | null => {
  const dateValue = parseDateCell(value);
  if (dateValue) {
    const day = String(dateValue.getUTCDate()).padStart(2, '0');
    const month = String(dateValue.getUTCMonth() + 1).padStart(2, '0');
    const year = String(dateValue.getUTCFullYear());
    return `${day}.${month}.${year}`;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed && trimmed !== '—' ? trimmed : null;
  }

  return null;
};

const calculateWorkDurationHuman = (
  employmentDateRaw: unknown,
  terminationDateRaw: unknown,
  now: Date = new Date()
): string | null => {
  const employmentDate = parseDateCell(employmentDateRaw);
  if (!employmentDate) {
    return null;
  }

  const terminationDate = parseDateCell(terminationDateRaw);
  const endDate = terminationDate || now;
  if (endDate.getTime() < employmentDate.getTime()) {
    return '0г 0м 0д';
  }

  let years = endDate.getUTCFullYear() - employmentDate.getUTCFullYear();
  let months = endDate.getUTCMonth() - employmentDate.getUTCMonth();
  let days = endDate.getUTCDate() - employmentDate.getUTCDate();

  if (days < 0) {
    months -= 1;
    const daysInPreviousMonth = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 0)).getUTCDate();
    days += daysInPreviousMonth;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  return `${Math.max(0, years)}г ${Math.max(0, months)}м ${Math.max(0, days)}д`;
};

const calculateDismissedAtStageLabel = (
  terminationDateRaw: unknown,
  adaptationEndDateRaw: unknown,
  trainingStartDateRaw: unknown,
  attestationDateRaw: unknown
): string | null => {
  const terminationDate = parseDateCell(terminationDateRaw);
  if (!terminationDate) {
    return null;
  }

  const adaptationEndDate = parseDateCell(adaptationEndDateRaw);
  if (!adaptationEndDate || adaptationEndDate.getTime() > terminationDate.getTime()) {
    return 'На этапе адаптации';
  }

  const trainingStartDate = parseDateCell(trainingStartDateRaw);
  if (!trainingStartDate || trainingStartDate.getTime() > terminationDate.getTime()) {
    return 'После адаптации не дошёл до ТЦ';
  }

  const attestationDate = parseDateCell(attestationDateRaw);
  if (!attestationDate || attestationDate.getTime() > terminationDate.getTime()) {
    return 'На этапе обучения в ТЦ';
  }

  return 'После работы';
};

const hasDismissalDate = (row: { dismissalDate?: unknown; terminationDate?: unknown }): boolean =>
  isMeaningfulValue(row.dismissalDate) || isMeaningfulValue(row.terminationDate);

const hasMedicalDismissalDate = (row: { terminationDate?: unknown }): boolean =>
  isMeaningfulValue(row.terminationDate);

const setColumnWidths = (worksheet: ExcelJS.Worksheet, widths: number[]): void => {
  widths.forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });
};

const styleTableRow = (
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  columnCount: number,
  alignments: TableHorizontalAlignment[],
  options: { header?: boolean; dismissed?: boolean; rowHeight?: number }
): void => {
  const row = worksheet.getRow(rowNumber);
  row.height = options.rowHeight ?? row.height;

  for (let column = 1; column <= columnCount; column += 1) {
    const cell = row.getCell(column);
    cell.font = cloneStyle(options.header ? TABLE_HEADER_FONT : TABLE_FONT);
    cell.border = cloneStyle(TABLE_BORDER);
    cell.alignment = {
      vertical: 'middle',
      horizontal: alignments[column - 1] || 'left',
      wrapText: true
    };

    if (options.dismissed) {
      cell.fill = cloneStyle(DISMISSED_ROW_FILL);
    }
  }
};

const createPlainSheet = (
  workbook: ExcelJS.Workbook,
  sheetName: string,
  headers: string[],
  columnWidths: number[],
  alignments: TableHorizontalAlignment[],
  headerHeight: number,
  rowHeight: number
): ExcelJS.Worksheet => {
  const worksheet = workbook.addWorksheet(sheetName);
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
  setColumnWidths(worksheet, columnWidths);
  const headerRow = worksheet.addRow(headers);
  styleTableRow(worksheet, headerRow.number, headers.length, alignments, { header: true, rowHeight: headerHeight });

  for (let i = 1; i <= headers.length; i += 1) {
    const cell = headerRow.getCell(i);
    cell.value = headers[i - 1];
  }

  return worksheet;
};

const finalizePlainSheet = (worksheet: ExcelJS.Worksheet, headersLength: number): void => {
  const rowCount = Math.max(worksheet.rowCount, 1);
  worksheet.autoFilter = `A1:${columnNumberToName(headersLength)}${rowCount}`;
};

const appendStyledRow = (
  worksheet: ExcelJS.Worksheet,
  values: Array<string | number | null>,
  columnCount: number,
  alignments: TableHorizontalAlignment[],
  rowHeight: number,
  dismissed = false
): void => {
  const row = worksheet.addRow(values);
  styleTableRow(worksheet, row.number, columnCount, alignments, { rowHeight, dismissed });
};

const buildPlainStaffWorkbook = (rows: StaffExportRow[]): ExcelJS.Workbook => {
  const workbook = new ExcelJS.Workbook();
  const generalWorksheet = createPlainSheet(
    workbook,
    'Общий список сотрудников',
    STAFF_EXPORT_HEADERS,
    STAFF_COLUMN_WIDTHS,
    STAFF_ALIGNMENTS,
    STAFF_HEADER_HEIGHT,
    STAFF_ROW_HEIGHT
  );
  const sortedRows = sortRowsWithDismissedLast(rows);
  const groupedRows = new Map<string, StaffExportRow[]>();

  for (const row of sortedRows) {
    const key = normalizeCoffeeShopSheetKey(row.coffeeShopName);
    if (!key) {
      continue;
    }

    const bucket = groupedRows.get(key) || [];
    bucket.push(row);
    groupedRows.set(key, bucket);
  }

  sortedRows.forEach((row) => {
    const { lastName, firstName, patronymic } = splitDisplayName(row.fullName);
    const role = (typeof row.role === 'string' ? row.role : 'barista') as PersonnelRole;
    const positionLabel =
      typeof row.position === 'string' && row.position.trim()
        ? row.position.trim()
        : STAFF_ROLE_LABELS[role] || STAFF_ROLE_LABELS.barista;
    const dismissalDateValue = row.dismissalDate ?? row.terminationDate;
    const dismissalDate = formatDateDisplayValue(dismissalDateValue);
    const statusLabel = dismissalDate ? 'Уволен' : 'Активный';
    const workDuration = calculateWorkDurationHuman(row.employmentDate, dismissalDateValue);
    const dismissedAtStage = calculateDismissedAtStageLabel(
      dismissalDateValue,
      row.adaptationEndDate,
      row.trainingStartDate,
      row.attestationDate
    );

    appendStyledRow(
      generalWorksheet,
      [
        row.coffeeShopName ?? null,
        positionLabel,
        lastName,
        firstName,
        patronymic,
        formatDateDisplayValue(row.employmentDate),
        formatDateDisplayValue(row.adaptationEndDate),
        formatDateDisplayValue(row.trainingStartDate),
        formatDateDisplayValue(row.attestationDate),
        dismissalDate,
        statusLabel,
        workDuration,
        dismissedAtStage,
        row.comment ?? null
      ],
      STAFF_EXPORT_HEADERS.length,
      STAFF_ALIGNMENTS,
      STAFF_ROW_HEIGHT,
      Boolean(dismissalDate)
    );
  });

  finalizePlainSheet(generalWorksheet, STAFF_EXPORT_HEADERS.length);

  for (const [coffeeShopKey, coffeeShopRowsRaw] of groupedRows.entries()) {
    const coffeeShopRows = sortRowsWithDismissedLast(coffeeShopRowsRaw);
    const sheetName = sanitizeSheetName(
      coffeeShopRows[0]?.coffeeShopName?.trim() || coffeeShopKey || 'Без кофейни',
      'Без кофейни'
    );
    const worksheet = createPlainSheet(
      workbook,
      sheetName,
      STAFF_EXPORT_HEADERS,
      STAFF_COLUMN_WIDTHS,
      STAFF_ALIGNMENTS,
      STAFF_HEADER_HEIGHT,
      STAFF_ROW_HEIGHT
    );

    coffeeShopRows.forEach((row) => {
      const { lastName, firstName, patronymic } = splitDisplayName(row.fullName);
      const role = (typeof row.role === 'string' ? row.role : 'barista') as PersonnelRole;
      const positionLabel =
        typeof row.position === 'string' && row.position.trim()
          ? row.position.trim()
          : STAFF_ROLE_LABELS[role] || STAFF_ROLE_LABELS.barista;
      const dismissalDateValue = row.dismissalDate ?? row.terminationDate;
      const dismissalDate = formatDateDisplayValue(dismissalDateValue);
      const statusLabel = dismissalDate ? 'Уволен' : 'Активный';
      const workDuration = calculateWorkDurationHuman(row.employmentDate, dismissalDateValue);
      const dismissedAtStage = calculateDismissedAtStageLabel(
        dismissalDateValue,
        row.adaptationEndDate,
        row.trainingStartDate,
        row.attestationDate
      );

      appendStyledRow(
        worksheet,
        [
          row.coffeeShopName ?? null,
          positionLabel,
          lastName,
          firstName,
          patronymic,
          formatDateDisplayValue(row.employmentDate),
          formatDateDisplayValue(row.adaptationEndDate),
          formatDateDisplayValue(row.trainingStartDate),
          formatDateDisplayValue(row.attestationDate),
          dismissalDate,
          statusLabel,
          workDuration,
          dismissedAtStage,
          row.comment ?? null
        ],
        STAFF_EXPORT_HEADERS.length,
        STAFF_ALIGNMENTS,
        STAFF_ROW_HEIGHT,
        Boolean(dismissalDate)
      );
    });

    finalizePlainSheet(worksheet, STAFF_EXPORT_HEADERS.length);
  }

  return workbook;
};

const buildPlainMedicalWorkbook = async (rows: MedicalExportRow[], sheetNames: string[]): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook();
  const sheetMap = new Map<string, ExcelJS.Worksheet>();

  for (const sheetName of sheetNames) {
    const worksheet = createPlainSheet(
      workbook,
      sheetName,
      MEDICAL_EXPORT_HEADERS,
      MEDICAL_COLUMN_WIDTHS,
      MEDICAL_ALIGNMENTS,
      MEDICAL_HEADER_HEIGHT,
      MEDICAL_ROW_HEIGHT
    );
    sheetMap.set(normalizeCoffeeShopSheetKey(sheetName), worksheet);
  }

  const groupedRows = new Map<string, MedicalExportRow[]>();
  for (const row of rows) {
    const key = normalizeCoffeeShopSheetKey(row.coffeeShopName);
    if (!key) {
      continue;
    }

    const bucket = groupedRows.get(key) || [];
    bucket.push(row);
    groupedRows.set(key, bucket);
  }

  for (const [coffeeShopKey, coffeeShopRowsRaw] of groupedRows.entries()) {
    const coffeeShopRows = sortRowsWithDismissedLast(coffeeShopRowsRaw);
    let worksheet = sheetMap.get(coffeeShopKey);
    if (!worksheet) {
      const fallbackName = coffeeShopRows[0]?.coffeeShopName?.trim() || coffeeShopKey || 'Без кофейни';
      worksheet = createPlainSheet(
        workbook,
        fallbackName,
        MEDICAL_EXPORT_HEADERS,
        MEDICAL_COLUMN_WIDTHS,
        MEDICAL_ALIGNMENTS,
        MEDICAL_HEADER_HEIGHT,
        MEDICAL_ROW_HEIGHT
      );
      sheetMap.set(coffeeShopKey, worksheet);
    }

    coffeeShopRows.forEach((row, index) => {
      const statusLabel =
        typeof row.referralStatus === 'string' && row.referralStatus in MEDICAL_STATUS_LABELS
          ? MEDICAL_STATUS_LABELS[row.referralStatus as ReferralStatus]
          : '';

      appendStyledRow(
        worksheet,
        [
          row.medicalBookNumber ?? null,
          index + 1,
          row.fullName ?? null,
          statusLabel,
          formatDateDisplayValue(row.admission),
          formatDateDisplayValue(row.fluorography),
          formatDateDisplayValue(row.therapist),
          formatDateDisplayValue(row.dermatovenerologist),
          formatDateDisplayValue(row.syphilis),
          formatDateDisplayValue(row.ent),
          formatDateDisplayValue(row.dentist),
          formatDateDisplayValue(row.bacterialTest),
          formatDateDisplayValue(row.typhoid),
          formatDateDisplayValue(row.helminths),
          formatDateDisplayValue(row.staphylococcus),
          formatDateDisplayValue(row.annualSanMinimum)
        ],
        MEDICAL_EXPORT_HEADERS.length,
        MEDICAL_ALIGNMENTS,
        MEDICAL_ROW_HEIGHT,
        hasMedicalDismissalDate(row)
      );
    });

    finalizePlainSheet(worksheet, MEDICAL_EXPORT_HEADERS.length);
  }

  for (const worksheet of workbook.worksheets) {
    if (worksheet.rowCount === 1) {
      finalizePlainSheet(worksheet, MEDICAL_EXPORT_HEADERS.length);
    }
  }

  return workbook;
};

const extractRows = (req: ExportRequest): unknown[] => {
  const payload = req.body ?? {};
  return Array.isArray(payload.rows) ? payload.rows : [];
};

export const exportStaffTable = async (req: ExportRequest, res: Response): Promise<void> => {
  try {
    const rows = extractRows(req) as StaffExportRow[];
    const workbook = buildPlainStaffWorkbook(rows);
    const fileName = `Таблица персонала_${new Date().toISOString().slice(0, 10)}.xlsx`;
    await sendWorkbook(res, workbook, fileName);
  } catch (error) {
    console.error('exportStaffTable error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: 'Не удалось экспортировать таблицу персонала'
      });
    }
  }
};

export const exportMedicalTable = async (req: ExportRequest, res: Response): Promise<void> => {
  try {
    const rows = extractRows(req) as MedicalExportRow[];
    const sheetNames = await loadTemplateSheetNames(MEDICAL_TEMPLATE);
    const workbook = await buildPlainMedicalWorkbook(rows, sheetNames);
    const fileName = `Санитарки 2026_${new Date().toISOString().slice(0, 10)}.xlsx`;
    await sendWorkbook(res, workbook, fileName);
  } catch (error) {
    console.error('exportMedicalTable error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: 'Не удалось экспортировать таблицу медосмотров'
      });
    }
  }
};
