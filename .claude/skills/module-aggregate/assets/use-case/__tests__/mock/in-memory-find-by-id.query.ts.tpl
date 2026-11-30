import { Result } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__DTO } from '../../../dto'
import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
import {
  Find__AGGREGATE_CLASS_NAME__ByIdQuery,
  Find__AGGREGATE_CLASS_NAME__ByIdQueryInput,
} from '../../../provider'
import { __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ } from './in-memory-__AGGREGATE_NAME__.repository'

export class InMemoryFind__AGGREGATE_CLASS_NAME__ByIdQuery
  implements Find__AGGREGATE_CLASS_NAME__ByIdQuery
{
  constructor(private readonly repository: __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__) {}

  async execute(
    input: Find__AGGREGATE_CLASS_NAME__ByIdQueryInput,
  ): Promise<Result<__AGGREGATE_CLASS_NAME__DTO | null>> {
    const __AGGREGATE_VARIABLE_NAME__ = this.repository.items.get(input.id)
    // if:auth=jwt
    if (!__AGGREGATE_VARIABLE_NAME__ || __AGGREGATE_VARIABLE_NAME__.userId !== input.userId) {
      return Result.ok<__AGGREGATE_CLASS_NAME__DTO | null>(null)
    }
    // endif
    // if:auth=none
    if (!__AGGREGATE_VARIABLE_NAME__) return Result.ok<__AGGREGATE_CLASS_NAME__DTO | null>(null)
    // endif
    return Result.ok<__AGGREGATE_CLASS_NAME__DTO | null>(this.toDTO(__AGGREGATE_VARIABLE_NAME__))
  }

  private toDTO(__AGGREGATE_VARIABLE_NAME__: __AGGREGATE_CLASS_NAME__): __AGGREGATE_CLASS_NAME__DTO {
    return {
      id: __AGGREGATE_VARIABLE_NAME__.id,
      // if:auth=jwt
      userId: __AGGREGATE_VARIABLE_NAME__.userId,
      // endif
    }
  }
}
