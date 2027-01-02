/** The documents of the website, in the order of the sidebar. A file that is not there is left out. */
export const GITHUB_PAGES = 'https://mailo037.github.io/catweb-docs/';
const { CATWEB_SITE_URL: chosen, VERCEL_PROJECT_PRODUCTION_URL: vercel } = process.env;
/** Where the website is. Vercel says its address itself, anything else can set CATWEB_SITE_URL. */
export const SITE_URL = chosen ? `${chosen.replace(/\/+$/, '')}/` : vercel ? `https://${vercel}/` : GITHUB_PAGES;
export const REPO_URL = 'https://github.com/Mailo037/catweb-docs';

/**
 * id      how the MCP server calls the document
 * slug    name of the page: docs/<slug>.html
 * icon    one of web-runner/src/ui/icons.js
 * catweb  examples marked as Python are CatWeb Code
 * weight  how much a match counts in the search, 1 when left out
 */
export const PAGES = [
  { group: 'Build', id: 'CatDocs', slug: 'catdocs', icon: 'page', file: 'game/CatDocs.md', title: 'Reference', about: 'How CatWeb works: elements, blocks, properties and limits' },
  { group: 'Build', id: 'UIGPT', slug: 'uigpt', icon: 'frame', file: 'game/UIGPT.md', title: 'UI JSON', about: 'Every element and its keys, layout and design' },
  { group: 'Build', id: 'JSONScript', slug: 'jsonscript', icon: 'script', file: 'game/JSONScript.md', title: 'Script JSON', about: 'The exact form of every event and action' },
  { group: 'Build', id: 'Assets', slug: 'assets', icon: 'image', file: 'game/Assets.md', title: 'Assets and patterns', about: 'Icons, sounds and components to copy' },
  { group: 'Build', id: 'Code', slug: 'code', icon: 'code', file: 'docs/CODE.md', title: 'CatWeb Code', about: 'Scripts as text, for the Web Runner', catweb: true },
  { group: 'Build', id: 'ScriptCommands', slug: 'script-commands', icon: 'code', file: 'docs/SCRIPT_COMMANDS.md', title: 'Script commands', about: 'Every command, event and property of a script on one page', catweb: true },
  { group: 'Build', id: 'CatWebApp', slug: 'browser-and-editor', icon: 'page', file: 'game/CatWebApp.md', title: 'Browser and editor', about: 'Where things are in CatWeb: editor, import, Discover, settings and keyboard shortcuts', weight: 0.7 },
  { group: 'AI and tools', id: 'Agents', slug: 'agents', icon: 'info', file: 'AGENTS.md', title: 'Start for AI agents', about: 'The rules that matter, on one page' },
  { group: 'AI and tools', id: 'PageCode', slug: 'page-code', icon: 'code', file: 'docs/PAGE_CODE.md', title: 'Page code', about: 'Whole pages as short text, made for AI apps', catweb: true },
  { group: 'AI and tools', id: 'Design', slug: 'design', icon: 'frame', file: 'skills/catweb-design/SKILL.md', title: 'Design', about: 'Rules for pages that look good, as a skill for AI apps', weight: 0.4 },
  { group: 'AI and tools', id: 'DesignKit', slug: 'design-kit', icon: 'insert', file: 'skills/catweb-design/KIT.md', title: 'Design kit', about: 'Ready blocks in page code: bar, cards, offers, form, dialog, feed, panel', catweb: true, weight: 0.4 },
  { group: 'AI and tools', id: 'MCP', slug: 'mcp', icon: 'terminal', file: 'mcp/README.md', title: 'MCP server', about: 'Connect the docs, templates and changelogs to your AI app', weight: 0.4 },
  { group: 'AI and tools', id: 'AI_API', slug: 'ai-api', icon: 'json', file: 'docs/AI_API.md', title: 'Render API', about: 'Check and draw pages from code', weight: 0.4 },
  { group: 'More', id: 'Library', slug: 'add-a-template', icon: 'insert', file: 'library/README.md', title: 'Add a template', about: 'Share your own page or script', weight: 0.4 },
  { group: 'More', id: 'Changelog', slug: 'changelog', icon: 'restart', file: 'guild/changelogs.md', title: 'Changelog', about: 'What changed in each CatWeb version', kind: 'changelog', weight: 0.4 }
];
