/**
 * Browser port of tiny-voca-arabic's front end:
 *   code/arabic_frontend.py  (MSA rules, minus the CATT diacritizer)
 *   code/text.py             (symbol / punctuation mapping)
 *
 * Input is assumed to be **already diacritized** Modern Standard Arabic.
 * That is why `src/app/api/observe/route.ts` forces the LLM to emit tashkeel:
 * it lets us skip the neural CATT diacritizer entirely.
 *
 * Output is a token ID array plus a parallel stress array, ready to feed the
 * ONNX graph.
 */

export interface Phonemized {
  symbols: string[];
  ids: number[];
  stress: number[];
}

const FATHA = 'َ';
const DAMMA = 'ُ';
const KASRA = 'ِ';
const SUKUN = 'ْ';
const SHADDA = 'ّ';
const FATHATAN = 'ً';
const DAMMATAN = 'ٌ';
const KASRATAN = 'ٍ';
const DAGGER = 'ٰ';

const MARKS = new Set([
  FATHA,
  DAMMA,
  KASRA,
  SUKUN,
  SHADDA,
  FATHATAN,
  DAMMATAN,
  KASRATAN,
  DAGGER,
]);

const SHORT = new Map<string, string>([
  [FATHA, 'a'],
  [DAMMA, 'u'],
  [KASRA, 'i'],
]);

const TANWEEN = new Map<string, string>([
  [FATHATAN, 'a'],
  [DAMMATAN, 'u'],
  [KASRATAN, 'i'],
]);

const SHORT_ORDER = [FATHA, DAMMA, KASRA] as const;
const TANWEEN_ORDER = [FATHATAN, DAMMATAN, KASRATAN] as const;

const SHORT_OR_TANWEEN_OR_SHADDA = new Set<string>([
  ...SHORT_ORDER,
  ...TANWEEN_ORDER,
  SHADDA,
]);

const SHORT_OR_TANWEEN_OR_SUKUN = new Set<string>([
  ...SHORT_ORDER,
  ...TANWEEN_ORDER,
  SUKUN,
]);

const CONS = new Map<string, string>([
  ['ء', 'ʔ'],
  ['أ', 'ʔ'],
  ['إ', 'ʔ'],
  ['ؤ', 'ʔ'],
  ['ئ', 'ʔ'],
  ['ب', 'b'],
  ['ت', 't'],
  ['ث', 'θ'],
  ['ج', 'dʒ'],
  ['ح', 'ħ'],
  ['خ', 'x'],
  ['د', 'd'],
  ['ذ', 'ð'],
  ['ر', 'r'],
  ['ز', 'z'],
  ['س', 's'],
  ['ش', 'ʃ'],
  ['ص', 'sˤ'],
  ['ض', 'dˤ'],
  ['ط', 'tˤ'],
  ['ظ', 'ðˤ'],
  ['ع', 'ʕ'],
  ['غ', 'ɣ'],
  ['ف', 'f'],
  ['ق', 'q'],
  ['ك', 'k'],
  ['ل', 'l'],
  ['م', 'm'],
  ['ن', 'n'],
  ['ه', 'h'],
  ['و', 'w'],
  ['ي', 'j'],
  ['ة', 't'],
]);

const SUN = new Set('تثدذرزسشصضطظلن');
const EMPHATIC = new Set(['sˤ', 'dˤ', 'tˤ', 'ðˤ', 'q', 'lˤ']);
const BACKING_BEFORE = new Set(['x', 'ɣ', 'r']);

const VOWELS = new Set(['a', 'i', 'u', 'aː', 'iː', 'uː', 'ɑ', 'ɑː']);
const LONG = new Set(['aː', 'iː', 'uː', 'ɑː']);
const PHONE_SET = new Set<string>([...CONS.values(), ...VOWELS, 'lˤ']);

const PAUSE_PUNCT = '،,.؟?!:;؛…';

