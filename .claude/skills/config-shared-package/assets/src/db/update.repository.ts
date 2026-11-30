import { Entity, EntityProps, Result } from '../base';
import { TransactionContext } from './transaction.manager';

export interface UpdateRepository<T extends Entity<unknown, EntityProps>> {
  update(entity: T, tx?: TransactionContext): Promise<Result<void>>;
}
