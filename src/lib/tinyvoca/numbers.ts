/**
 * Port of tiny-voca-arabic `code/numbers.py`.
 *
 * The original relies on the CATT diacritizer afterwards to vowel these words.
 * We skip CATT (DeepSeek emits diacritized Arabic), so the tables below are
 * already fully vowelled. That keeps numbers pronounceable by the rule-based
 * front end.
 */

const ONES = [
  'صِفْر',
  'وَاحِد',
  'اِثْنَان',
  'ثَلَاثَة',
  'أَرْبَعَة',
  'خَمْسَة',
  'سِتَّة',
  'سَبْعَة',
  'ثَمَانِيَة',
  'تِسْعَة',
];

const TEENS = [
  'عَشَرَة',
  'أَحَدَ عَشَرَ',
  'اِثْنَا عَشَرَ',
  'ثَلَاثَةَ عَشَرَ',
  'أَرْبَعَةَ عَشَرَ',
  'خَمْسَةَ عَشَرَ',
  'سِتَّةَ عَشَرَ',
  'سَبْعَةَ عَشَرَ',
  'ثَمَانِيَةَ عَشَرَ',
  'تِسْعَةَ عَشَرَ',
];

const TENS = [
  '',
  '',
  'عِشْرُونَ',
  'ثَلَاثُونَ',
  'أَرْبَعُونَ',
  'خَمْسُونَ',
  'سِتُّونَ',
  'سَبْعُونَ',
  'ثَمَانُونَ',
  'تِسْعُونَ',
];

const HUNDREDS = [
  '',
  'مِائَة',
  'مِئَتَان',
  'ثَلَاثُمِائَة',
  'أَرْبَعُمِائَة',
  'خَمْسُمِائَة',
  'سِتُّمِائَة',
  'سَبْعُمِائَة',
  'ثَمَانُمِائَة',
  'تِسْعُمِائَة',
];

// (value, singular, dual, plural for 3-10)
const SCALES: ReadonlyArray<readonly [number, string, string, string]> = [
  [1_000_000_000, 'مِلْيَار', 'مِلْيَارَان', 'مِلْيَارَات'],
  [1_000_000, 'مِلْيُون', 'مِلْيُونَان', 'مَلَايِين'],
  [1_000, 'أَلْف', 'أَلْفَان', 'آلَاف'],
];

const INDIC_DIGITS = new Map<string, string>([
  ...'٠١٢٣٤٥٦٧٨٩'.split('').map((ch, i) => [ch, String(i)] as const),
  ...'۰۱۲۳۴۵۶۷۸۹'.split('').map((ch, i) => [ch, String(i)] as const),
]);

function belowThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;

  if (hundreds) {
    parts.push(HUNDREDS[hundreds]);
  }

  if (rest) {
    if (rest < 10) {
      parts.push(ONES[rest]);
    } else if (rest < 20) {
      parts.push(TEENS[rest - 10]);
    } else {
      const tens = Math.floor(rest / 10);
      const ones = rest % 10;
      parts.push(ones ? `${ONES[ones]} و${TENS[tens]}` : TENS[tens]);
    }
  }

  return parts.join(' و');
}

function numberWords(n: number): string {
  if (n === 0) {
    return ONES[0];
  }
  if (n >= 1_000_000_000_000) {
    return String(n)
      .split('')
      .map((digit) => ONES[Number(digit)])
      .join(' ');
  }

  const parts: string[] = [];
  let rest = n;

  for (const [value, one, two, few] of SCALES) {
    const count = Math.floor(rest / value);
    rest %= value;
    if (!count) {
      continue;
    }
    if (count === 1) {
      parts.push(one);
    } else if (count === 2) {
      parts.push(two);
    } else if (count <= 10) {
      parts.push(`${belowThousand(count)} ${few}`);
    } else {
      parts.push(`${belowThousand(count)} ${one}`);
    }
  }

  if (rest) {
    parts.push(belowThousand(rest));
  }

  return parts.join(' و');
}

const NUMBER_PATTERN = /(-?)(\d{1,3}(?:[,٬]\d{3})+|\d+)(?:[.٫](\d+))?(\s*[%٪])?/g;

/**
 * Reads Western and Arabic-Indic digits as Modern Standard Arabic words,
 * handling thousands separators, decimals, percent, and a leading minus.
 */
export function expandNumbers(text: string): string {
  const normalized = text.replace(/[٠-٩۰-۹]/g, (ch) => INDIC_DIGITS.get(ch) ?? ch);

  const expanded = normalized.replace(
    NUMBER_PATTERN,
    (_match, sign: string, whole: string, fraction: string | undefined, percent: string | undefined) => {
      let spoken = numberWords(Number.parseInt(whole.replace(/[,٬]/g, ''), 10));

      if (fraction) {
        spoken +=
          ' فَاصِلَة ' +
          (fraction.startsWith('0')
            ? fraction
                .split('')
                .map((digit) => ONES[Number(digit)])
                .join(' ')
            : numberWords(Number.parseInt(fraction, 10)));
      }

      if (sign) {
        spoken = 'سَالِب ' + spoken;
      }
      if (percent) {
        spoken += ' فِي المِئَة';
      }

      return ` ${spoken} `;
    }
  );

  return expanded.replace(/[ \t]+/g, ' ').trim();
}
