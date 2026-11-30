import { Result, UseCase } from '__SHARED_PACKAGE__'
import { __AGGREGATE_CLASS_NAME__ } from '../model'
import { __AGGREGATE_REPOSITORY_NAME__ } from '../provider'

// Add the attributes the caller sends; the entity validates them in tryCreate.
export interface Create__AGGREGATE_CLASS_NAME__Input {
  // if:auth=jwt
  userId: string
  // endif
}

export interface Create__AGGREGATE_CLASS_NAME__Output {
  id: string
}

export class Create__AGGREGATE_CLASS_NAME__
  implements UseCase<Create__AGGREGATE_CLASS_NAME__Input, Create__AGGREGATE_CLASS_NAME__Output>
{
  constructor(
    private readonly __AGGREGATE_VARIABLE_NAME__Repository: __AGGREGATE_REPOSITORY_NAME__,
  ) {}

  async execute(
    input: Create__AGGREGATE_CLASS_NAME__Input,
  ): Promise<Result<Create__AGGREGATE_CLASS_NAME__Output>> {
    const built = this.build(input)
    if (built.isFailure) return Result.fail(built.errors)

    const saved = await this.__AGGREGATE_VARIABLE_NAME__Repository.create(built.instance)
    if (saved.isFailure) return Result.fail(saved.errors)

    return Result.ok(this.toOutput(built.instance))
  }

  private build(input: Create__AGGREGATE_CLASS_NAME__Input): Result<__AGGREGATE_CLASS_NAME__> {
    return __AGGREGATE_CLASS_NAME__.tryCreate({ ...input })
  }

  private toOutput(
    __AGGREGATE_VARIABLE_NAME__: __AGGREGATE_CLASS_NAME__,
  ): Create__AGGREGATE_CLASS_NAME__Output {
    return { id: __AGGREGATE_VARIABLE_NAME__.id }
  }
}
