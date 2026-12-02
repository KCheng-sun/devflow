import { describe, expect, it } from 'vitest';
import type { Status } from '../src/shared/types';

describe('shared types compile', () => {
  it('accepts a well-formed Status', () => {
    const s: Status = {
      id: 1,
      name: '待办',
      progress_enabled: false,
      position: 1,
      color: null,
      is_done: false,
      allowed_next: [],
    };
    expect(s.name).toBe('待办');
  });
});
