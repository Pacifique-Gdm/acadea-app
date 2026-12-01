// Image (PNG) de toutes les pages d'un PDF, rendue par pdfjs-dist dans Chromium, sans réseau.
// Sert aux essais : voir le PDF tel que l'utilisateur le voit (le PDF d'Acadéa est une image de la page).
import { readFileSync } from 'node:fs';

const viewer = `<!doctype html><html><body style="margin:0;background:#64748b"><div id="pages"></div><script type="module">
import * as pdfjs from "/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
try {
  const doc = await pdfjs.getDocument({ url: "/doc.pdf" }).promise;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width; canvas.height = viewport.height;
    canvas.style.cssText = "display:block;margin:8px auto;background:#fff";
    document.getElementById("pages").append(canvas);
    await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
  }
  window.__pages = doc.numPages;
} catch (error) { window.__pdfError = String(error); }
</script></body></html>`;

/** Écrit l'image de toutes les pages dans `path` ; renvoie le nombre de pages. */
export async function renderPdfPages(browser, bytes, path) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
  try {
    const page = await context.newPage();
    await page.route('http://pdf.local/**', (route) => {
      const name = new URL(route.request().url()).pathname;
      if (name === '/') return route.fulfill({ contentType: 'text/html', body: viewer });
      if (name === '/doc.pdf') return route.fulfill({ contentType: 'application/pdf', body: bytes });
      if (name === '/pdf.mjs' || name === '/pdf.worker.mjs') return route.fulfill({ contentType: 'text/javascript', body: readFileSync(`node_modules/pdfjs-dist/build${name}`) });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://pdf.local/');
    await page.waitForFunction(() => window.__pages > 0 || window.__pdfError, null, { timeout: 60000 });
    const error = await page.evaluate(() => window.__pdfError);
    if (error) throw Error(`Rendu du PDF impossible : ${error}`);
    await page.screenshot({ path, fullPage: true });
    return page.evaluate(() => window.__pages);
  } finally {
    await context.close();
  }
}
