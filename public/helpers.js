export const STAGES = ['reading', 'learning', 'revision', 'test'];
export const completedCount = chapter => STAGES.filter(stage => chapter.stages[stage]).length;
export function selectChapters(chapters, { query = '', subject = '', status = 'all', stage = '', sort = 'original' } = {}) {
  const search = query.trim().toLowerCase();
  const result = chapters.filter(c => {
    const done = completedCount(c);
    return (!search || `${c.title} ${c.subject}`.toLowerCase().includes(search)) && (!subject || c.subject === subject)
      && (!stage || !c.stages[stage]) && (status === 'all' || (status === 'notstarted' ? done === 0 : status === 'completed' ? done === 4 : done > 0 && done < 4));
  });
  if (sort === 'name') result.sort((a,b) => a.title.localeCompare(b.title, undefined, { numeric:true }));
  if (sort === 'most') result.sort((a,b) => completedCount(b) - completedCount(a));
  if (sort === 'least') result.sort((a,b) => completedCount(a) - completedCount(b));
  return result;
}
export function nextChapter(chapters) {
  return chapters.find(c => completedCount(c) > 0 && completedCount(c) < 4) || chapters.find(c => completedCount(c) === 0);
}
export function extractChapters(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const cleaned = lines.map(line => line.replace(/\s*[.·…]{2,}\s*\d*\s*$/, '').replace(/\s+\d{1,4}\s*$/, '').replace(/^[•●▪*]\s*/, '').trim())
    .filter(line => line.length > 2 && !/^\d+$/.test(line) && !/^(table of contents|contents|syllabus|page\s*\d*|index)$/i.test(line));
  const headings = cleaned.filter(line => /^(chapter|unit|module|lesson|section)\s+[\divxlc]+\b|^\d{1,3}[.)\s:-]+\S/i.test(line));
  const candidates = headings.length >= 2 ? headings : cleaned;
  return [...new Set(candidates.map(line => line.replace(/^\d{1,3}[.)]\s*/, '').trim()).filter(line => line.length > 2))].slice(0, 200);
}
export function dayDifference(from, to) {
  const stamp = value => { const [y,m,d] = value.split('-').map(Number); return Date.UTC(y,m-1,d); };
  return Math.round((stamp(to) - stamp(from)) / 86400000);
}
export function localToday() {
  const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
