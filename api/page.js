import { pages } from '../hosting/page_store.js';
import { answerPage } from '../hosting/service.js';

export default { fetch: (request) => answerPage(request, pages) };
