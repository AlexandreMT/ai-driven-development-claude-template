import { Result, TransactionContext } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
import { __AGGREGATE_REPOSITORY_NAME__ } from '../../../provider'

export class __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ implements __AGGREGATE_REPOSITORY_NAME__ {
  readonly items = new Map<string, __AGGREGATE_CLASS_NAME__>()

  async create(entity: __AGGREGATE_CLASS_NAME__, _tx?: TransactionContext): Promise<Result<void>> {
    this.items.set(entity.id, entity)
    return Result.ok()
  }

  async update(entity: __AGGREGATE_CLASS_NAME__, _tx?: TransactionContext): Promise<Result<void>> {
    this.items.set(entity.id, entity)
    return Result.ok()
  }

  // Like the Prisma adapter: a missing record is Result.ok(null), not a failure.
  async findById(id: string): Promise<Result<__AGGREGATE_CLASS_NAME__>> {
    return Result.ok<__AGGREGATE_CLASS_NAME__>(this.items.get(id))
  }

  async delete(id: string, _tx?: TransactionContext): Promise<Result<void>> {
    this.items.delete(id)
    return Result.ok()
  }
}
