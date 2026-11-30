import { __AGGREGATE_CLASS_NAME__ } from '../../../model'
import { Find__AGGREGATE_CLASS_NAME__ById, Find__AGGREGATE_CLASS_NAME__ByIdErrors } from '../..'
import { InMemoryFind__AGGREGATE_CLASS_NAME__ByIdQuery } from '../mock/in-memory-find-__AGGREGATE_NAME__-by-id.query'
import { __AGGREGATE_IN_MEMORY_REPOSITORY_NAME__ } from '../mock/in-memory-__AGGREGATE_NAME__.repository'

const ID = '550e8400-e29b-41d4-a716-446655440003'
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
  const query = new InMemoryFind__AGGREGATE_CLASS_NAME__ByIdQuery(repository)
  return { useCase: new Find__AGGREGATE_CLASS_NAME__ById(query) }
}

describe('Find__AGGREGATE_CLASS_NAME__ById', () => {
  test('answers the DTO of the stored aggregate', async () => {
    const { useCase } = setup()

    const result = await useCase.execute({
      id: ID,
      // if:auth=jwt
      userId: OWNER_ID,
      // endif
    })

    expect(result.isOk).toBe(true)
    expect(result.instance.id).toBe(ID)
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
      Find__AGGREGATE_CLASS_NAME__ByIdErrors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND,
    )
  })
  // if:auth=jwt

  test("answers NOT_FOUND for another user's aggregate", async () => {
    const { useCase } = setup()

    const result = await useCase.execute({ id: ID, userId: OTHER_USER_ID })

    expect(result.errors).toContain(
      Find__AGGREGATE_CLASS_NAME__ByIdErrors.__AGGREGATE_CONSTANT_NAME___NOT_FOUND,
    )
  })
  // endif
})
