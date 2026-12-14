export class ServiceError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface DatabaseErrorInfo {
  isDatabaseError: boolean;
  statusCode: number;
  code: string;
  message: string;
  rawCode?: string;
}

export function extractErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code) {
    return record.code;
  }
  if (Array.isArray(record.errors)) {
    for (const nested of record.errors) {
      const nestedCode = extractErrorCode(nested);
      if (nestedCode) return nestedCode;
    }
  }
  if (record.cause) {
    return extractErrorCode(record.cause);
  }
  return undefined;
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    if (err.message) return err.message;
    const agg = err as Error & { errors?: unknown[] };
    if (Array.isArray(agg.errors) && agg.errors.length > 0) {
      return agg.errors
        .map((e) => (e instanceof Error ? e.message || (e as NodeJS.ErrnoException).code : String(e)))
        .filter(Boolean)
        .join('; ');
    }
  }
  return String(err ?? 'Unknown error');
}

export function classifyDatabaseError(err: unknown): DatabaseErrorInfo {
  const code = extractErrorCode(err);

  switch (code) {
    case 'ECONNREFUSED':
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
    case 'ENOTFOUND':
    case 'PROTOCOL_CONNECTION_LOST':
      return {
        isDatabaseError: true,
        statusCode: 503,
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database MySQL tidak dapat dijangkau. Pastikan layanan MySQL aktif dan konfigurasi DATABASE_* di backend/.env benar.',
        rawCode: code,
      };
    case 'ER_ACCESS_DENIED_ERROR':
      return {
        isDatabaseError: true,
        statusCode: 503,
        code: 'DATABASE_AUTH_FAILED',
        message: 'Autentikasi ke database MySQL ditolak. Periksa DATABASE_USER dan DATABASE_PASSWORD di backend/.env.',
        rawCode: code,
      };
    case 'ER_BAD_DB_ERROR':
      return {
        isDatabaseError: true,
        statusCode: 503,
        code: 'DATABASE_NOT_FOUND',
        message: 'Database MySQL yang dikonfigurasi belum ada. Buat database sesuai DATABASE_NAME lalu jalankan npm run db:migrate.',
        rawCode: code,
      };
    case 'ER_NO_SUCH_TABLE':
      return {
        isDatabaseError: true,
        statusCode: 503,
        code: 'DATABASE_NOT_MIGRATED',
        message: 'Tabel database belum tersedia. Jalankan "npm run db:migrate" terlebih dahulu.',
        rawCode: code,
      };
    case 'ER_DUP_ENTRY':
      return {
        isDatabaseError: true,
        statusCode: 409,
        code: 'DUPLICATE_ENTRY',
        message: 'Data dengan nilai unik yang sama sudah ada.',
        rawCode: code,
      };
    case 'ER_NO_REFERENCED_ROW_2':
    case 'ER_ROW_IS_REFERENCED_2':
      return {
        isDatabaseError: true,
        statusCode: 400,
        code: 'INVALID_REFERENCE',
        message: 'Referensi data terkait tidak ditemukan atau masih digunakan.',
        rawCode: code,
      };
    default:
      return {
        isDatabaseError: false,
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Terjadi kesalahan internal pada server.',
        rawCode: code,
      };
  }
}
