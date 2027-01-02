/**
 * The browser for the pictures of render_page on Vercel, where none is installed. The package has one
 * for Linux, packed small enough for a function. It is unpacked once for each running server.
 */
import chromium from '@sparticuz/chromium';

/** Pages don't need these, and they would only let a page do more. */
const LEFT_OUT = ['--disable-web-security', '--allow-running-insecure-content'];

export async function findChromium() {
  chromium.setGraphicsMode = false; // pages have no WebGL
  return { app: await chromium.executablePath(), args: chromium.args.filter((arg) => !LEFT_OUT.includes(arg) && !arg.startsWith('--headless')) };
}
