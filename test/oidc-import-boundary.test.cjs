const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ESLint } = require('eslint');

const eslint = new ESLint();
async function boundaryMessages(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) =>
    ['no-restricted-imports', 'no-restricted-syntax'].includes(message.ruleId),
  );
}

test('le feature non accedono direttamente alla libreria OIDC', async () => {
  for (const code of [
    "import { OidcSecurityService } from 'angular-auth-oidc-client';",
    "import * as oidc from 'angular-auth-oidc-client';",
    "export { OidcSecurityService } from 'angular-auth-oidc-client';",
    "import { anything } from 'angular-auth-oidc-client/internal';",
    "const oidc = import('angular-auth-oidc-client');",
    "const oidc = require('angular-auth-oidc-client');",
  ]) {
    assert.ok((await boundaryMessages(code, 'src/app/features/example.ts')).length, code);
  }
});

test('bootstrap, adapter, configurazione e test restano autorizzati', async () => {
  for (const path of [
    'src/app/app.config.ts',
    'src/app/auth/auth-security-storage.ts',
    'src/app/auth/new-oidc-flow.service.ts',
    'src/app/auth/new-oidc.config.ts',
    'src/app/features/example.spec.ts',
  ]) {
    assert.equal(
      (
        await boundaryMessages(
          "import { OidcSecurityService } from 'angular-auth-oidc-client';",
          path,
        )
      ).length,
      0,
      path,
    );
  }
});

test('le feature possono importare la facciata', async () => {
  assert.equal(
    (
      await boundaryMessages(
        "import { NewOidcFlowService } from '../auth/new-oidc-flow.service';",
        'src/app/features/example.ts',
      )
    ).length,
    0,
  );
});
