import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
// if:auth=jwt
import { __AGGREGATE_CLASS_NAME__Errors } from '../../../model'
// endif
import { Create__AGGREGATE_CLASS_NAME__ } from '../..'
import { __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ } from '../mock/in-memory-__AGGREGATE_NAME__.repository'
// if:auth=jwt

const OWNER_ID = '550e8400-e29b-41d4-a716-446655440010'
// endif

describe('Create__AGGREGATE_CLASS_NAME__', () => {
  test('saves the new aggregate and answers its id', async () => {
    const repository = new __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__()
    const useCase = new Create__AGGREGATE_CLASS_NAME__(repository)

    const result = await useCase.execute({
      // if:auth=jwt
      userId: OWNER_ID,
      // endif
    })

    expect(result.isOk).toBe(true)
    expect(repository.items.get(result.instance.id)).toBeInstanceOf(__AGGREGATE_CLASS_NAME__)
  })
  // if:auth=jwt

  test('fails without a user and saves nothing', async () => {
    const repository = new __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__()
    const useCase = new Create__AGGREGATE_CLASS_NAME__(repository)

    const result = await useCase.execute({ userId: '' })

    expect(result.errors).toContain(__AGGREGATE_CLASS_NAME__Errors.USER_ID_REQUIRED)
    expect(repository.items.size).toBe(0)
  })
  // endif
})
