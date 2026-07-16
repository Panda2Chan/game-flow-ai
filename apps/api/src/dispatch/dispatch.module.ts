import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { parseEnv } from '@gameflow/config';

import { DatabaseModule, DatabaseService } from '../database';
import { BullMqDispatchQueue } from './bullmq-dispatch-queue';
import { DispatchRuntimeService } from './dispatch-runtime.service';
import { ReliableDispatcher } from './reliable-dispatcher';

const DISPATCH_LOOP = Symbol('DISPATCH_LOOP');

const redisConnection = (redisUrl: string) => {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: url.username } : {}),
    ...(url.password ? { password: url.password } : {}),
  };
};

@Module({
  imports: [DatabaseModule],
  providers: [
    {
      provide: DISPATCH_LOOP,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => {
        const env = parseEnv(process.env);
        return new ReliableDispatcher(
          database.repository,
          new BullMqDispatchQueue({ connection: redisConnection(env.REDIS_URL) }),
          {
            batchSize: 20,
            claimOwner: `api-${process.pid}-${randomUUID()}`,
            leaseDurationMs: 30_000,
            retryDelayMs: 1_000,
          },
        );
      },
    },
    {
      provide: DispatchRuntimeService,
      inject: [DISPATCH_LOOP],
      useFactory: (dispatcher: ReliableDispatcher) =>
        new DispatchRuntimeService(dispatcher, { intervalMs: 250 }),
    },
  ],
})
export class DispatchModule {}
