import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { STAMPS_FILE, parserStamps, stampsSource } from '../../../scripts/stamp';

it('parser stamps match the provider sources (run `npm run stamp` after changing a parser)', () => {
  expect(readFileSync(STAMPS_FILE, 'utf8')).toBe(stampsSource(parserStamps()));
});
