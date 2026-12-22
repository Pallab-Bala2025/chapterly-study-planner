// Accept only the board's known schema when loading a backup or initial data.
// This validates persistence; it does not treat imported text as executable code.
export function validateStoredState(value) {
  const invalid = () => { throw new Error('The saved board has an invalid format. Restore a valid backup before starting.'); };
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const text = (s,max) => typeof s === 'string' && s.length > 0 && s.length <= max;
  const date = s => s === '' || (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s);
  if (!value || !integer(value.revision) || !value.settings || !Array.isArray(value.chapters) || value.chapters.length > 2000) invalid();
  const settings = value.settings;
  if (!text(settings.title,80) || !['startDate','endDate','examDate'].every(key => date(settings[key]))) invalid();
  const seen = new Set();
  const chapters = value.chapters.map(chapter => {
    if (!chapter || !text(chapter.id,80) || !/^[a-zA-Z0-9-]+$/.test(chapter.id) || seen.has(chapter.id) || !text(chapter.title,160) || !text(chapter.subject,50) || !integer(chapter.version) || !chapter.stages || !['reading','learning','revision','test'].every(s => typeof chapter.stages[s] === 'boolean')) invalid();
    seen.add(chapter.id);
    if (typeof chapter.createdAt !== 'string' || !Number.isFinite(Date.parse(chapter.createdAt))) invalid();
    return { id:chapter.id,title:chapter.title,subject:chapter.subject,version:chapter.version,createdAt:chapter.createdAt,stages:Object.fromEntries(['reading','learning','revision','test'].map(s=>[s,chapter.stages[s]])) };
  });
  if (value.updatedAt !== null && (typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)))) invalid();
  return {revision:value.revision,settings:{title:settings.title,startDate:settings.startDate,endDate:settings.endDate,examDate:settings.examDate},chapters,updatedAt:value.updatedAt};
}
