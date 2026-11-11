import crypto from 'node:crypto';

export const SOURCE_PROJECT = 'zdrhxeolpyymmuxcdvap';
export class ImportError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const clean = (value, limit = 3000) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, limit) : '';
const confirmed = value => {
  const text = clean(value);
  return /^(?:미기재|미확인|미선택|-)$/.test(text) || /로그인|개인정보 보기|확인 실패/.test(text) ? '' : text;
};
export function authenticate(authorization, secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new ImportError('integration_not_configured', 503);
  const expected = Buffer.from('Bearer ' + secret);
  const actual = Buffer.from(typeof authorization === 'string' ? authorization : '');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw new ImportError('unauthorized', 401);
}
function timeRange(value) {
  const text = clean(value), times = [];
  const pattern = /(?:\(?\s*(오전|오후)\s*\)?\s*)?(\d{1,2})\s*(?::|시)\s*(\d{1,2})?\s*분?/g;
  for (const m of text.matchAll(pattern)) {
    let hour = Number(m[2]), minute = Number(m[3] || 0);
    if (m[1]) { if (hour < 1 || hour > 12) continue; hour = hour % 12 + (m[1] === '오후' ? 12 : 0); }
    if (hour <= 23 && minute <= 59) times.push(String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0'));
  }
  return times.length >= 2 ? times.slice(0, 2) : ['', ''];
}
function mealOptions(value) {
  const s = confirmed(value);
  if (!s || /미제공|제공\s*안|없음|해당\s*없/.test(s)) return [];
  if (/3\s*식|삼식/.test(s)) return ['아침', '점심', '저녁'];
  if (/2\s*식|이식/.test(s)) return []; // Do not guess which two meals are provided.
  const named = ['아침', '점심', '저녁'].filter(word => s.includes(word));
  return named; // "1식" alone does not specify lunch.
}
function lodging(value) {
  const s = confirmed(value);
  if (!s) return '';
  return /미제공|제공\s*안|없음|해당\s*없/.test(s) ? 'X' : /기숙사|숙소|제공/.test(s) ? 'O' : '';
}
export function mapEvent(envelope, now = new Date().toISOString()) {
  if (!envelope || envelope.event !== 'rake.hired.v1' || envelope.projectRef !== SOURCE_PROJECT) throw new ImportError('invalid_source');
  const row = envelope.job;
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new ImportError('invalid_job');
  if (row.contacted !== true || row.hiring_result !== '채용') return null;
  const record = row.record;
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new ImportError('invalid_record');
  let url;
  try { url = new URL(record.url); } catch { throw new ImportError('invalid_work24_url'); }
  if (url.origin !== 'https://www.work24.go.kr' || url.username || url.password || !url.pathname.endsWith('/empDetailAuthView.do')) throw new ImportError('invalid_work24_url');
  const wanted = url.searchParams.get('wantedAuthNo');
  if (!wanted || !/^[A-Za-z0-9_-]{1,100}$/.test(wanted) || row.job_key !== 'work24:' + wanted) throw new ImportError('invalid_job_key');
  const revision = String(row.revision ?? '');
  if (!/^[1-9]\d{0,18}$/.test(revision) || BigInt(revision) > 9223372036854775807n) throw new ImportError('invalid_revision');
  const company = clean(record.company, 300), title = clean(record.title, 500);
  if (!company || !title) throw new ImportError('missing_company_or_title');
  // Canonical identity prevents duplicate documents from different PCs and equivalent query URLs.
  const canonicalUrl = url.origin + url.pathname + '?wantedAuthNo=' + encodeURIComponent(wanted);
  const id = 'rake_' + crypto.createHash('sha256').update(SOURCE_PROJECT + ':' + row.job_key).digest('hex').slice(0, 40);
  const contacts = [], sourceContacts = [];
  for (const [index, raw] of (Array.isArray(record.contacts) ? record.contacts : []).slice(0, 20).entries()) {
    const c = Object.fromEntries(['name', 'phone', 'mobile', 'fax', 'email'].map(key => [key, confirmed(raw?.[key]).slice(0, key === 'email' ? 320 : 200)]));
    sourceContacts.push(c);
    for (const [key, label] of [['phone', '전화'], ['mobile', '휴대전화'], ['fax', '팩스'], ['email', '이메일']]) {
      if (c[key]) contacts.push({ id: `rake-${index}-${key}`, label: [c.name, label].filter(Boolean).join(' · '), phone: c[key] });
    }
  }
  const [start, end] = timeRange(record.hoursSummary || record.hours), [breakStart, breakEnd] = timeRange(record.breakTime);
  const mealText = confirmed(record.meals), dormText = confirmed(record.dorm);
  const description = [
    ['근무형태', confirmed(record.workdays)], ['고용형태', confirmed(record.employment)],
    ['근무시간', confirmed(record.hours)], ['휴게시간', confirmed(record.breakTime)],
    ['식사', mealText], ['기숙사', dormText], ['고용허가제', confirmed(record.permit)],
    ['고용24 공고 등록일시', confirmed(record.registeredAt)],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('\n');
  const document = {
    company, title, occupation: clean(record.occupation, 300),
    address: clean(record.address), location: clean(record.region, 300) || clean(record.address).split(' ').slice(0, 2).join(' '),
    salary: confirmed(record.salary), workStartTime: start, workEndTime: end,
    breakStartTime: breakStart, breakEndTime: breakEnd, workHours: start && end ? `${start} ~ ${end}` : '',
    meals: mealOptions(mealText), dormitory: lodging(dormText), dormitoryNote: dormText,
    contacts, contact: contacts.filter(c => !/팩스|이메일/.test(c.label)).map(c => `${c.label}: ${c.phone}`).join(' / '),
    link: canonicalUrl, url: canonicalUrl, description, closeDate: confirmed(record.deadline) || '채용시까지',
    source: 'direct', status: '등록', tags: ['RAKE 연동', '등록회사'],
    createdAt: now, createdByName: clean(envelope.actorName, 100) || 'RAKE 연동',
    rakeSource: { projectRef: SOURCE_PROJECT, jobKey: row.job_key, revision, importedAt: now, registeredAt: confirmed(record.registeredAt), contacts: sourceContacts, mealsText: mealText },
  };
  return { id, revision, originalUrl: url.href, document };
}
// A transaction makes simultaneous deliveries idempotent. NAMU edits are never overwritten.
export async function registerCompany(db, mapped) {
  const ref = db.collection('jobs').doc(mapped.id);
  return db.runTransaction(async transaction => {
    const snap = await transaction.get(ref);
    if (snap.exists) return { status: 'already_registered', id: mapped.id };
    const aliases = [...new Set([mapped.document.link, mapped.originalUrl])];
    for (const field of ['link', 'url']) {
      const matches = await transaction.get(db.collection('jobs').where(field, 'in', aliases).limit(5));
      const existing = matches.docs.find(doc => doc.data().source !== 'work24');
      if (existing) return { status: 'already_registered', id: existing.id };
    }
    transaction.create(ref, mapped.document);
    return { status: 'registered', id: mapped.id };
  });
}
export async function handleWebhook(req, res, dependencies) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(405, { error: 'method_not_allowed' }); }
  try {
    authenticate(req.headers?.authorization, dependencies.secret);
    const type = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') throw new ImportError('json_required', 415);
    let body = req.body;
    if (body === undefined) { const chunks = []; let size = 0; for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > 180000) throw new ImportError('body_too_large', 413); chunks.push(chunk); } body = Buffer.concat(chunks.map(c => Buffer.isBuffer(c) ? c : Buffer.from(c))).toString('utf8'); }
    if (Buffer.isBuffer(body)) body = body.toString('utf8');
    if (typeof body === 'string') { if (Buffer.byteLength(body) > 180000) throw new ImportError('body_too_large', 413); try { body = JSON.parse(body); } catch { throw new ImportError('invalid_json'); } }
    if (Buffer.byteLength(JSON.stringify(body) || '') > 180000) throw new ImportError('body_too_large', 413);
    const mapped = mapEvent(body);
    if (!mapped) return send(200, { status: 'ignored' });
    const db = await dependencies.getDb();
    return send(200, await registerCompany(db, mapped));
  } catch (error) {
    if (error instanceof ImportError) return send(error.status, { error: error.code });
    // Do not log company contacts, payloads, tokens or credential errors.
    return send(503, { error: 'registration_unavailable' });
  }
}
