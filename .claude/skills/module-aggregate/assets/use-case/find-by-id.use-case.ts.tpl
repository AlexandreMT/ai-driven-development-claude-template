import { Result, UseCase } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__DTO } from '../dto'
import { Find__AGGREGATE_CLASS_NAME__ByIdQuery } from '../provider'

export const Find__AGGREGATE_CLASS_NAME__ByIdErrors = {
  __AGGREGATE_CONSTANT_NAME___NOT_FOUND: '__AGGREGATE_CONSTANT_NAME___NOT_FOUND',
} as const

export interface Find__AGGREGATE_CLASS_NAME__ByIdInput {
  id: string
  // if:auth=jwt
  userId: string
  // endif
}

export class Find__AGGREGATE_CLASS_NAME__ById
  implements UseCase<Find__AGGREGATE_CLASS_NAME__ByIdInput, __AGGREGATE_CLASS_NAME__DTO>
{
  constructor(
    private readonly find__AGGREGATE_CLASS_NAME__ByIdQuery: Find__AGGREGATE_CLASS_NAME__ByIdQuery,
  ) {}

  async execute(
    input: Find__AGGREGATE_CLASS_NAME__ByIdInput,
  ): Promise<Result<__AGGREGATE_CLASS_NAME__DTO>> {
    const found = await this.find__AGGREGATE_CLASS_NAME__ByIdQuery.execute(input)
    if (found.isFailure) return Result.fail(found.errors)

    return this.ensureFound(found.instance)
  }

  // if:auth=jwt
  // The query filters by userId, so another user's record answers NOT_FOUND and its existence stays hidden.
  // endif
  private ensureFound(
    dto: __AGGREGATE_CLASS_NAME__DTO | null,
  ): Result<__AGGREGATE_CLASS_NAME__DTO> {
    if (!dto) {
      return Result.fail(Find__AGGREGATE_CLASS_NAME__ByIdErrors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND)
    }
    return Result.ok(dto)
  }
}
