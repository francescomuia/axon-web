// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },
  // Solo il bootstrap e l'adapter OIDC possono accedere direttamente alla libreria.
  // Le feature passano dalla facciata applicativa; non è una sandbox di sicurezza.
  {
    files: ['src/**/*.ts'],
    ignores: [
      '**/*.spec.ts',
      'src/app/app.config.ts',
      'src/app/auth/auth-security-storage.ts',
      'src/app/auth/new-oidc-flow.service.ts',
      'src/app/auth/new-oidc.config.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['angular-auth-oidc-client', 'angular-auth-oidc-client/**'],
              message: 'Usare la facciata OIDC applicativa, non la libreria direttamente.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression[source.value=/^angular-auth-oidc-client(?:\\/|$)/]',
          message: 'Usare la facciata OIDC applicativa, non la libreria direttamente.',
        },
        {
          selector:
            "CallExpression[callee.name='require'] > Literal.arguments[value=/^angular-auth-oidc-client(?:\\/|$)/]",
          message: 'Usare la facciata OIDC applicativa, non la libreria direttamente.',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
]);
