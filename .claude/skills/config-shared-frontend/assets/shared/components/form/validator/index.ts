import { Infer, Schema } from './types';
import { Validator } from './validator';

export const v = new Validator();

// The namespace merges with the `v` value above so forms can write `v.infer<typeof schema>`
// (see .claude/rules/frontend/form-validation.md); a module export cannot give a value a type member.
// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace v {
  type ExtractSchema<T> = T extends { fields: infer F extends Schema } ? F : T extends Schema ? T : never;

  export type infer<T extends Schema | { fields: Schema }> = Infer<ExtractSchema<T>>;
}

export type {
  Schema,
  Infer,
  ObjectSchema,
  ArrayField,
  ArrayFieldVO,
  ArrayFieldObjects,
  FieldConfig,
  SchemaField,
  Refinement,
  SchemaObject,
} from './types';
