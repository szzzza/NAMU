import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapEvent, registerCompany, handleWebhook, authenticate, SOURCE_PROJECT } from '../server/rake-company.mjs';
const secret = 'a'.repeat(64);
const makeEvent = () => ({ event: 'rake.hired.v1', projectRef: SOURCE_PROJECT, actorName: '홍길동', job: {
  job_key: 'work24:K170001234', revision: '123', contacted: true, hiring_result: '채용', record: {
    company: '샘플 제조회사', title: '생산직 모집', occupation: '식품 생산원', region: '충남 공주시', address: '충청남도 공주시 샘플로 1',
    url: 'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?foo=x&wantedAuthNo=K170001234',
    salary: '월급 224만원 이상', hours: '(근무시간) (오전) 8시 30분 ~ (오후) 6시 00분', breakTime: '12:00~13:00',
    registeredAt: '2026.10.28 10:10:22', meals: '식사제공(1식)', dorm: '미기재', contactNote: '공유하지 않는 내부 메모',
    contacts: [{ name: '김담당', phone: '041-000-1234', mobile: '010-0000-1234', fax: '041-000-5678', email: 'staff@example.com' }],
  },
} });
class FakeDatabase {
  docs = new Map(); writes = 0; reads = 0; chain = Promise.resolve();
  collection(name) {
    assert.equal(name, 'jobs');
    return { doc: id => ({ kind: 'doc', id }), where: (field, op, values) => { assert.equal(op, 'in'); return { limit: limit => ({ kind: 'query', field, values, limit }) }; } };
  }
  async runTransaction(callback) {
    const run = this.chain.then(() => callback({
      get: async query => { this.reads++; return query.kind === 'doc' ? { exists: this.docs.has(query.id) } : { docs: [...this.docs.entries()].filter(([, data]) => query.values.includes(data[query.field])).slice(0, query.limit).map(([id, data]) => ({ id, data: () => data })) }; },
      create: (ref, doc) => { assert.equal(this.docs.has(ref.id), false); this.docs.set(ref.id, structuredClone(doc)); this.writes++; },
    })); this.chain = run.catch(() => {}); return run;
  }
}
function response() { return { headers: {}, setHeader(key, value) { this.headers[key] = value; }, end(value) { this.body = JSON.parse(value); } }; }
const request = body => ({ method: 'POST', headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' }, body });
test('maps to registered-company schema without guessing unknown welfare or leaking notes', () => {
  const mapped = mapEvent(makeEvent(), '2026-10-28T01:20:30.000Z'), d = mapped.document;
  assert.equal(d.source, 'direct'); assert.equal(d.status, '등록'); assert.equal(d.company, '샘플 제조회사');
  assert.equal(d.createdAt, '2026-10-28T01:20:30.000Z'); assert.equal(d.createdByName, '홍길동');
  assert.equal(d.workStartTime, '08:30'); assert.equal(d.workEndTime, '18:00'); assert.equal(d.breakEndTime, '13:00');
  assert.equal(d.dormitory, ''); assert.deepEqual(d.meals, []); assert.match(d.description, /식사제공\(1식\)/);
  assert.equal(d.contacts.length, 4); assert.equal(d.contacts[0].label, '김담당 · 전화'); assert.equal(d.rakeSource.contacts[0].email, 'staff@example.com');
  assert.match(d.link, /\?wantedAuthNo=K170001234$/); assert.equal(JSON.stringify(d).includes('공유하지 않는 내부 메모'), false);
  const e = makeEvent(); e.job.record.contacts[0].mobile = '로그인 필요'; assert.equal(mapEvent(e).document.contacts.length, 3);
  e.job.record.dorm = '기숙사제공'; e.job.record.meals = '식사제공(3식)'; assert.equal(mapEvent(e).document.dormitory, 'O'); assert.deepEqual(mapEvent(e).document.meals, ['아침','점심','저녁']);
});
test('validates source, contact status, revision and URL identity', () => {
  for (const key of ['미채용', '보류', '']) { const e = makeEvent(); e.job.hiring_result = key; assert.equal(mapEvent(e), null); }
  const noContact = makeEvent(); noContact.job.contacted = false; assert.equal(mapEvent(noContact), null);
  for (const change of [e => e.projectRef = 'wrong', e => e.job.record.url = 'https://evil.example/job', e => e.job.job_key = 'work24:DIFFERENT', e => e.job.revision = '-1', e => e.job.record.company = '']) { const e = makeEvent(); change(e); assert.throws(() => mapEvent(e)); }
  const same = makeEvent(); same.job.record.url += '&another=y'; assert.equal(mapEvent(same).id, mapEvent(makeEvent()).id);
});
test('concurrent/retried deliveries create once and preserve NAMU edits', async () => {
  const db = new FakeDatabase(), mapped = mapEvent(makeEvent()); const values = await Promise.all(Array.from({ length: 6 }, () => registerCompany(db, mapped)));
  assert.equal(db.docs.size, 1); assert.equal(db.writes, 1); assert.equal(values.filter(v => v.status === 'registered').length, 1);
  db.docs.get(mapped.id).status = '진행'; db.docs.get(mapped.id).company = 'NAMU 수정 회사명'; const e = makeEvent(); e.job.revision = '456';
  assert.equal((await registerCompany(db, mapEvent(e))).status, 'already_registered'); assert.equal(db.docs.get(mapped.id).company, 'NAMU 수정 회사명'); assert.equal(db.docs.get(mapped.id).status, '진행'); assert.equal(db.writes, 1);
});
test('recognizes a previously registered direct job with the same link', async () => {
  const db = new FakeDatabase(), mapped = mapEvent(makeEvent()); db.docs.set('manual-company', { source: 'direct', link: mapped.originalUrl, company: '기존 회사' });
  assert.deepEqual(await registerCompany(db, mapped), { status: 'already_registered', id: 'manual-company' }); assert.equal(db.docs.size, 1); assert.equal(db.writes, 0);
});
test('fails closed, avoids Firebase reads for unauthorized/ignored events, supports Vercel JSON and raw bodies', async () => {
  assert.throws(() => authenticate('Bearer '+secret, ''), /integration_not_configured/); assert.throws(() => authenticate('Bearer wrong', secret), /unauthorized/);
  const db = new FakeDatabase(); let opened = 0; const deps = { secret, getDb: async () => { opened++; return db; } };
  let res = response(); await handleWebhook({ ...request(makeEvent()), method: 'GET' }, res, deps); assert.equal(res.statusCode, 405);
  res = response(); await handleWebhook({ ...request(makeEvent()), headers: {} }, res, deps); assert.equal(res.statusCode, 401);
  res = response(); const ignored = makeEvent(); ignored.job.hiring_result = '보류'; await handleWebhook(request(ignored), res, deps); assert.equal(res.body.status, 'ignored'); assert.equal(opened, 0);
  res = response(); await handleWebhook(request('{bad'), res, deps); assert.equal(res.statusCode, 400); assert.equal(opened, 0);
  res = response(); await handleWebhook(request('a'.repeat(180001)), res, deps); assert.equal(res.statusCode, 413); assert.equal(opened, 0);
  res = response(); await handleWebhook(request(JSON.stringify(makeEvent())), res, deps); assert.equal(res.body.status, 'registered');
  res = response(); await handleWebhook(request(makeEvent()), res, deps); assert.equal(res.body.status, 'already_registered'); assert.equal(db.writes, 1); assert.equal(res.headers['Cache-Control'], 'no-store');
  res = response(); await handleWebhook(request(makeEvent()), res, { secret, getDb: () => { throw new Error('PRIVATE CREDENTIAL ERROR'); } }); assert.equal(res.statusCode, 503); assert.equal(JSON.stringify(res.body).includes('PRIVATE'), false);
});

test('NAMU editing preserves hourly salary units and unknown working times', async () => {
  const { editingCompanySalary, registrationSalary, registrationTime } = await import('../src/utils/rakeImportedFields.mjs');
  assert.equal(editingCompanySalary({ rakeImported: true, salary: '시급 10,320원 이상' }), '시급 10,320원 이상');
  assert.equal(registrationSalary('시급 10,320원 이상', true), '시급 10,320원 이상');
  assert.equal(registrationSalary('일급 100,000원', true), '일급 100,000원');
  assert.equal(registrationSalary('280', false), '280만원');
  assert.equal(registrationSalary('280만원', false), '280만원');
  assert.equal(registrationTime('', '09:00', true), '');
  assert.equal(registrationTime('08:30', '09:00', true), '08:30');
  assert.equal(registrationTime('', '09:00', false), '09:00');
});
