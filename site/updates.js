/**
 * The posts of the CatWeb Discord in guild/json: changelogs, news and sneak peeks. The MCP server
 * searches them, so it can tell when something came out.
 */

export const CHANNELS = ['changelogs', 'news', 'sneak-peeks'];
/** The first line of a post about a new version: 1 is the version, 2 what follows it. */
export const RELEASE = /^(?:\*\*\s*|@Original Tester version )(v[-\d.π]+)(?:\s*\*\*| released)[ \t]*(.*)\n?/;

const LONGEST_QUOTE = 200;
/** The preview of a link to Discord is an advert for Discord. */
const DISCORD = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\//;

/** The day as the export and guild/*.md have it. */
const dayOf = (timestamp) => timestamp.slice(0, 10);
const shorten = (text) => (text.length > LONGEST_QUOTE ? `${text.slice(0, text.lastIndexOf(' ', LONGEST_QUOTE))} …` : text);

/**
 * Leaves out everything that is not about CatWeb itself: who reacted, roles, pictures of people.
 * @param {object[]} exports - One file of guild/json for each channel
 */
export function collectUpdates(exports) {
  const all = exports.flatMap(({ guild, channel, messages }) => messages.map((message) => ({
    message,
    channel: channel.name,
    url: `https://discord.com/channels/${guild.id}/${channel.id}/${message.id}`,
    text: (message.content || message.forwardedMessage?.content || '').trim()
  })));
  const byId = new Map(all.map((post) => [post.message.id, post]));
  return {
    // Whatever is newer than the oldest file may be missing
    until: exports.map(({ exportedAt }) => dayOf(exportedAt)).sort()[0],
    posts: all.sort((a, b) => Date.parse(a.message.timestamp) - Date.parse(b.message.timestamp)).map(({ message, channel, url, text }) => {
      const version = channel === 'changelogs' ? RELEASE.exec(text)?.[1] : undefined;
      const answered = message.type === 'Reply' ? byId.get(message.reference?.messageId) : undefined;
      const links = message.embeds.filter((embed) => embed.url && embed.title && !DISCORD.test(embed.url)).map((embed) => ({ title: embed.title, about: shorten(embed.description ?? ''), url: embed.url }));
      return {
        date: dayOf(message.timestamp),
        channel,
        ...(version && { version }),
        author: message.author.name,
        text,
        ...(links.length && { links }),
        ...(message.attachments.length && { files: message.attachments.length }),
        ...(answered && { reply_to: { date: dayOf(answered.message.timestamp), text: shorten(answered.text), url: answered.url } }),
        url
      };
    })
  };
}
