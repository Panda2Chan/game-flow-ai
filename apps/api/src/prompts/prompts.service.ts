import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  GameFlowRepository,
  JsonValue,
  PromptTemplateRecord,
  PromptVersionRecord,
} from '@gameflow/db';

import { getPromptDefinition, promptDefinitions } from './prompt-definitions';

export type PromptRepositoryPort = Pick<
  GameFlowRepository,
  | 'activatePromptVersion'
  | 'createPromptVersion'
  | 'getActivePromptVersion'
  | 'upsertPromptTemplate'
>;

export const PROMPT_REPOSITORY = Symbol('PROMPT_REPOSITORY');

const placeholderPattern = /\{\{([a-z][a-zA-Z0-9]*)\}\}/gu;

function parseContent(body: unknown): string {
  if (
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    typeof (body as { content?: unknown }).content !== 'string' ||
    Object.keys(body).some((key) => key !== 'content')
  ) {
    throw new BadRequestException({
      code: 'PROMPT_INPUT_INVALID',
      issues: [{ path: 'content', message: 'content 必须是唯一的非空字符串字段。' }],
    });
  }
  const content = (body as { content: string }).content.trim();
  if (content.length === 0 || content.length > 20_000) {
    throw new BadRequestException({
      code: 'PROMPT_INPUT_INVALID',
      issues: [{ path: 'content', message: 'content 长度必须在 1 到 20000 之间。' }],
    });
  }
  return content;
}

function parseVariables(body: unknown): Record<string, string> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException({ code: 'PROMPT_TEST_INPUT_INVALID' });
  }
  const variables = (body as { variables?: unknown }).variables;
  if (typeof variables !== 'object' || variables === null || Array.isArray(variables)) {
    throw new BadRequestException({
      code: 'PROMPT_TEST_INPUT_INVALID',
      issues: [{ path: 'variables', message: 'variables 必须是字符串对象。' }],
    });
  }
  const entries = Object.entries(variables);
  if (entries.some(([, value]) => typeof value !== 'string')) {
    throw new BadRequestException({
      code: 'PROMPT_TEST_INPUT_INVALID',
      issues: [{ path: 'variables', message: 'variables 的值必须都是字符串。' }],
    });
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

@Injectable()
export class PromptsService {
  constructor(
    @Inject(PROMPT_REPOSITORY)
    private readonly repository: PromptRepositoryPort,
  ) {}

  async seed(): Promise<Array<{ template: PromptTemplateRecord; active: PromptVersionRecord }>> {
    const seeded = [];
    for (const definition of promptDefinitions) {
      const variableSchema: JsonValue = {
        required: [...definition.requiredVariables],
        type: 'object',
      };
      const template = await this.repository.upsertPromptTemplate({
        description: definition.description,
        key: definition.key,
        variableSchema,
      });
      let active = await this.repository.getActivePromptVersion(definition.key);
      if (active === null) {
        active = await this.repository.createPromptVersion(
          definition.key,
          definition.initialContent,
        );
        active = await this.repository.activatePromptVersion(active.id);
      }
      seeded.push({ template, active });
    }
    return seeded;
  }

  async getActive(key: string): Promise<PromptVersionRecord> {
    this.requireDefinition(key);
    const active = await this.repository.getActivePromptVersion(key);
    if (active === null) {
      throw new NotFoundException({ code: 'PROMPT_ACTIVE_VERSION_NOT_FOUND' });
    }
    return active;
  }

  async createVersion(key: string, body: unknown): Promise<PromptVersionRecord> {
    const definition = this.requireDefinition(key);
    const content = parseContent(body);
    this.assertVariables(content, definition.requiredVariables);
    return this.repository.createPromptVersion(key, content);
  }

  async activate(versionId: string): Promise<PromptVersionRecord> {
    return this.repository.activatePromptVersion(versionId);
  }

  async test(key: string, body: unknown) {
    const definition = this.requireDefinition(key);
    const active = await this.getActive(key);
    const variables = parseVariables(body);
    const provided = Object.keys(variables).sort();
    const required = [...definition.requiredVariables].sort();
    if (
      provided.length !== required.length ||
      provided.some((keyName, index) => keyName !== required[index])
    ) {
      throw new BadRequestException({
        code: 'PROMPT_TEST_VARIABLES_INVALID',
        issues: [{ path: 'variables', message: `变量必须严格为：${required.join('、')}` }],
      });
    }
    const rendered = active.content.replace(
      placeholderPattern,
      (_placeholder, variable: string) => {
        return variables[variable] ?? '';
      },
    );
    return {
      promptVersionId: active.id,
      rendered,
      providerCalled: false,
    };
  }

  private requireDefinition(key: string) {
    const definition = getPromptDefinition(key);
    if (definition === undefined) {
      throw new NotFoundException({ code: 'PROMPT_TEMPLATE_NOT_FOUND' });
    }
    return definition;
  }

  private assertVariables(content: string, requiredVariables: readonly string[]) {
    const found = [...content.matchAll(placeholderPattern)].map((match) => match[1]!).sort();
    const uniqueFound = [...new Set(found)];
    const required = [...requiredVariables].sort();
    const missing = required.filter((variable) => !uniqueFound.includes(variable));
    const unknown = uniqueFound.filter((variable) => !required.includes(variable));
    if (missing.length > 0 || unknown.length > 0) {
      throw new BadRequestException({
        code: 'PROMPT_VARIABLES_INVALID',
        issues: [
          ...missing.map((variable) => ({
            path: `content.${variable}`,
            message: '缺少必需变量。',
          })),
          ...unknown.map((variable) => ({
            path: `content.${variable}`,
            message: '包含未声明变量。',
          })),
        ],
      });
    }
  }
}
