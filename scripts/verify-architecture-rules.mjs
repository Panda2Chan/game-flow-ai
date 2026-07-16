import { ESLint } from 'eslint';

const eslint = new ESLint();

const fixtures = [
  {
    name: '应用不能读取共享包内部源码',
    filePath: 'apps/api/src/architecture-rule-fixture.ts',
    source: "import '@gameflow/db/src/repository';\n",
  },
  {
    name: '共享包不能反向依赖应用层',
    filePath: 'packages/contracts/src/architecture-rule-fixture.ts',
    source: "import '../../../apps/api/src/app.module';\n",
  },
];

const failures = [];

for (const fixture of fixtures) {
  const [result] = await eslint.lintText(fixture.source, { filePath: fixture.filePath });
  const restrictedImport = result.messages.find(
    (message) => message.ruleId === 'no-restricted-imports',
  );

  if (!restrictedImport) {
    failures.push(fixture.name);
  }
}

if (failures.length > 0) {
  throw new Error(`依赖边界规则未拦截以下 fixture：${failures.join('、')}`);
}

console.log(`依赖边界 fixture 通过：${fixtures.length} 条违规引用均被拒绝。`);
