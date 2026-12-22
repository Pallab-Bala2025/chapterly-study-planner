// Generates disposable PDFs for manual browser import checks (outside test discovery).
import { writeFile, readFile, mkdir } from 'node:fs/promises';
await mkdir('test-results', { recursive: true });
function pdf(objects) {
  const parts = [Buffer.from('%PDF-1.4\n')], offsets = [0]; let length = parts[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(length); const object = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(objects[i]), Buffer.from('\nendobj\n')]);
    parts.push(object); length += object.length;
  }
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10,'0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  return Buffer.concat([...parts, Buffer.from(xref)]);
}
const stream = 'BT /F1 24 Tf 60 720 Td (MATHEMATICS SYLLABUS) Tj 0 -70 Td (Chapter 1: Algebra) Tj 0 -50 Td (Chapter 2: Geometry) Tj 0 -50 Td (Chapter 3: Trigonometry) Tj ET';
await writeFile('test-results/syllabus.pdf', pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
]));
const jpg = await readFile('test-results/syllabus.jpg');
const imageStream = 'q 560 0 0 320 26 400 cm /Image1 Do Q';
await writeFile('test-results/scanned-syllabus.pdf', pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Image1 4 0 R >> >> /Contents 5 0 R >>',
  Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1400 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`), jpg, Buffer.from('\nendstream')]),
  `<< /Length ${imageStream.length} >>\nstream\n${imageStream}\nendstream`
]));
console.log('Created text and scanned PDF fixtures.');
