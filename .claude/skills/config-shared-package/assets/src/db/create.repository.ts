import { Entity, EntityProps, Result } from '../base';
import { TransactionContext } from './transaction.manager';

export interface CreateRepository<T extends Entity<unknown, EntityProps>> {
  create(entity: T, tx?: TransactionContext): Promise<Result<void>>;
}
