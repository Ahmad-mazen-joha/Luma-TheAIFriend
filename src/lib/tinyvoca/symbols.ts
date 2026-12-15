/**
 * Symbol inventory of oddadmix/tiny-voca-arabic, copied verbatim from
 * `public/models/tinyvoca/model.json` ("symbols").
 *
 * The worker still reads `model.json` at runtime (source of truth); this export
 * exists so the phonemizer can be unit-tested without a network/file fetch.
 */
export const TINYVOCA_SYMBOLS = [
  '<pad>',
  '<bos>',
  '<eos>',
  '<sp>',
  '<unk>',
  ',',
  '.',
  '?',
  '!',
  ';',
  ':',
  '…',
  'b',
  'd',
  'dʒ',
  'dˤ',
  'f',
  'h',
  'j',
  'k',
  'l',
  'lˤ',
  'm',
  'n',
  'q',
  'r',
  's',
  'sˤ',
  't',
  'tˤ',
  'w',
  'x',
  'z',
  'ð',
  'ðˤ',
  'ħ',
  'ɣ',
  'ʃ',
  'ʔ',
  'ʕ',
  'θ',
  'a',
  'i',
  'u',
  'aː',
  'iː',
  'uː',
  'ɑ',
  'ɑː',
] as const;

export function createSymbolMap(symbols: readonly string[] = TINYVOCA_SYMBOLS): Map<string, number> {
  return new Map(symbols.map((symbol, index) => [symbol, index]));
}
