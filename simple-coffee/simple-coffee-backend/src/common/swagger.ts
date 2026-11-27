import { Express, Request, Response } from 'express';

type OpenApiPaths = Record<string, unknown>;
type OpenApiSchemas = Record<string, unknown>;
type OpenApiComponents = Record<string, unknown>;
type OpenApiTags = Array<{ name: string; description?: string }>;

interface SwaggerOptions {
  title: string;
  description: string;
  version?: string;
  paths: OpenApiPaths;
  tags?: OpenApiTags;
  schemas?: OpenApiSchemas;
  components?: OpenApiComponents;
}

const renderSwaggerHtml = (title: string): string => {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} API Docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
    <style>
      html, body { margin: 0; padding: 0; }
      .topbar { display: none; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.onload = function () {
        SwaggerUIBundle({
          url: '/docs/openapi.json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          presets: [SwaggerUIBundle.presets.apis],
          layout: 'BaseLayout'
        });
      };
    </script>
  </body>
</html>`;
};

const SWAGGER_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: https://unpkg.com https://validator.swagger.io",
  "font-src 'self' data: https://unpkg.com",
  "connect-src 'self'",
  "frame-ancestors 'none'"
].join('; ');

export const setupSwaggerDocs = (app: Express, options: SwaggerOptions) => {
  const optionComponents = options.components || {};
  const optionSecuritySchemes =
    (optionComponents as { securitySchemes?: Record<string, unknown> }).securitySchemes || {};
  const optionSchemas = (optionComponents as { schemas?: OpenApiSchemas }).schemas || {};

  const openApiSpec = {
    openapi: '3.0.3',
    info: {
      title: options.title,
      description: options.description,
      version: options.version || '1.0.0'
    },
    servers: [{ url: '/' }],
    tags: options.tags || [],
    components: {
      ...optionComponents,
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        },
        serviceTokenAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'x-service-token',
          description: 'Служебный токен для межсервисных вызовов'
        },
        ...optionSecuritySchemes
      },
      schemas: {
        ...optionSchemas,
        ...(options.schemas || {})
      }
    },
    paths: options.paths
  };

  app.get('/docs/openapi.json', (req: Request, res: Response) => {
    res.json(openApiSpec);
  });

  app.get('/docs', (req: Request, res: Response) => {
    // Helmet CSP blocks Swagger UI scripts/styles by default, so we relax policy for docs page only.
    res.setHeader('Content-Security-Policy', SWAGGER_CSP);
    res.type('html').send(renderSwaggerHtml(options.title));
  });
};
