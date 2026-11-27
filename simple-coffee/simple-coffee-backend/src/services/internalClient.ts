interface QueryValue {
  value: string | number | boolean;
}

interface InternalRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, QueryValue['value'] | undefined>;
  body?: unknown;
}

export class InternalServiceError extends Error {
  statusCode: number;
  responseBody: unknown;

  constructor(message: string, statusCode: number, responseBody: unknown) {
    super(message);
    this.name = 'InternalServiceError';
    this.statusCode = statusCode;
    this.responseBody = responseBody;
  }
}

const buildUrl = (baseUrl: string, path: string, query?: InternalRequestOptions['query']) => {
  const target = new URL(path, baseUrl);

  if (query) {
    for (const [key, rawValue] of Object.entries(query)) {
      if (rawValue === undefined || rawValue === null || rawValue === '') {
        continue;
      }

      target.searchParams.set(key, String(rawValue));
    }
  }

  return target;
};

const parseResponse = async (response: Response): Promise<unknown> => {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export const callInternalService = async <T>(
  baseUrl: string,
  path: string,
  options: InternalRequestOptions = {}
): Promise<T> => {
  const method = options.method || 'GET';
  const url = buildUrl(baseUrl, path, options.query);
  const headers = new Headers();

  headers.set('accept', 'application/json');

  if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
  }

  const serviceToken = process.env.INTERNAL_SERVICE_TOKEN;
  if (serviceToken) {
    headers.set('x-service-token', serviceToken);
  }

  const response = await fetch(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });

  const parsed = await parseResponse(response);

  if (!response.ok) {
    throw new InternalServiceError(
      `Internal service request failed: ${response.status}`,
      response.status,
      parsed
    );
  }

  return parsed as T;
};
