import { Result, UseCase } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__ } from '../model'
import { __AGGREGATE_REPOSITORY_NAME__ } from '../provider'

export const Update__AGGREGATE_CLASS_NAME__Errors = {
  __AGGREGATE_CONSTANT_NAME___NOT_FOUND: '__AGGREGATE_CONSTANT_NAME___NOT_FOUND',
  // if:auth=jwt
  UNAUTHORIZED: 'UNAUTHORIZED',
  // endif
} as const

// Add the attributes this use case may change.
export interface Update__AGGREGATE_CLASS_NAME__Input {
  id: string
  // if:auth=jwt
  userId: string
  // endif
}

export class Update__AGGREGATE_CLASS_NAME__
  implements UseCase<Update__AGGREGATE_CLASS_NAME__Input, void>
{
  constructor(
    private readonly __AGGREGATE_VARIABLE_NAME__Repository: __AGGREGATE_REPOSITORY_NAME__,
  ) {}

  async execute(input: Update__AGGREGATE_CLASS_NAME__Input): Promise<Result<void>> {
    const found = await this.load(input.id)
    if (found.isFailure) return Result.fail(found.errors)

    // if:auth=jwt
    const owned = this.ensureOwnedBy(found.instance, input.userId)
    if (owned.isFailure) return Result.fail(owned.errors)

    // endif
    const changed = this.applyChanges(found.instance, input)
    if (changed.isFailure) return Result.fail(changed.errors)

    return this.__AGGREGATE_VARIABLE_NAME__Repository.update(changed.instance)
  }

  private async load(id: string): Promise<Result<__AGGREGATE_CLASS_NAME__>> {
    const found = await this.__AGGREGATE_VARIABLE_NAME__Repository.findById(id)
    if (found.isFailure) return Result.fail(found.errors)
    if (!found.instance) {
      return Result.fail(Update__AGGREGATE_CLASS_NAME__Errors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND)
    }
    return Result.ok(found.instance)
  }
  // if:auth=jwt

  private ensureOwnedBy(
    __AGGREGATE_VARIABLE_NAME__: __AGGREGATE_CLASS_NAME__,
    userId: string,
  ): Result<void> {
    if (__AGGREGATE_VARIABLE_NAME__.userId !== userId) {
      return Result.fail(Update__AGGREGATE_CLASS_NAME__Errors.UNAUTHORIZED)
    }
    return Result.ok()
  }
  // endif

  // Call one entity domain method per changed attribute (see entity-state-changes).
  private applyChanges(
    __AGGREGATE_VARIABLE_NAME__: __AGGREGATE_CLASS_NAME__,
    _input: Update__AGGREGATE_CLASS_NAME__Input,
  ): Result<__AGGREGATE_CLASS_NAME__> {
    return __AGGREGATE_VARIABLE_NAME__.cloneWith({ updatedAt: new Date() })
  }
}
