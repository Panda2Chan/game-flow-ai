import { RetryPolicy } from './retry-policy';

describe('RetryPolicy', () => {
  const policy = new RetryPolicy({ maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 8_000 });

  it('retries transient failures with bounded exponential backoff', () => {
    expect(policy.decide({ category: 'TRANSIENT', attempt: 1 })).toEqual({
      retry: true,
      nextDelayMs: 1_000,
    });
    expect(policy.decide({ category: 'TRANSIENT', attempt: 2 })).toEqual({
      retry: true,
      nextDelayMs: 2_000,
    });
    expect(policy.decide({ category: 'TRANSIENT', attempt: 3 })).toEqual({
      retry: false,
      reason: 'ATTEMPT_LIMIT_REACHED',
    });
  });

  it('never retries invalid media or cancellation', () => {
    expect(policy.decide({ category: 'INPUT', attempt: 1 })).toEqual({
      retry: false,
      reason: 'NON_RETRYABLE',
    });
    expect(policy.decide({ category: 'CANCELLED', attempt: 1 })).toEqual({
      retry: false,
      reason: 'NON_RETRYABLE',
    });
  });

  it('allows one structural repair for provider output', () => {
    expect(policy.decide({ category: 'PROVIDER_OUTPUT', attempt: 1 })).toEqual({
      retry: true,
      nextDelayMs: 0,
    });
    expect(policy.decide({ category: 'PROVIDER_OUTPUT', attempt: 2 })).toEqual({
      retry: false,
      reason: 'STRUCTURE_REPAIR_EXHAUSTED',
    });
  });

  it('does not retry missing tools or invalid configuration', () => {
    expect(policy.decide({ category: 'SYSTEM', attempt: 1 })).toEqual({
      retry: false,
      reason: 'NON_RETRYABLE',
    });
  });
});
