import { Result, UseCase } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__ } from '../model'
import { __AGGREGATE_REPOSITORY_NAME__ } from '../provider'

export const Delete__AGGREGATE_CLASS_NAME__Errors = {
  __AGGREGATE_CONSTANT_NAME___NOT_FOUND: '__AGGREGATE_CONSTANT_NAME___NOT_FOUND',
  // if:auth=jwt
  UNAUTHORIZED: 'UNAUTHORIZED',
  // endif
} as const

export interface Delete__AGGREGATE_CLASS_NAME__Input {
  id: string
  // if:auth=jwt
  userId: string
  // endif
}

export class Delete__AGGREGATE_CLASS_NAME__
  implements UseCase<Delete__AGGREGATE_CLASS_NAME__Input, void>
{
  constructor(
    private readonly __AGGREGATE_VARIABLE_NAME__Repository: __AGGREGATE_REPOSITORY_NAME__,
  ) {}

  async execute(input: Delete__AGGREGATE_CLASS_NAME__Input): Promise<Result<void>> {
    const found = await this.load(input.id)
    if (found.isFailure) return Result.fail(found.errors)

    // if:auth=jwt
    const owned = this.ensureOwnedBy(found.instance, input.userId)
    if (owned.isFailure) return Result.fail(owned.errors)

    // endif
    return this.__AGGREGATE_VARIABLE_NAME__Repository.delete(found.instance.id)
  }

  private async load(id: string): Promise<Result<__AGGREGATE_CLASS_NAME__>> {
    const found = await this.__AGGREGATE_VARIABLE_NAME__Repository.findById(id)
    if (found.isFailure) return Result.fail(found.errors)
    if (!found.instance) {
      return Result.fail(Delete__AGGREGATE_CLASS_NAME__Errors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND)
    }
    return Result.ok(found.instance)
  }
  // if:auth=jwt

  private ensureOwnedBy(
    __AGGREGATE_VARIABLE_NAME__: __AGGREGATE_CLASS_NAME__,
    userId: string,
  ): Result<void> {
    if (__AGGREGATE_VARIABLE_NAME__.userId !== userId) {
      return Result.fail(Delete__AGGREGATE_CLASS_NAME__Errors.UNAUTHORIZED)
    }
    return Result.ok()
  }
  // endif
}