const LEXICON = new Map<string, string>([
  ['هذا', 'haːðaː'],
  ['هذه', 'haːðihi'],
  ['هذان', 'haːðaːni'],
  ['هذين', 'haːðajni'],
  ['هؤلاء', 'haːʔulaːʔi'],
  ['ذلك', 'ðaːlika'],
  ['ذلكم', 'ðaːlikum'],
  ['تلك', 'tilka'],
  ['لكن', 'laːkin'],
  ['لكنه', 'laːkinnahu'],
  ['لكنها', 'laːkinnahaː'],
  ['لكنني', 'laːkinnaniː'],
  ['لكني', 'laːkinniː'],
  ['أولئك', 'ʔulaːʔika'],
  ['هكذا', 'haːkaðaː'],
  ['الله', 'ʔallˤaːh'],
  ['والله', 'wallˤaːhi'],
  ['بالله', 'billaːhi'],
  ['لله', 'lillaːhi'],
  ['الرحمن', 'ʔarraħmaːn'],
  ['إله', 'ʔilaːh'],
  ['طه', 'tˤaːhaː'],
  ['داود', 'daːwuːd'],
  ['عمرو', 'ʕamr'],
  ['مئة', 'miʔa'],
  ['مائة', 'miʔa'],
]);

const PUNCTUATION = new Set([',', '.', '?', '!', ';', ':', '…']);

const PUNCT_MAP = new Map<string, string>([
  ['،', ','],
  [',', ','],
  ['.', '.'],
  ['؟', '?'],
  ['?', '?'],
  ['!', '!'],
  ['؛', ';'],
  [';', ';'],
  [':', ':'],
  ['…', '…'],
]);

/** A phone plus whether it is an optional case ending (droppable by the aligner). */
type PhonePair = [phone: string, optional: boolean];

type Letter = [ch: string, marks: Set<string>];

interface PhoneToken {
  p: string;
  word: number;
  stress: number;
  optional: boolean;
}

function firstMark(marks: Set<string>, order: readonly string[]): string | undefined {
  for (const mark of order) {
    if (marks.has(mark)) {
      return mark;
    }
  }
  return undefined;
}

function hasAny(marks: Set<string>, candidates: Set<string>): boolean {
  for (const mark of candidates) {
    if (marks.has(mark)) {
      return true;
    }
  }
  return false;
}

