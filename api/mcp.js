import { answerMcp } from '../hosting/service.js';
import { SITE_URL } from '../site/pages.js';

export default { fetch: (request) => answerMcp(request, SITE_URL) };
