import test from 'node:test';
import assert from 'node:assert/strict';
import { arabicPhonemize, splitPhrases } from './arabicFrontend';
import { expandNumbers } from './numbers';
import { createSymbolMap } from './symbols';

const symbolMap = createSymbolMap();

test('expandNumbers reads digits as Arabic words', () => {
  assert.ok(expandNumbers('2').includes('اِثْنَان'));
  assert.ok(expandNumbers('1000').includes('أَلْف'));
  assert.ok(expandNumbers('35%').includes('فِي المِئَة'));
});

test('splitPhrases keeps trailing punctuation with its phrase', () => {
  const parts = splitPhrases('مرحبًا. كيف حالك؟');
  assert.equal(parts.length, 2);
  assert.equal(parts[0][1], '.');
  assert.equal(parts[1][1], '؟');
});

test('arabicPhonemize produces parallel ids and stress from diacritized Arabic', () => {
  const phonemized = arabicPhonemize('مَرْحَبًا بِكُمْ', symbolMap);

  assert.ok(phonemized.ids.length > 2);
  assert.equal(phonemized.ids.length, phonemized.stress.length);
  assert.equal(phonemized.symbols[0], '<bos>');
  assert.equal(phonemized.symbols[phonemized.symbols.length - 1], '<eos>');
  assert.ok(phonemized.symbols.includes('ħ'));
});

test('arabicPhonemize rejects Latin-only text', () => {
  assert.throws(() => arabicPhonemize('hello world', symbolMap), /NothingToPronounce/);
});