export function normalize(text: string): string {
  let out = text.normalize('NFC').replace(/ـ/g, ''); // tatweel
  out = out.replace(/["'«»“”()\[\]{}<>*_~`]/g, ' ');
  out = out.replace(/\s*-\s*/g, ' ');
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Splits text at pause punctuation.
 * Returns `[phrase, closingPunctuation]`, where punctuation is '' at the end.
 */
export function splitPhrases(text: string): Array<[string, string]> {
  const escaped = PAUSE_PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = normalize(text).split(new RegExp(`([${escaped}]+)`));
  const out: Array<[string, string]> = [];

  for (let i = 0; i < parts.length; i += 2) {
    const phrase = (parts[i] ?? '').trim();
    const punct = i + 1 < parts.length ? (parts[i + 1] ?? '')[0] ?? '' : '';

    if (phrase) {
      out.push([phrase, punct]);
    } else if (punct && out.length) {
      const previous = out[out.length - 1];
      out[out.length - 1] = [previous[0], previous[1] || punct];
    }
  }

  return out;
}

function letters(word: string): Letter[] {
  const out: Letter[] = [];
  for (const ch of word) {
    if (MARKS.has(ch) && out.length) {
      out[out.length - 1][1].add(ch);
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    // U+0621..U+064A covers the Arabic letters; U+0671 is alef wasla.
    if ((code >= 0x0621 && code <= 0x064a) || code === 0x0671) {
      out.push([ch, new Set()]);
    }
  }
  return out;
}

function stripMarks(text: string): string {
  let out = '';
  for (const ch of text) {
    if (!MARKS.has(ch)) {
      out += ch;
    }
  }
  return out;
}

/**
 * Phones of one diacritized word, plus whether it starts with hamzat al-wasl.
 */
function wordPhones(
  word: string,
  firstInPhrase: boolean,
  lastInPhrase: boolean
): [PhonePair[], boolean] {
  const bare = stripMarks(word);
  const lexical = LEXICON.get(bare);

  if (lexical !== undefined) {
    let seq: string[] = lexical.match(/dʒ|sˤ|dˤ|tˤ|ðˤ|lˤ|[a-zʔʕħθðʃɣχ]ː?/g) ?? [];
    if (bare.startsWith('ال') && !firstInPhrase) {
      seq = seq.slice(2);
    }
    if (
      lastInPhrase === false &&
      'aiu'.includes(lexical[lexical.length - 1]) &&
      seq.length > 1
    ) {
      return [
        seq.map((phone, index) => [phone, index === seq.length - 1] as PhonePair),
        bare.startsWith('ال'),
      ];
    }
    return [seq.map((phone) => [phone, false] as PhonePair), bare.startsWith('ال')];
  }

  const L = letters(word);
  if (!L.length) {
    return [[], false];
  }

  const out: PhonePair[] = [];
  let wasl = false;
  let i = 0;

  // Proclitics before a definite article: و ف ب ك ل + ال
  const pro: Letter[] = [];
  while (
    i < L.length - 2 &&
    'وفبك'.includes(L[i][0]) &&
    L[i + 1][0] === 'ا' &&
    L[i + 2][0] === 'ل' &&
    i === 0
  ) {
    pro.push(L[i]);
    i += 1;
    break;
  }

  let artL = false;
  if (i === 0 && L.length > 2 && L[0][0] === 'ل' && L[1][0] === 'ل' && !L[0][1].has(SUKUN)) {
    // لل = li + l (article)
    out.push(['l', false], ['i', false]);
    i = 1;
    artL = true;
  }

  for (const [c, marks] of pro) {
    const short =
      firstMark(marks, SHORT_ORDER) ?? (c !== 'ب' ? FATHA : KASRA);
    out.push([CONS.get(c) as string, false], [SHORT.get(short) ?? 'a', false]);
  }

  // Definite article
  if (
    !artL &&
    i < L.length - 1 &&
    'اٱ'.includes(L[i][0]) &&
    L[i + 1][0] === 'ل'
  ) {
    const next = i + 2 < L.length ? L[i + 2][0] : '';

    if (!pro.length) {
      wasl = true;
      if (firstInPhrase) {
        out.push(['ʔ', false], ['a', false]);
      }
    }

    i += 1; // skip the alif
    if (SUN.has(next)) {
      i += 1; // silent lam; the sun letter carries shadda
      if (L[i][0] !== 'ل' && !L[i][1].has(SHADDA)) {
        L[i][1].add(SHADDA);
      }
    } else {
      out.push(['l', false]);
      i += 1;
    }
  } else if (artL) {
    i = 1;
    const next = L.length > 2 ? L[2][0] : '';
    if (SUN.has(next) && next !== 'ل') {
      i = 2;
      if (!L[2][1].has(SHADDA)) {
        L[2][1].add(SHADDA);
      }
    } else {
      out.push(['l', false]);
      i = 2;
    }
  } else if (i === 0 && 'اٱ'.includes(L[0][0])) {
    // Other hamzat al-wasl (verbs, ism, ibn ...)
    wasl = true;
    const short = firstMark(L[0][1], SHORT_ORDER) ?? KASRA;
    if (firstInPhrase) {
      out.push(['ʔ', false], [SHORT.get(short) ?? 'i', false]);
    }
    i = 1;
  }

  const n = L.length;
  while (i < n) {
    const [c] = L[i];
    let marks = L[i][1];
    const last = i === n - 1;
    const next = i + 1 < n ? L[i + 1] : null;
    const prevV = out.length ? out[out.length - 1][0] : '';

    if (c === 'ا') {
      if (prevV === 'a' || prevV === 'ɑ') {
        out[out.length - 1] = ['aː', false];
      } else if (i === n - 1 && n > 1 && L[i - 1][0] === 'و') {
        // silent alif after plural waw (كتبوا)
      } else if (i && L[i - 1][1].has(FATHATAN)) {
        // silent
      } else {
        out.push(['aː', false]);
      }
      i += 1;
      continue;
    }

    if (c === 'آ') {
      out.push(['ʔ', false], ['aː', false]);
      i += 1;
      continue;
    }

    if (c === 'ى') {
      if (prevV === 'a' || prevV === 'ɑ' || !prevV) {
        if (out.length) {
          out[out.length - 1] = ['aː', false];
        } else {
          out.push(['aː', false]);
        }
      } else if (prevV === 'i') {
        out[out.length - 1] = ['iː', false];
      } else {
        out.push(['aː', false]);
      }
      i += 1;
      continue;
    }

    if (c === 'و' || c === 'ي') {
      const isLongCandidate = !hasAny(marks, SHORT_OR_TANWEEN_OR_SHADDA);
      if (isLongCandidate) {
        const longVowel = c === 'و' ? 'u' : 'i';
        const longPhone = c === 'و' ? 'uː' : 'iː';

        if (prevV === longVowel) {
          out[out.length - 1] = [longPhone, false];
          i += 1;
          continue;
        }
        if ((prevV === 'a' || prevV === 'ɑ') && marks.has(SUKUN)) {
          out.push([CONS.get(c) as string, false]); // diphthong aw / aj
          i += 1;
          continue;
        }
        if (
          (!prevV || VOWELS.has(prevV)) &&
          !marks.has(SUKUN) &&
          marks.size === 0 &&
          !VOWELS.has(prevV)
        ) {
          out.push([longPhone, false]);
          i += 1;
          continue;
        }
      }
    }

    let cons: string | undefined;
    if (c === 'ة') {
      if (lastInPhrase) {
        i += 1; // pausal: ...a(h)
        continue;
      }
      cons = 't';
    } else {
      cons = CONS.get(c);
    }

    if (cons === undefined) {
      i += 1;
      continue;
    }

    out.push([cons, false]);

    if (
      'أإ'.includes(c) &&
      !hasAny(marks, SHORT_OR_TANWEEN_OR_SUKUN) &&
      next !== null &&
      !'اوي'.includes(next[0])
    ) {
      marks = new Set(marks);
      marks.add(c === 'إ' ? KASRA : FATHA);
    }

    if (marks.has(SHADDA)) {
      out.push([cons, false]);
    }
    if (marks.has(DAGGER)) {
      out.push(['aː', false]);
    }

    const tanweenMark = firstMark(marks, TANWEEN_ORDER);
    const shortMark = firstMark(marks, SHORT_ORDER);

    if (tanweenMark) {
      const vowel = TANWEEN.get(tanweenMark) as string;
      if (lastInPhrase) {
        if (vowel === 'a' && c !== 'ة') {
          out.push(['aː', false]);
        }
      } else {
        out.push([vowel, true], ['n', true]);
      }
    } else if (shortMark) {
      const vowel = SHORT.get(shortMark) as string;
      if (!(last && lastInPhrase)) {
        out.push([vowel, last]); // pausal: final short vowel dropped
      }
    }

    i += 1;
  }

  return [out, wasl];
}

function emphasis(seq: string[]): string[] {
  const out = seq.slice();
  for (let k = 0; k < out.length; k++) {
    const p = out[k];
    if (p !== 'a' && p !== 'aː') {
      continue;
    }
    const prev = k > 0 ? out[k - 1] : '';
    const next = k + 1 < out.length ? out[k + 1] : '';
    if (EMPHATIC.has(prev) || BACKING_BEFORE.has(prev) || EMPHATIC.has(next)) {
      out[k] = p === 'a' ? 'ɑ' : 'ɑː';
    }
  }
  return out;
}

/** Index of the stressed vowel of one word, by MSA syllable weight. */
function syllableStress(phones: string[]): number | null {
  const vowelIndexes: number[] = [];
  for (let k = 0; k < phones.length; k++) {
    if (VOWELS.has(phones[k])) {
      vowelIndexes.push(k);
    }
  }
  if (!vowelIndexes.length) {
    return null;
  }

  const syllables: Array<[index: number, weight: number]> = [];
  for (let j = 0; j < vowelIndexes.length; j++) {
    const k = vowelIndexes[j];
    let coda =
      j + 1 < vowelIndexes.length
        ? vowelIndexes[j + 1] - k - 2
        : phones.length - k - 1;
    if (coda < 0) {
      coda = 0;
    }

    const isLong = LONG.has(phones[k]);
    let weight: number;
    if (!isLong && coda === 0) {
      weight = 1;
    } else if ((isLong ? 1 : 0) + coda === 1) {
      weight = 2;
    } else {
      weight = 3;
    }
    syllables.push([k, weight]);
  }

  if (syllables.length === 1) {
    return syllables[0][0];
  }
  if (syllables[syllables.length - 1][1] === 3) {
    return syllables[syllables.length - 1][0];
  }
  if (
    syllables[syllables.length - 2][1] >= 2 ||
    syllables.length === 2
  ) {
    return syllables[syllables.length - 2][0];
  }
  return syllables[syllables.length - 3][0];
}

/**
 * Diacritized Arabic text -> phoneme symbols, token IDs, and parallel stress.
 * Throws when there is nothing pronounceable (e.g. Latin-only text).
 */
export function arabicPhonemize(
  text: string,
  symbolToId: ReadonlyMap<string, number>
): Phonemized {
  const parts = splitPhrases(text);
  if (!parts.length) {
    throw new Error('NothingToPronounce');
  }

  const phones: PhoneToken[] = [{ p: '^', word: -1, stress: 0, optional: false }];
  let wordIndex = 0;

  for (const [phrase, punct] of parts) {
    const words = phrase.split(/\s+/).filter(Boolean);
    const perWord: Array<{ seq: PhonePair[]; wasl: boolean }> = [];

    for (let j = 0; j < words.length; j++) {
      const [seq, wasl] = wordPhones(words[j], j === 0, j === words.length - 1);
      perWord.push({ seq, wasl });
    }

    // Elision across words: wasl after a long vowel shortens it; after a
    // consonant add a helping vowel.
    for (let j = 1; j < perWord.length; j++) {
      if (perWord[j].wasl && perWord[j - 1].seq.length) {
        const previous = perWord[j - 1].seq;
        const lastPhone = previous[previous.length - 1][0];

        if (LONG.has(lastPhone)) {
          const shortened: Record<string, string> = {
            'aː': 'a',
            'iː': 'i',
            'uː': 'u',
            'ɑː': 'ɑ',
          };
          previous[previous.length - 1] = [shortened[lastPhone], false];
        } else if (!VOWELS.has(lastPhone)) {
          const bare = stripMarks(words[j - 1]);
          const helper = ['هم', 'أنتم', 'لكم', 'عليهم', 'بكم', 'منهم'].includes(bare)
            ? 'u'
            : bare === 'من'
              ? 'a'
              : 'i';
          previous.push([helper, false]);
        } else if (previous[previous.length - 1][1]) {
          // The case vowel carries the liaison: no longer optional.
          previous[previous.length - 1] = [lastPhone, false];
        }
      }
    }

    // Dark lām in الله after a preceding kasra.
    for (let j = 1; j < perWord.length; j++) {
      const previous = perWord[j - 1].seq;
      if (
        stripMarks(words[j]) === 'الله' &&
        previous.length &&
        previous[previous.length - 1][0] === 'i'
      ) {
        perWord[j].seq = perWord[j].seq.map(
          ([phone, optional]) => [phone === 'lˤ' ? 'l' : phone, optional] as PhonePair
        );
      }
    }

    for (let j = 0; j < perWord.length; j++) {
      const seq = perWord[j].seq;
      if (!seq.length) {
        continue;
      }

      const processPhones = emphasis(seq.map(([phone]) => phone));
      const stressed = syllableStress(processPhones);

      if (j) {
        phones.push({ p: ' ', word: -1, stress: 0, optional: false });
      }

      for (let k = 0; k < processPhones.length; k++) {
        phones.push({
          p: processPhones[k],
          word: wordIndex,
          stress: k === stressed ? 1 : 0,
          optional: seq[k][1],
        });
      }
      wordIndex += 1;
    }

    phones.push({ p: punct || ' ', word: -1, stress: 0, optional: false });
  }

  if (phones.length && phones[phones.length - 1].p === ' ') {
    phones.pop();
  }
  phones.push({ p: '$', word: -1, stress: 0, optional: false });

  const symbols: string[] = [];
  const stress: number[] = [];

  for (const phone of phones) {
    let symbol: string;
    if (phone.p === '^') {
      symbol = '<bos>';
    } else if (phone.p === '$') {
      symbol = '<eos>';
    } else if (phone.p === ' ') {
      symbol = '<sp>';
    } else if (phone.word < 0) {
      symbol = PUNCT_MAP.get(phone.p) ?? ',';
    } else {
      symbol = phone.p;
    }

    if (
      PUNCTUATION.has(symbol) &&
      symbols.length &&
      PUNCTUATION.has(symbols[symbols.length - 1])
    ) {
      continue;
    }
    if (
      PUNCTUATION.has(symbol) &&
      symbols.length &&
      symbols[symbols.length - 1] === '<sp>'
    ) {
      symbols.pop();
      stress.pop();
    }

    symbols.push(symbol);
    stress.push(phone.stress);
  }

  if (!symbols.length || !symbols.some((symbol) => PHONE_SET.has(symbol))) {
    throw new Error('NothingToPronounce');
  }

  const unknownId = symbolToId.get('<unk>') ?? 4;
  const ids = symbols.map((symbol) => symbolToId.get(symbol) ?? unknownId);

  return { symbols, ids, stress };
}
