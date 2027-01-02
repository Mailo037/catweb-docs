/**
 * Text as numbers, which Roblox doesn't censor: the code of the "Text Encoder/Decoder" in
 * library/text-encoder-decoder. Its function d(code) makes the text out of it again in the game.
 *
 * A code is the number of each character with a 0 in front of, between and behind them. The older
 * decoder in game/Assets.md has "()" as one character, so its numbers from "(" on are others.
 */

/** The script a page needs for these codes. */
export const DECODER = { name: 'd', upload_code: 'RlBByg', title: 'Text Encoder/Decoder', author: '@StudioCompile' };

/** What the template has where no character is. */
const NOTHING = '!!';
/** In the order of their numbers, as in the template. */
const CHARACTERS = [
  ' ',
  ...String.raw`! " # $ % ' ( ) + , - . / { | } @ ~ → ’ — & : ; ? = A B C D E F G H I J K L M N O P Q R S T U V W X Y Z [ \ ] ^ _`.split(' '), '`',
  ...'< > * a b c d e f g h i j k l m n o p q r s t u v w x y z 1 2 3 4 5 6 7 8 9 0'.split(' '),
  ...'⌦ € ƒ „ … † ‡ ˆ ‰ Š ‹ Œ Ž ‘ !! “ ” • – !! ˜ ™ š › œ ž Ÿ ¡ ¢ £ ¤ ¥ ¦ § ¨ © ª « ¬ ® ¯ ° ± ² ³ ´ µ ¶ · ¸ ¹ º » ¼ ½ ¾ ¿'.split(' '),
  ...'À Á Â Ã Ä Å Æ Ç È É Ê Ë Ì Í Î Ï Ð Ñ Ò Ó Ô Õ Ö × Ø Ù Ú Û Ü Ý Þ ß à á â ã ä å æ ç è é ê ë ì í î ï ð ñ ò ó ô õ ö ÷ ø ù ú û ü ý þ ÿ'.split(' '),
  '\n'
];
/** All numbers without a 0. There are more of them than characters. */
const NUMBERS = Array.from({ length: 499 }, (_, i) => String(i + 1)).filter((number) => !number.includes('0'));
/** The decoder replaces this one last and has no character for it, so nothing is left of it. */
const GAP = NUMBERS.at(-1);

const numberOf = new Map(CHARACTERS.map((character, i) => [character, NUMBERS[i]]).filter(([character]) => character !== NOTHING));
const characterOf = new Map([...numberOf].map(([character, number]) => [number, character]));
characterOf.set(GAP, '');

/** Every character that has a number, also the percent sign, which encodeText refuses. */
export const SUPPORTED = [...numberOf.keys()];

const join = (numbers) => (numbers.length ? `0${numbers.join('0')}0` : '0');

/** What the function d of the template makes of a code, step by step. */
export function decoded(code) {
  let data = code.split('0').join('\f\f');
  // The table of the template has the percent sign twice
  NUMBERS.forEach((number, i) => { data = data.split(`\f${number}\f`).join(CHARACTERS[i] === '%' ? '%%' : CHARACTERS[i] ?? ''); });
  return data.slice(1, -1);
}

/** A character for a message. Most of those without a number can't be seen. */
function nameOf(character) {
  const code = `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  if (character === '\t') return 'tab';
  return /^[\p{C}\p{Z}\p{M}]$/u.test(character) ? code : `${character} (${code})`;
}

/**
 * Turns text into a code for the function d.
 * @param {string} text
 * @returns {string}
 * @throws {Error} Names the characters that the decoder can't show
 */
export function encodeText(text) {
  const characters = [...text.replace(/\r\n/g, '\n')];
  const unknown = [...new Set(characters)].filter((character) => !numberOf.has(character));
  if (unknown.length) throw new Error(`The code has no number for: ${unknown.map(nameOf).join(', ')}`);
  // The template writes it as %%, and a code can't hold a plain character
  if (characters.includes('%')) throw new Error('The decoder shows % twice, as %%. Leave it out of the code and add it as plain text: d("…") + "%"');

  const code = join(characters.map((character) => numberOf.get(character)));
  if (decoded(code) === characters.join('')) return code;
  // The decoder replaces one number after the other. A 123 in the text that is ready while later
  // numbers are still beside it looks like the number 123 then, so its digits are kept apart
  const apart = characters.join('').replace(/\d{3,}/g, (digits) => [...digits].join('\0'));
  return join([...apart].map((character) => numberOf.get(character) ?? GAP));
}

/** Is this a code with something in it? A lone 0 is more likely to be a number. */
export function isCode(text) {
  if (!/^0[1-9]\d*0$/.test(text)) return false;
  try {
    return decodeText(text) !== '';
  } catch {
    return false;
  }
}

/**
 * The way back.
 * @param {string} code
 * @returns {string}
 * @throws {Error} When it is no such code
 */
export function decodeText(code) {
  const digits = code.trim();
  if (!/^0(?:[1-9]{1,3}0)*$/.test(digits)) throw new Error('This is no code. A code only has digits, begins and ends with 0, and has a single 0 between its numbers, such as 0330690910');
  const numbers = digits.split('0').slice(1, -1);
  const unknown = [...new Set(numbers)].filter((number) => !characterOf.has(number));
  if (unknown.length) throw new Error(`This is no code of the "${DECODER.title}": no character has the number ${unknown.join(', ')}`);
  return numbers.map((number) => characterOf.get(number)).join('');
}
