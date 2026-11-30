import { Entity, EntityProps, Result } from '../base';

export interface FindByIdRepository<T extends Entity<unknown, EntityProps>> {
  findById(id: string): Promise<Result<T>>;
}
