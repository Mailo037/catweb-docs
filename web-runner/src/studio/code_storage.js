/**
 * Where the browser keeps what people wrote as code and no block can hold: comments, formulas
 * and unfinished lines. Every site has an entry of its own, so windows with other sites are
 * never in the way.
 */

import { CODE, keepSite, listSites, newSiteId, readSite } from '../model/library.js';
import { toast } from '../ui/dialog.js';
import { copyText, storage } from '../ui/dom.js';

/** Entries of sites that are gone. The newest stay, because a site can come back from a file. */
const MAX_LEFT = 20;

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * What SourceCache needs to know of the browser.
 * @param {import('../app.js').CatWebRunnerApp} studio
 */
export function codeStorage(studio) {
  /** Somebody has heard that there is no room, and nothing could be saved since */
  let told = false;

  /** Every key with the entry behind it, the newest first. */
  const entries = () => storage.keys(CODE).map((key) => ({ key, site: key.slice(CODE.length), text: storage.get(key) }))
    .sort((a, b) => (parse(b.text)?.time ?? 0) - (parse(a.text)?.time ?? 0));

  /** Removes entries of sites that nobody can open any more. False when there are none. */
  const makeRoom = (most) => {
    if (storage.keys(CODE).length <= most) return false;
    const { documents } = studio;
    const sites = new Set([documents.id, parse(documents.last.seen)?.id, documents.last.other()?.id, ...listSites().map(({ id }) => id)]);
    const gone = entries().filter(({ site }) => !sites.has(site)).slice(most);
    for (const { key } of gone) storage.remove(key);
    return gone.length > 0;
  };

  const tell = () => {
    if (told) return;
    told = true;
    const { documents, editors } = studio;
    // If there is no room for the site either, that would be a second message on top of this one
    documents.remember();
    if (documents._warned) {
      toast('This browser has no room to remember the site and your code. Save the site as a file and copy the code.', { kind: 'problem', action: { label: 'Save', run: () => documents.saveFile() } });
    } else {
      toast('This browser has no room to remember your comments and unfinished code', { kind: 'problem', action: { label: 'Copy the code', run: () => copyText(editors.code.editor.text) } });
    }
  };

  return {
    load: (site) => storage.get(CODE + site),

    save(site, text) {
      const isNew = storage.get(CODE + site) === null;
      if (text === null) storage.remove(CODE + site);
      else if (!storage.set(CODE + site, text) && !(makeRoom(0) && storage.set(CODE + site, text))) {
        tell();
        return false;
      }
      told = false;
      if (isNew) makeRoom(MAX_LEFT);
      return true;
    },

    others: (site) => entries().filter((entry) => entry.site !== site).map((entry) => entry.text),

    /** The other window keeps the site, and this one goes on with a site of its own. */
    split() {
      const { documents } = studio;
      const { id } = documents;
      const last = documents.last.other() ?? parse(documents.last.seen);
      // The texts of the other window need their site in the list, or nobody finds them again
      if (readSite(id) === null && !(last?.id === id && last.json && keepSite({ id, name: last.name, json: last.json }))) {
        tell();
        return;
      }
      documents.id = newSiteId();
      studio.sources.moveTo(documents.id);
      documents.changed();
    }
  };
}
