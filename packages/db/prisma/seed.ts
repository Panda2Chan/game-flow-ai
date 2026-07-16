import { createHash } from 'node:crypto';

import { PrismaClient, type Prisma } from '@prisma/client';

type PromptSeed = {
  content: string;
  description: string;
  key: string;
  requiredVariables: string[];
};

const promptSeeds: PromptSeed[] = [
  {
    content:
      'Analyze only the supplied source-video evidence and return schema-valid highlight candidates with source timecodes.',
    description: 'Analyze source gameplay highlights',
    key: 'analyze-highlights',
    requiredVariables: ['mediaSummary', 'sourceTranscript', 'sourceFrames'],
  },
  {
    content:
      'Extract only allowlisted abstract style traits. Never return transcript passages, speaker identity, voiceprints, logos, watermarks, or media bytes.',
    description: 'Extract an abstract reference style profile',
    key: 'extract-reference-style-profile',
    requiredVariables: ['referenceEvidence', 'allowedProfileSchema'],
  },
  {
    content:
      'Write a new Chinese narration from verified source evidence. Style-profile traits may control structure and pacing but never facts or copied wording.',
    description: 'Generate a source-grounded narration script',
    key: 'generate-script',
    requiredVariables: ['sourceEvidence', 'styleProfile', 'targetDurationSeconds'],
  },
  {
    content:
      'Rewrite the supplied draft using only source facts and abstract style traits. Remove phrases identified by the deterministic overlap report.',
    description: 'Perform one originality revision',
    key: 'originality-rewrite',
    requiredVariables: ['draft', 'overlapReport', 'sourceEvidence', 'styleProfile'],
  },
  {
    content:
      'Generate independent schema-valid Chinese titles for the configured platforms from the approved source-grounded script.',
    description: 'Generate platform title packages',
    key: 'generate-platform-titles',
    requiredVariables: ['approvedScript', 'platformRules'],
  },
  {
    content:
      'Describe a cover background based only on source gameplay evidence. Do not render title text, logos, or reference-video content.',
    description: 'Generate an optional cover background',
    key: 'generate-cover-background',
    requiredVariables: ['sourceFrameSummary', 'coverIntent'],
  },
];

const prisma = new PrismaClient();

async function ensurePrompt(seed: PromptSeed): Promise<void> {
  const variableSchema = {
    additionalProperties: false,
    required: seed.requiredVariables,
    type: 'object',
  } satisfies Prisma.InputJsonObject;
  const template = await prisma.promptTemplate.upsert({
    create: {
      description: seed.description,
      key: seed.key,
      variableSchema,
    },
    select: { id: true },
    update: {
      description: seed.description,
      variableSchema,
    },
    where: { key: seed.key },
  });
  const checksumSha256 = createHash('sha256').update(seed.content).digest('hex');
  let version = await prisma.promptVersion.findFirst({
    where: { checksumSha256, promptTemplateId: template.id },
  });

  if (!version) {
    const latest = await prisma.promptVersion.aggregate({
      _max: { version: true },
      where: { promptTemplateId: template.id },
    });
    version = await prisma.promptVersion.create({
      data: {
        checksumSha256,
        content: seed.content,
        promptTemplateId: template.id,
        version: (latest._max.version ?? 0) + 1,
      },
    });
  }

  await prisma.$transaction(async (transaction) => {
    const now = new Date();
    await transaction.promptVersion.updateMany({
      data: { deactivatedAt: now },
      where: {
        activatedAt: { not: null },
        deactivatedAt: null,
        id: { not: version.id },
        promptTemplateId: template.id,
      },
    });
    await transaction.promptVersion.update({
      data: { activatedAt: version.activatedAt ?? now, deactivatedAt: null },
      where: { id: version.id },
    });
    await transaction.promptTemplate.update({
      data: { activeVersionId: version.id },
      where: { id: template.id },
    });
  });
}

async function main(): Promise<void> {
  for (const seed of promptSeeds) {
    await ensurePrompt(seed);
  }
}

void main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'unknown database seed error';
    process.stderr.write(`${JSON.stringify({ event: 'database.seed_failed', message })}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
