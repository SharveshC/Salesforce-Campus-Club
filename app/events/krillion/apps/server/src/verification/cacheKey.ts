import { createHash } from 'node:crypto';
import { K } from '@krillion/shared';

/** vc:{questionId}:{rubricVersion}:{validatorVersion}:{sha256(normalized)} (A13 #6). */
export function cacheKeyFor(questionId: string, rubricVersion: number, validatorVersion: string, normalized: string): string {
  return K.verdictCache(questionId, rubricVersion, validatorVersion, createHash('sha256').update(normalized).digest('hex'));
}
