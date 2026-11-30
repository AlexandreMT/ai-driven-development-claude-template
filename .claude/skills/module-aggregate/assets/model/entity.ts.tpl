import { Entity, EntityProps, Id, Result } from '__SHARED_PACKAGE__'

// if:auth=jwt
export const __AGGREGATE_CLASS_NAME__Errors = {
  USER_ID_REQUIRED: 'USER_ID_REQUIRED',
} as const

// endif
// Add each attribute here, validate it with a VO in tryCreate and store the VO's normalized value.
export interface __AGGREGATE_CLASS_NAME__Props extends EntityProps {
  // if:auth=jwt
  userId: string
  // endif
}

export class __AGGREGATE_CLASS_NAME__ extends Entity<
  __AGGREGATE_CLASS_NAME__,
  __AGGREGATE_CLASS_NAME__Props
> {
  private constructor(props: __AGGREGATE_CLASS_NAME__Props) {
    super(props)
  }

  static create(props: __AGGREGATE_CLASS_NAME__Props): __AGGREGATE_CLASS_NAME__ {
    const result = __AGGREGATE_CLASS_NAME__.tryCreate(props)
    result.validator.throwsIfFailed()
    return result.instance
  }

  static tryCreate(props: __AGGREGATE_CLASS_NAME__Props): Result<__AGGREGATE_CLASS_NAME__> {
    const id = Id.tryCreate(props.id)
    // if:auth=jwt
    const userId = __AGGREGATE_CLASS_NAME__.validateUserId(props.userId)
    // endif
    const combined = Result.combine([
      id,
      // if:auth=jwt
      userId,
      // endif
    ])
    if (combined.isFailure) return Result.fail(combined.errors)

    return Result.ok(
      new __AGGREGATE_CLASS_NAME__({
        ...props,
        id: id.instance.value,
        // if:auth=jwt
        userId: userId.instance.value,
        // endif
      }),
    )
  }
  // if:auth=jwt

  get userId(): string {
    return this.props.userId
  }

  private static validateUserId(userId: string): Result<Id> {
    if (!userId) return Result.fail(__AGGREGATE_CLASS_NAME__Errors.USER_ID_REQUIRED)
    return Id.tryCreate(userId)
  }
  // endif
}
