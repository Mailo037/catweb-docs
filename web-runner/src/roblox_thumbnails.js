/** Where the pictures of Roblox are. Only IDs are sent, without a login. */

export const ROBLOX = 'https://thumbnails.roblox.com/v1';
/** RoProxy passes the same question on to Roblox, and lets browsers ask, which Roblox doesn't. */
export const PROXY = 'https://thumbnails.roproxy.com/v1';

/** Asks Roblox for one kind of picture: a Map of ID → address. What isn't ready yet is asked for again, and has '' in the end. */
async function thumbnails(address, ids) {
  const found = new Map();
  let open = ids;
  for (let i = 0; open.length && i < 4; i++) {
    if (i) await new Promise((done) => setTimeout(done, 400 * i));
    const answer = await fetch(address(open.join(',')), { signal: AbortSignal.timeout(10000), credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!answer.ok) throw new Error(`Roblox answered ${answer.status}`);
    const { data } = await answer.json();
    for (const { targetId, state, imageUrl } of data) if (state === 'Completed' && imageUrl) found.set(String(targetId), imageUrl);
    open = data.filter(({ state }) => state === 'Pending').map(({ targetId }) => String(targetId));
  }
  for (const id of open) found.set(id, '');
  return found;
}

/**
 * @param {string[]} ids - Digits, or "avatar:" with digits
 * @param {string} [api] - ROBLOX, or PROXY in a browser
 * @returns {Promise<Record<string, string>>} ID → address of the picture, '' when Roblox is still drawing it
 */
export async function askRoblox(ids, api = ROBLOX) {
  const images = ids.filter((id) => !id.startsWith('avatar:'));
  const people = ids.filter((id) => id.startsWith('avatar:')).map((id) => id.slice(7));
  const [pictures, faces] = await Promise.all([
    images.length ? thumbnails((list) => `${api}/assets?assetIds=${list}&size=420x420&format=Png&isCircular=false`, images) : new Map(),
    people.length ? thumbnails((list) => `${api}/users/avatar-headshot?userIds=${list}&size=420x420&format=Png&isCircular=false`, people) : new Map()
  ]);
  return { ...Object.fromEntries(pictures), ...Object.fromEntries([...faces].map(([id, url]) => [`avatar:${id}`, url])) };
}
