import { readFileSync } from 'node:fs';

const messages = JSON.parse(readFileSync(new URL('../extension/_locales/ru/messages.json', import.meta.url), 'utf8'));
export const i18n = { getMessage: key => messages[key].message };
