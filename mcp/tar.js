/**
 * A folder as one file, so that an AI app can send and get a whole page with one command:
 *   tar -cf - -C shop . | curl -s --data-binary @- …/api/page
 * Nothing in here needs Node.js.
 */
const BLOCK = 512;
const utf8 = new TextEncoder();
const textOf = (bytes) => new TextDecoder().decode(bytes);
/** A text in the header ends at the first zero. */
const field = (bytes, from, length) => textOf(bytes.subarray(from, from + length)).split('\0')[0];

export const isTar = (bytes) => bytes.length >= BLOCK && field(bytes, 257, 5) === 'ustar';
export const isGzip = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

/**
 * @param {Uint8Array} bytes
 * @param {(name: string) => boolean} isWanted
 * @returns {Record<string, string>} The texts of the files
 */
export function readTar(bytes, isWanted) {
  const files = {};
  let longName = null;
  for (let at = 0; at + BLOCK <= bytes.length && bytes[at];) {
    const size = parseInt(field(bytes, at + 124, 12).trim() || '0', 8);
    if (!(size >= 0)) break;
    const type = field(bytes, at + 156, 1) || '0';
    const content = bytes.subarray(at + BLOCK, at + BLOCK + size);
    // The older kind of GNU has other things where the folder would stand
    const folder = bytes[at + 262] === 0 ? field(bytes, at + 345, 155) : '';
    const shortName = `${folder && `${folder}/`}${field(bytes, at, 100)}`;
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    // Names that are long or not English stand in an entry of their own before the file
    if (type === 'L') longName = textOf(content).split('\0')[0];
    else if (type === 'x') longName = /^\d+ path=(.*)$/m.exec(textOf(content))?.[1] ?? longName;
    else {
      const name = (longName ?? shortName).replace(/^(\.\/)+/, '');
      longName = null;
      if (type === '0' && isWanted(name)) files[name] = textOf(content);
    }
  }
  return files;
}

/** @param {Record<string, string>} files - Names of up to 100 bytes, longer ones get an entry for the name */
export function writeTar(files) {
  const parts = [];
  const add = (name, content, type) => {
    const header = new Uint8Array(BLOCK);
    const put = (text, at) => header.set(utf8.encode(text), at);
    header.set(utf8.encode(name).subarray(0, 100), 0);
    put('0000644\0' + '0000000\0' + '0000000\0', 100);
    put(`${content.length.toString(8).padStart(11, '0')}\0`, 124);
    put(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136);
    put(' '.repeat(8), 148);
    put(`${type}`, 156);
    put('ustar\0' + '00', 257);
    put(`${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148);
    parts.push(header, content, new Uint8Array((BLOCK - (content.length % BLOCK)) % BLOCK));
  };
  for (const [name, text] of Object.entries(files)) {
    const long = utf8.encode(`${name}\0`);
    if (long.length > 100) add('././@LongLink', long, 'L');
    add(name, utf8.encode(text), '0');
  }
  parts.push(new Uint8Array(2 * BLOCK));
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
  return all;
}
