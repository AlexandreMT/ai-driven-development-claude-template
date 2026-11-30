import { isValueObjectClass } from './type-guards';
import { ObjectSchema, SchemaField, ValueObjectClass, ValueObjectConfig } from './types';

export function resolveField(fieldDef: SchemaField<unknown>): {
  vo?: ValueObjectClass<unknown>;
  config?: ValueObjectConfig;
  schema?: ObjectSchema;
} {
  if (isValueObjectClass(fieldDef)) {
    return { vo: fieldDef };
  }

  if (typeof fieldDef === 'object' && 'vo' in fieldDef) {
    return { vo: fieldDef.vo, config: fieldDef.config };
  }

  return {};
}

export function resolveObjectField(fieldDef: SchemaField<unknown>): {
  vo?: ValueObjectClass<unknown>;
  config?: ValueObjectConfig;
  schema?: ObjectSchema;
} {
  return resolveField(fieldDef);
}
