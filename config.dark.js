import StyleDictionary from 'style-dictionary';
import lightConfig from './config.js';

/**
 * Builds the dark theme by swapping the base colour palette.
 *
 * `tokens/base/color/theme-dark.json` redefines every colour in
 * `theme-light.json` under the same name, so global and component tokens pick up
 * dark values through their existing references. If a colour can't follow the palette,
 * add a `valueDark` next to its `value`.
 *
 * Runs after config.js and rewrites its CSS files with the dark values added, so
 * every file supports both themes and no extra import is needed. Sites opt in with
 * `data-gcds-theme="dark"`, or `"auto"` to follow the user's system setting.
 */
const LIGHT_BASE_COLORS = 'tokens/base/color/theme-light.json';
const DARK_BASE_COLORS = 'tokens/base/color/theme-dark.json';

const { transforms, prefix, files } = lightConfig.platforms.css;

const light = new StyleDictionary({
  source: lightConfig.source,
  platforms: {
    css: {
      transforms,
      prefix,
      files,
    },
  },
});
const { allTokens } = await light.getPlatformTokens('css');
const lightTokens = new Map(allTokens.map(token => [token.name, token]));
const lightCss = new Map(
  (await light.formatPlatform('css')).map(file => [
    file.destination,
    file.output,
  ]),
);

// Replaces `value` with `valueDark` on tokens that have one
const useDarkValues = node => {
  if (node === null || typeof node !== 'object') {
    return node;
  }

  if ('value' in node) {
    return 'valueDark' in node ? { ...node, value: node.valueDark } : node;
  }

  return Object.fromEntries(
    Object.entries(node).map(([key, child]) => [key, useDarkValues(child)]),
  );
};

/**
 * Stops the build when the dark files don't line up with the light tokens.
 */
const validate = tokens => {
  const errors = [];

  for (const token of tokens) {
    const name = token.path.join('.');

    const isDark = token.filePath === DARK_BASE_COLORS || 'valueDark' in token;

    if (isDark && !lightTokens.has(token.name)) {
      errors.push(`"${name}" has no matching light token.`);
    }
    if (isDark && token.type !== 'color') {
      errors.push(`"${name}" is not a colour, only colours can change.`);
    }
    if (token.filePath === LIGHT_BASE_COLORS) {
      errors.push(`"${name}" has no dark value in ${DARK_BASE_COLORS}.`);
    }
  }

  if (errors.length) {
    throw new Error(`Invalid dark theme:\n  ${errors.join('\n  ')}`);
  }
};

const isDarkOverride = token =>
  token.value !== lightTokens.get(token.name)?.value;

// `:root` raises specificity so dark wins regardless of stylesheet order
const formatBlock = (theme, tokens) =>
  [
    `:root[data-gcds-theme='${theme}'],`,
    `[data-gcds-theme='${theme}'] {`,
    '  color-scheme: dark;',
    ...tokens.map(token => `  --${token.name}: ${token.value};`),
    '}',
  ].join('\n');

// `dark` is always dark, `auto` is only dark when the user's system is
const formatDark = ({ allTokens: tokens }) =>
  [
    formatBlock('dark', tokens),
    '',
    '@media (prefers-color-scheme: dark) {',
    formatBlock('auto', tokens).replace(/^/gm, '  '),
    '}',
    '',
  ].join('\n');

export default {
  include: lightConfig.source,
  source: [DARK_BASE_COLORS],
  preprocessors: ['dark-values'],
  platforms: {
    css: {
      transforms,
      prefix,
      files: files.map(file => ({
        ...file,
        format: 'css/light-and-dark',
        filter: token => file.filter(token) && isDarkOverride(token),
      })),
    },
  },
  hooks: {
    preprocessors: {
      'dark-values': useDarkValues,
    },
    formats: {
      'css/light-and-dark': ({ dictionary, file }) => {
        validate(dictionary.unfilteredAllTokens);
        return `${lightCss.get(file.destination).trimEnd()}\n\n${formatDark(dictionary)}`;
      },
    },
  },
};
