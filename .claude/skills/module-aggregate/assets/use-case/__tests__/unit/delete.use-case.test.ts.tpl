import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
import { Delete__AGGREGATE_CLASS_NAME__, Delete__AGGREGATE_CLASS_NAME__Errors } from '../..'
import { __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ } from '../mock/in-memory-__AGGREGATE_NAME__.repository'

const ID = '550e8400-e29b-41d4-a716-446655440002'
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
  return { repository, useCase: new Delete__AGGREGATE_CLASS_NAME__(repository) }
}

describe('Delete__AGGREGATE_CLASS_NAME__', () => {
  test('removes the stored aggregate', async () => {
    const { repository, useCase } = setup()

    const result = await useCase.execute({
      id: ID,
      // if:auth=jwt
      userId: OWNER_ID,
      // endif
    })

    expect(result.isOk).toBe(true)
    expect(repository.items.has(ID)).toBe(false)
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
      Delete__AGGREGATE_CLASS_NAME__Errors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND,
    )
  })
  // if:auth=jwt

  test("refuses another user's aggregate and keeps it", async () => {
    const { repository, useCase } = setup()

    const result = await useCase.execute({ id: ID, userId: OTHER_USER_ID })

    expect(result.errors).toContain(Delete__AGGREGATE_CLASS_NAME__Errors.UNAUTHORIZED)
    expect(repository.items.has(ID)).toBe(true)
  })
  // endif
})
