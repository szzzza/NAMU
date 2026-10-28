// Imported Work24 salaries contain units (hourly/daily/monthly); never turn them into numeric ten-thousand-won amounts.
export function editingCompanySalary(job) {
  if (job.rakeImported) return job.salary || '';
  const digits = (job.salary || '').replace(/[^0-9]/g, '');
  return digits ? Number(digits).toLocaleString('ko-KR') : '';
}
export function registrationSalary(value, imported) {
  const raw = (value || '').trim();
  if (imported) return raw;
  return raw ? (raw.includes('만원') ? raw : `${raw}만원`) : '';
}
export function registrationTime(value, fallback, imported) {
  return value || (imported ? '' : fallback);
}
