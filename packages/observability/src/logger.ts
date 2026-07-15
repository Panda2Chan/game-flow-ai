import {
  createObservabilityContext,
  deriveObservabilityContext,
  type ObservabilityContext,
  type ObservabilityContextExtension,
} from './context';
import { redactLogValue, type LogRedactionOptions, type RedactedLogValue } from './redaction';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface JsonLogSinkPort {
  write(serializedEntry: string): void | Promise<void>;
}

export interface JsonLoggerPort {
  log(level: LogLevel, event: string, fields?: Readonly<Record<string, unknown>>): Promise<void>;
  debug(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void>;
  info(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void>;
  warn(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void>;
  error(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void>;
  child(extension: ObservabilityContextExtension): JsonLoggerPort;
}

export interface JsonLoggerOptions {
  sink: JsonLogSinkPort;
  context: ObservabilityContext;
  redaction?: LogRedactionOptions;
  now?: () => Date;
}

export interface JsonLogEntry extends ObservabilityContext {
  timestamp: string;
  level: LogLevel;
  event: string;
  fields?: RedactedLogValue;
}

const validateEvent = (event: string): string => {
  const trimmed = event.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(trimmed)) {
    throw new TypeError('Log event must be a non-empty structured event name');
  }
  return trimmed;
};

class JsonLogger implements JsonLoggerPort {
  constructor(private readonly options: JsonLoggerOptions) {}

  async log(
    level: LogLevel,
    event: string,
    fields?: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    const timestamp = this.options.now?.() ?? new Date();
    if (Number.isNaN(timestamp.getTime())) {
      throw new TypeError('Log timestamp must be valid');
    }
    const entry: JsonLogEntry = {
      timestamp: timestamp.toISOString(),
      level,
      event: validateEvent(event),
      ...this.options.context,
      ...(fields === undefined ? {} : { fields: redactLogValue(fields, this.options.redaction) }),
    };
    await this.options.sink.write(JSON.stringify(entry));
  }

  debug(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void> {
    return this.log('debug', event, fields);
  }

  info(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void> {
    return this.log('info', event, fields);
  }

  warn(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void> {
    return this.log('warn', event, fields);
  }

  error(event: string, fields?: Readonly<Record<string, unknown>>): Promise<void> {
    return this.log('error', event, fields);
  }

  child(extension: ObservabilityContextExtension): JsonLoggerPort {
    return new JsonLogger({
      ...this.options,
      context: deriveObservabilityContext(this.options.context, extension),
    });
  }
}

export const createJsonLogger = (options: JsonLoggerOptions): JsonLoggerPort =>
  new JsonLogger({
    ...options,
    context: createObservabilityContext(options.context),
  });
