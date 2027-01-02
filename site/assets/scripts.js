/** The scripts of a template: as code or as blocks, and only their beginning until somebody wants all of it. */
import { DocumentIndex, keyOf } from '../../web-runner/src/model/document.js';
import { eventEl } from '../../web-runner/src/studio/block_view.js';
import { h, storage } from '../../web-runner/src/ui/dom.js';
import { scrollFrame } from '../../web-runner/src/ui/scroll_frame.js';

const KEPT = 'catweb-docs:script-view';
/** Blocks are drawn until they are a bit higher than what is shown of them */
const ENOUGH = 700;

const sections = [...document.querySelectorAll('.script')];
let loading = null;
const load = () => (loading ??= fetch('content.json').then((answer) => (answer.ok ? answer.json() : Promise.reject(new Error(answer.status)))).then((json) => new DocumentIndex(json)));

/** @param {boolean} all - Otherwise only as many as can be seen */
function draw(section, index, all) {
  const box = section.querySelector('.stacks-in');
  const events = index.scripts[Number(section.dataset.script)]?.content ?? [];
  const context = { index, keyOf, preview: true };
  while (box.children.length < events.length && (all || box.offsetHeight < ENOUGH)) box.append(eventEl(events[box.children.length], context));
  section.querySelector('.stacks').classList.toggle('is-long', box.offsetHeight > 480 || box.children.length < events.length);
}

async function show(view) {
  for (const section of sections) {
    section.dataset.view = view;
    for (const button of section.querySelectorAll('[data-view-as]')) button.setAttribute('aria-pressed', String(button.dataset.viewAs === view));
  }
  if (view !== 'blocks') return;
  try {
    const index = await load();
    for (const section of sections) draw(section, index, section.classList.contains('is-open'));
  } catch {
    loading = null;
    for (const section of sections) section.querySelector('.stacks-in').textContent = 'The blocks could not be loaded.';
  }
}

for (const section of sections) {
  const stacks = h('div.stacks', null, h('div.stacks-in', { inert: true }));
  section.querySelector('.code').after(stacks);
  scrollFrame(stacks, { sideways: true });
  section.addEventListener('click', async (e) => {
    const { viewAs } = e.target.closest('[data-view-as]')?.dataset ?? {};
    if (viewAs) {
      // What is pressed stays where it is, though the scripts above it get another height
      const before = section.getBoundingClientRect().top;
      storage.set(KEPT, viewAs);
      await show(viewAs);
      document.getElementById('content').scrollTop += section.getBoundingClientRect().top - before;
      return;
    }
    const more = e.target.closest('.show-all');
    if (!more) return;
    const open = section.classList.toggle('is-open');
    more.setAttribute('aria-expanded', String(open));
    more.querySelector('span:not(.wr-icon)').textContent = open ? 'Show less' : more.dataset.label;
    if (open && section.dataset.view === 'blocks') draw(section, await load(), true);
    if (!open) section.scrollIntoView({ block: 'nearest' });
  });
}
if (sections.length) show(storage.get(KEPT) === 'blocks' ? 'blocks' : 'code');
