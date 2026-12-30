import { h } from '../ui/dom.js';
export class BlockEditor { constructor(studio) { this.studio = studio; this.el = h('div.wr-editor-pane', null, 'blocks'); } refresh() {} markError() {} key() { return false; } paste() { return false; } }
