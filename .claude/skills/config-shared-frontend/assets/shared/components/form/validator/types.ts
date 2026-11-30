export type VOResult<T> = {
  isFailure: boolean;
  isOk: boolean;
  errors?: string[];
  instance?: { value: T };
};

// `object`, not `Record<string, unknown>`: the VO configs are interfaces (`TextConfig`), which have no index signature.
export type ValueObjectConfig = object;

// `tryCreate` is a method, so its parameters are checked bivariantly and
// `ValueObjectClass<unknown>` accepts every VO class, whatever value and config it takes.
export type ValueObjectClass<T, Config extends ValueObjectConfig = ValueObjectConfig> = {
  tryCreate(v: T, config?: Config): VOResult<unknown>;
};

export type FieldConfig<T, Config extends ValueObjectConfig = ValueObjectConfig> = {
  vo: ValueObjectClass<T, Config>;
  optional?: boolean;
  config?: Config;
};

export type ObjectSchema = {
  [key: string]: SchemaField<unknown>;
};

export type ArrayFieldVO<T, Config extends ValueObjectConfig = ValueObjectConfig> = {
  array: true;
  item: ValueObjectClass<T, Config>;
  optional?: boolean;
  min?: number;
  max?: number;
  config?: Config;
};

export type ArrayFieldObjects<T extends ObjectSchema> = {
  array: true;
  item: T;
  optional?: boolean;
  min?: number;
  max?: number;
};

export type ArrayField<T = unknown> = ArrayFieldVO<T> | ArrayFieldObjects<ObjectSchema>;

export type SchemaField<T, Config extends ValueObjectConfig = ValueObjectConfig> =
  | ValueObjectClass<T, Config>
  | FieldConfig<T, Config>
  | ArrayField<T>
  | SchemaObject;

export type GenericSchema = ObjectSchema | SchemaObject | ValueObjectClass<unknown>;

export type Schema = Record<string, SchemaField<unknown>>;

// NOTE: Helper that checks whether a field is optional
type IsOptionalConfig<T> = T extends FieldConfig<unknown> ? (T extends { optional: true } ? true : false) : false;

// NOTE: Extracts the value type of a field (including nested arrays)
type ExtractFieldValue<T> =
  T extends FieldConfig<infer V>
    ? Exclude<V, undefined>
    : T extends ValueObjectClass<infer V>
      ? Exclude<V, undefined>
      : T extends ArrayField
        ? ExtractArrayType<T>
        : T extends SchemaObject<infer S>
          ? Infer<S>
          : never;

// NOTE: Extracts the schema object type with optional properties
export type ExtractObjectSchemaType<T extends ObjectSchema> = {
  [K in keyof T as IsOptionalConfig<T[K]> extends true ? never : K]: ExtractFieldValue<T[K]>;
} & {
  [K in keyof T as IsOptionalConfig<T[K]> extends true ? K : never]?: ExtractFieldValue<T[K]>;
};

export type ExtractArrayType<T extends ArrayField> =
  T extends ArrayFieldVO<infer V>
    ? Exclude<V, undefined>[]
    : T extends ArrayFieldObjects<infer S>
      ? S extends ObjectSchema
        ? ExtractObjectSchemaType<S>[]
        : never
      : never;

export type IsOptional<T extends SchemaField<unknown>> =
  T extends FieldConfig<unknown>
    ? T extends { optional: true }
      ? true
      : false
    : T extends ArrayField
      ? T extends { optional: true }
        ? true
        : false
      : false;

export type ExtractVOType<T extends SchemaField<unknown>> = T extends ArrayField
  ? ExtractArrayType<T>
  : T extends SchemaObject<infer S>
    ? Infer<S>
    : T extends ValueObjectClass<infer V>
      ? Exclude<V, undefined>
      : T extends FieldConfig<infer V>
        ? Exclude<V, undefined>
        : never;

export type Infer<T extends Schema> = {
  [K in keyof T]: IsOptional<T[K]> extends true ? ExtractVOType<T[K]> | undefined : ExtractVOType<T[K]>;
};

// `check` and `refine` are methods, not function properties: methods are checked bivariantly,
// so a `SchemaObject` of any schema is also a `SchemaObject` (the default `Schema`), as nested fields need.
export type Refinement<T> = {
  check(data: T): boolean;
  message: string;
  field: string;
};

export interface SchemaObject<T extends Schema = Schema> {
  fields: T;
  _refinements: Refinement<Infer<T>>[];
  refine(check: (data: Infer<T>) => boolean, config: { message: string; field: string }): SchemaObject<T>;
}
