import { z, type ZodObject, type ZodTypeAny } from 'zod';

type ConfigField = {
  name: string;
  type: 'string' | 'number' | 'enum' | 'boolean' | 'tags' | 'multi-select';
  required?: boolean;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  min?: number;
  max?: number;
  int?: boolean;
  options?: string[];
};

type JsonSchema7Subset = { fields?: ConfigField[] };

const tagRegex = /^[a-z][a-z0-9-]*$/;

export function buildZodSchemaFromConfigSchema(schema: JsonSchema7Subset): ZodObject<any> {
  const shape: Record<string, ZodTypeAny> = {};

  for (const field of schema.fields ?? []) {
    let fieldSchema: ZodTypeAny;

    switch (field.type) {
      case 'string': {
        let s = z.string();
        if (typeof field.minLength === 'number') s = s.min(field.minLength);
        if (typeof field.maxLength === 'number') s = s.max(field.maxLength);
        if (field.pattern) s = s.regex(new RegExp(field.pattern));
        fieldSchema = s;
        break;
      }
      case 'number': {
        let s = z.number();
        if (typeof field.min === 'number') s = s.min(field.min);
        if (typeof field.max === 'number') s = s.max(field.max);
        if (field.int) s = s.int();
        fieldSchema = s;
        break;
      }
      case 'enum':
        fieldSchema = z.enum((field.options ?? ['']) as [string, ...string[]]);
        break;
      case 'boolean':
        fieldSchema = z.boolean();
        break;
      case 'tags':
        fieldSchema = z.array(z.string().regex(tagRegex));
        break;
      case 'multi-select':
        fieldSchema = z.array(z.enum((field.options ?? ['']) as [string, ...string[]]));
        break;
      default:
        fieldSchema = z.any();
    }

    if (field.default !== undefined) {
      fieldSchema = fieldSchema.default(field.default);
    }

    if (field.required === false) {
      fieldSchema = fieldSchema.optional();
    }

    shape[field.name] = fieldSchema;
  }

  return z.object(shape);
}
