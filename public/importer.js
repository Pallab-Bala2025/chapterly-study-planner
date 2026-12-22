import { extractChapters } from './helpers.js';

let tesseractPromise;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) tesseractPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => { tesseractPromise = null; script.remove(); reject(new Error('Could not load text recognition. Check your internet connection and try again.')); };
    document.head.append(script);
  });
  return tesseractPromise;
}

export async function readSyllabus(file, onProgress, signal) {
  if (!file) throw new Error('Choose one photo or PDF.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Please choose a file smaller than 15 MB.');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Please choose a JPG, PNG, WEBP, or PDF file.');
  let worker, document, task;
  let pageNumber = 0;
  const check = () => { if (signal.aborted) throw new DOMException('Import cancelled.', 'AbortError'); };
  const abort = () => { worker?.terminate().catch(() => {}); task?.destroy().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  async function recognize(image) {
    check();
    if (!worker) {
      onProgress('Loading text recognition…');
      const library = await loadTesseract(); check();
      worker = await library.createWorker('eng', 1, { logger: message => {
        if (signal.aborted) return;
        const prefix = pageNumber ? `Page ${pageNumber} · ` : '';
        if (message.status === 'recognizing text') onProgress(`${prefix}Reading text… ${Math.round(message.progress * 100)}%`);
        else onProgress(`${prefix}Preparing text recognition…`);
      } });
    }
    check();
    const result = await worker.recognize(image); check();
    return result.data.text;
  }
  try {
    onProgress('Opening your file…');
    let text = '';
    if (isPdf) {
      const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.149/build/pdf.min.mjs'); check();
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.149/build/pdf.worker.min.mjs';
      task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
      document = await task.promise; check();
      if (document.numPages > 30) throw new Error('This PDF has more than 30 pages. Please upload just the syllabus or contents pages.');
      for (let pageIndex = 1; pageIndex <= document.numPages; pageIndex++) {
        check(); pageNumber = pageIndex;
        onProgress(`Reading page ${pageIndex} of ${document.numPages}…`);
        const page = await document.getPage(pageIndex);
        const content = await page.getTextContent();
        let pageText = '', lastY = null;
        for (const item of content.items) {
          if (!('str' in item)) continue;
          const y = item.transform[5];
          if (lastY !== null && Math.abs(y - lastY) > 4) pageText += '\n';
          pageText += item.str + (item.hasEOL ? '\n' : ' '); lastY = y;
        }
        if (pageText.replace(/\s/g, '').length < 30) {
          const initial = page.getViewport({ scale: 1 });
          const scale = Math.min(2, 2400 / Math.max(initial.width, initial.height));
          const viewport = page.getViewport({ scale });
          const canvas = window.document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          pageText = await recognize(canvas); canvas.width = 0; canvas.height = 0;
        }
        text += pageText + '\n'; page.cleanup();
      }
    } else {
      const bitmap = await createImageBitmap(file); check();
      try {
        if (bitmap.width * bitmap.height > 40000000) throw new Error('This photo is too large to process. Please resize it to under 40 megapixels.');
        const scale = Math.min(1, 2800 / Math.max(bitmap.width, bitmap.height));
        const canvas = window.document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
        const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        text = await recognize(canvas); canvas.width = 0; canvas.height = 0;
      } finally { bitmap.close(); }
    }
    check();
    const chapters = extractChapters(text);
    if (!chapters.length) throw new Error('No readable chapter names were found. Try a clearer, well-lit photo or a PDF with a contents page.');
    return chapters;
  } catch (error) {
    if (signal.aborted) throw new DOMException('Import cancelled.', 'AbortError');
    if (error.name === 'PasswordException') throw new Error('This PDF is password protected. Please upload an unlocked copy.');
    if (/fetch|imported module|network/i.test(error.message)) throw new Error('The importer could not load. Check your internet connection and try again.');
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    await worker?.terminate().catch(() => {});
    await document?.destroy().catch(() => {});
  }
}
