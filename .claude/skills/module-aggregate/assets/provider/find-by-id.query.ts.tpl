import { Result } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__DTO } from '../dto'

export interface Find__AGGREGATE_CLASS_NAME__ByIdQueryInput {
  id: string
  // if:auth=jwt
  userId: string
  // endif
}

// Reads for the API go through a query that answers a DTO (see cqrs-read-write-split).
export interface Find__AGGREGATE_CLASS_NAME__ByIdQuery {
  execute(
    input: Find__AGGREGATE_CLASS_NAME__ByIdQueryInput,
  ): Promise<Result<__AGGREGATE_CLASS_NAME__DTO | null>>
}
