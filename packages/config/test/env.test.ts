import { parseEnv } from '../src';

const requiredEnv = {
  DATABASE_URL: 'postgresql://gameflow:gameflow@localhost:5432/gameflow',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'gameflow',
  S3_SECRET_KEY: 'local-development-only',
  S3_BUCKET: 'gameflow-private',
};

describe('parseEnv', () => {
  it('fails fast when infrastructure configuration is missing', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('applies bounded local defaults', () => {
    const env = parseEnv(requiredEnv);

    expect(env.AI_PROVIDER).toBe('fake');
    expect(env.MAX_VARIANTS_PER_RUN).toBe(8);
    expect(env.SOURCE_MAX_DURATION_SECONDS).toBe(7_200);
    expect(env.REFERENCE_MAX_DURATION_SECONDS).toBe(600);
    expect(env.S3_PUBLIC_ENDPOINT).toBeUndefined();
  });

  it('accepts a separate browser-facing S3 endpoint', () => {
    const env = parseEnv({
      ...requiredEnv,
      S3_PUBLIC_ENDPOINT: 'https://uploads.example.com',
    });

    expect(env.S3_PUBLIC_ENDPOINT).toBe('https://uploads.example.com');
  });

  it('parses explicit false boolean values without truthy string coercion', () => {
    const env = parseEnv({
      ...requiredEnv,
      PIPELINE_V1_ENABLED: 'false',
      S3_FORCE_PATH_STYLE: 'false',
    });

    expect(env.PIPELINE_V1_ENABLED).toBe(false);
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
  });

  it('rejects values outside product limits', () => {
    expect(() => parseEnv({ ...requiredEnv, MAX_VARIANTS_PER_RUN: '9' })).toThrow(
      /MAX_VARIANTS_PER_RUN/,
    );
    expect(() => parseEnv({ ...requiredEnv, ORIGINALITY_MAX_REWRITES: '2' })).toThrow(
      /ORIGINALITY_MAX_REWRITES/,
    );
  });

  it('requires a key for the real OpenAI provider', () => {
    expect(() => parseEnv({ ...requiredEnv, AI_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
  });

  it('treats an empty optional key as absent in fake mode', () => {
    const env = parseEnv({ ...requiredEnv, OPENAI_API_KEY: '' });

    expect(env.OPENAI_API_KEY).toBeUndefined();
  });

  it('accepts an explicitly budgeted OpenAI configuration', () => {
    const env = parseEnv({
      ...requiredEnv,
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-key-not-a-real-secret',
      OPENAI_BASE_URL: 'https://gateway.example.com/v1',
      OPENAI_MAX_COST_USD_PER_RUN: '2.5',
    });

    expect(env.AI_PROVIDER).toBe('openai');
    expect(env.OPENAI_BASE_URL).toBe('https://gateway.example.com/v1');
    expect(env.OPENAI_MAX_COST_USD_PER_RUN).toBe(2.5);
  });

  it('normalizes an empty OpenAI base URL and rejects an invalid one', () => {
    expect(parseEnv({ ...requiredEnv, OPENAI_BASE_URL: '' }).OPENAI_BASE_URL).toBeUndefined();
    expect(() => parseEnv({ ...requiredEnv, OPENAI_BASE_URL: 'not-a-url' })).toThrow(
      /OPENAI_BASE_URL/,
    );
  });

  it('refuses to run production with the Fake AI provider', () => {
    expect(() =>
      parseEnv({
        ...requiredEnv,
        AI_PROVIDER: 'fake',
        NODE_ENV: 'production',
        REMOTE_CONTROL_PLANE_PROTECTED: 'true',
      }),
    ).toThrow(/AI_PROVIDER: production must use the real OpenAI provider/);
  });
});
