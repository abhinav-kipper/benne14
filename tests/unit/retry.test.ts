import { describe, expect, it } from 'vitest';
import { EasebuzzError } from '@/lib/easebuzz';
import { passing } from '@/lib/gateway';

describe('a QR that could not be made', () => {
  it('is asked for once more when Easebuzz did not answer or is erroring', () => {
    expect(passing(new Error('The operation was aborted due to timeout'))).toBe(true);
    expect(passing(new TypeError('fetch failed'))).toBe(true);
    expect(passing(new EasebuzzError('InstaCollect refused the order: 503 {}'))).toBe(true);
    expect(passing(new EasebuzzError('InstaCollect sent something unexpected'))).toBe(true);
  });
  it('is not when Easebuzz understood and said no', () => {
    expect(passing(new EasebuzzError('InstaCollect refused the order: 401 Invalid key'))).toBe(false);
    expect(passing(new EasebuzzError('InstaCollect refused the order: 400 Bad amount'))).toBe(false);
    expect(passing(new EasebuzzError('InstaCollect: this order’s QR is cancelled'))).toBe(false);
    expect(passing(new EasebuzzError('Easebuzz answered 401'))).toBe(false);
    expect(passing(new EasebuzzError('Easebuzz refused the payment: duplicate txnid'))).toBe(false);
  });
});
