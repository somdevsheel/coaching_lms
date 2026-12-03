import { applyDecorators, BadRequestException, Body, PipeTransform, Query } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { z, ZodType } from 'zod';

export class ZodValidationPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return result.data;
  }
}

function jsonSchema(schema: ZodType): Record<string, unknown> {
  try {
    return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
      string,
      unknown
    >;
  } catch {
    return { type: 'object' };
  }
}

/**
 * Validates the request body with a shared Zod schema (from @cip/validation) and documents it in
 * Swagger. The same schemas are used by the web and mobile clients, so contracts cannot drift.
 */
export const ZBody = (schema: ZodType) => Body(new ZodValidationPipe(schema));
export const ZQuery = (schema: ZodType) => Query(new ZodValidationPipe(schema));

export const ApiZodBody = (schema: ZodType) =>
  applyDecorators(ApiBody({ schema: jsonSchema(schema) as never }));
export const ApiZodQuery = (schema: ZodType) => {
  const js = jsonSchema(schema) as { properties?: Record<string, { type?: string }> };
  return applyDecorators(
    ...Object.entries(js.properties ?? {}).map(([name, prop]) =>
      ApiQuery({ name, required: false, schema: prop as never }),
    ),
  );
};
