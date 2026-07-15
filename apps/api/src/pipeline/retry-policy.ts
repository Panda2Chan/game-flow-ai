export type FailureCategory = 'TRANSIENT' | 'INPUT' | 'PROVIDER_OUTPUT' | 'SYSTEM' | 'CANCELLED';

export type RetryDecision =
  | { retry: true; nextDelayMs: number }
  | {
      retry: false;
      reason: 'ATTEMPT_LIMIT_REACHED' | 'NON_RETRYABLE' | 'STRUCTURE_REPAIR_EXHAUSTED';
    };

export interface RetryPolicyOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export class RetryPolicy {
  constructor(private readonly options: RetryPolicyOptions) {
    if (options.maxAttempts < 1 || options.baseDelayMs < 0 || options.maxDelayMs < 0) {
      throw new RangeError('Retry policy values must be non-negative and allow one attempt');
    }
  }

  decide(input: { category: FailureCategory; attempt: number }): RetryDecision {
    if (input.category === 'PROVIDER_OUTPUT') {
      if (input.attempt >= Math.min(this.options.maxAttempts, 2)) {
        return { retry: false, reason: 'STRUCTURE_REPAIR_EXHAUSTED' };
      }
      return { retry: true, nextDelayMs: 0 };
    }

    if (input.category !== 'TRANSIENT') {
      return { retry: false, reason: 'NON_RETRYABLE' };
    }

    if (input.attempt >= this.options.maxAttempts) {
      return { retry: false, reason: 'ATTEMPT_LIMIT_REACHED' };
    }

    return {
      retry: true,
      nextDelayMs: Math.min(
        this.options.baseDelayMs * 2 ** (input.attempt - 1),
        this.options.maxDelayMs,
      ),
    };
  }
}
