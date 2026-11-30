import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
import { Update__AGGREGATE_CLASS_NAME__, Update__AGGREGATE_CLASS_NAME__Errors } from '../..'
import { __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ } from '../mock/in-memory-__AGGREGATE_NAME__.repository'

const ID = '550e8400-e29b-41d4-a716-446655440001'
// if:auth=jwt
const OWNER_ID = '550e8400-e29b-41d4-a716-446655440010'
const OTHER_USER_ID = '550e8400-e29b-41d4-a716-446655440011'
// endif

function setup() {
  const repository = new __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__()
  const stored = __AGGREGATE_CLASS_NAME__.create({
    id: ID,
    // if:auth=jwt
    userId: OWNER_ID,
    // endif
  })
  repository.items.set(stored.id, stored)
  return { repository, stored, useCase: new Update__AGGREGATE_CLASS_NAME__(repository) }
}

describe('Update__AGGREGATE_CLASS_NAME__', () => {
  test('saves a new version of the stored aggregate', async () => {
    const { repository, stored, useCase } = setup()

    const result = await useCase.execute({
      id: ID,
      // if:auth=jwt
      userId: OWNER_ID,
      // endif
    })

    expect(result.isOk).toBe(true)
    expect(repository.items.get(ID)).not.toBe(stored)
  })

  test('fails when the aggregate does not exist', async () => {
    const { useCase } = setup()

    const result = await useCase.execute({
      id: '550e8400-e29b-41d4-a716-446655440099',
      // if:auth=jwt
      userId: OWNER_ID,
      // endif
    })

    expect(result.errors).toContain(
      Update__AGGREGATE_CLASS_NAME__Errors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND,
    )
  })
  // if:auth=jwt

  test("refuses another user's aggregate and keeps it unchanged", async () => {
    const { repository, stored, useCase } = setup()

    const result = await useCase.execute({ id: ID, userId: OTHER_USER_ID })

    expect(result.errors).toContain(Update__AGGREGATE_CLASS_NAME__Errors.UNAUTHORIZED)
    expect(repository.items.get(ID)).toBe(stored)
  })
  // endif
})
