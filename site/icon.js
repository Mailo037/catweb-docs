/** An icon of the Web Runner as HTML, the same as `icon()` in web-runner/src/ui/dom.js. */
import { iconSvg } from '../web-runner/src/ui/icons.js';

export const icon = (name, size = 18) => `<span class="wr-icon" data-icon="${name}">${iconSvg(name, size)}</span>`;
