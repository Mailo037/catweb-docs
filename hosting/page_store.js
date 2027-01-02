import { getCache } from '@vercel/functions';
import { Pages } from '../mcp/pages.js';
import { SITE_URL } from '../site/pages.js';

/** The pages AI apps work on, in the cache of Vercel. It forgets them after a day, or earlier when it is full. */
export const pages = new Pages(getCache({ namespace: 'catweb-page' }), SITE_URL);
