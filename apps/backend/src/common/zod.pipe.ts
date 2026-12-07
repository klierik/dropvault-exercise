import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { DomainError } from './domain-error.js';

/** Parses a request part with a contracts schema; invalid input → 400 VALIDATION naming the first bad field. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const path = issue?.path.join('.') || 'body';
    throw new DomainError('VALIDATION', 400, `${path}: ${issue?.message ?? 'invalid'}`);
  }
}
