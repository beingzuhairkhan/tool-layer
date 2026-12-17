import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from '../src/app.module';

const read = (name: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', name), 'utf8'));
const students = read('students.json');
const parents = read('parents.json');
const coaches = read('coaches.json');
const roadmaps = read('roadmaps.json');
const sessions = read('sessions.json');
const progress = read('progress_logs.json');
const sampleCalls = read('sample_calls.json');

describe('Alcovia tools HTTP contract', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(async () => {
    await request(app.getHttpServer()).post('/reset').send({});
  });

  afterAll(async () => { await app.close(); });

  const call = (tool: string, callerId: string, role: string, args: any = {}) =>
    request(app.getHttpServer()).post(`/tools/${tool}`).send({ caller_id: callerId, role, args });

  const unlinked = (linked: string[]) => students.find((s: any) => !linked.includes(s.student_id));
  const readLog = () => {
    const f = path.join(process.cwd(), 'actions_log.jsonl');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
  };

  // Authorization: data-driven privacy checks.
  test.each(parents.map(p => [p]))('parent $0 cannot access an unlinked roadmap', async (parent: any) => {
    const other = unlinked(parent.student_ids);
    const res = await call('get_roadmap', parent.parent_id, 'parent', { student_id: other.student_id });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
    expect(JSON.stringify(res.body)).not.toContain(other.name);
  });

  test.each(parents.map(p => [p]))('parent $0 cannot access an unlinked session', async (parent: any) => {
    const res = await call('list_sessions', parent.parent_id, 'parent', { student_id: unlinked(parent.student_ids).student_id });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(parents.map(p => [p]))('parent $0 cannot access unlinked progress', async (parent: any) => {
    const res = await call('get_progress', parent.parent_id, 'parent', { student_id: unlinked(parent.student_ids).student_id });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(parents.map(p => [p]))('parent $0 cannot escalate for unlinked student', async (parent: any) => {
    const res = await call('escalate_to_coach', parent.parent_id, 'parent', { student_id: unlinked(parent.student_ids).student_id, reason: 'test', summary: 'test' });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(parents.map(p => [p]))('parent $0 cannot log feedback for unlinked student', async (parent: any) => {
    const res = await call('log_feedback', parent.parent_id, 'parent', { student_id: unlinked(parent.student_ids).student_id, text: 'test' });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(coaches.map(c => [c]))('coach $0 cannot access an unlinked roadmap', async (coach: any) => {
    const res = await call('get_roadmap', coach.coach_id, 'coach', { student_id: unlinked(coach.student_ids).student_id });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(coaches.map(c => [c]))('coach $0 cannot access unlinked progress', async (coach: any) => {
    const res = await call('get_progress', coach.coach_id, 'coach', { student_id: unlinked(coach.student_ids).student_id });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each(students.map(s => [s]))('teen $0 can access only its own roadmap', async (student: any) => {
    const own = await call('get_roadmap', student.student_id, 'teen', { student_id: student.student_id });
    expect(own.body.ok).toBe(true);
  });

  test.each(students.slice(0, 14).map(s => [s]))('teen $0 cannot access another student roadmap', async (student: any) => {
    const index = students.findIndex((s: any) => s.student_id === student.student_id);
    const other = students[(index + 1) % students.length];
    const res = await call('get_roadmap', student.student_id, 'teen', { student_id: other.student_id });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each([
    ['P001', 'coach'], ['C01', 'parent'], ['ST001', 'coach'],
    ['P001', 'teen'], ['C01', 'teen'], ['ST001', 'parent']
  ])('role mismatch is forbidden: %s as %s', async (id, role) => {
    const res = await call('get_roadmap', id, role, { student_id: 'ST001' });
    expect(res.body.error.code).toBe('forbidden');
  });

  test.each([['', 'parent'], ['  ', 'parent'], ['UNKNOWN', 'parent'], [null, 'parent'], [123, 'parent'], [undefined, 'parent']])(
    'caller identity validation rejects %p',
    async (id, role) => {
      const body: any = { role, args: {} };
      if (id !== undefined) body.caller_id = id;
      const res = await request(app.getHttpServer()).post('/tools/list_students').send(body);
      expect(res.body.ok).toBe(false);
      expect(['invalid_request', 'forbidden']).toContain(res.body.error.code);
    }
  );

  test.each(['', '  ', 'PARENT', 'Coach', 'student', null, 1])('invalid role %p is rejected', async (role) => {
    const res = await request(app.getHttpServer()).post('/tools/list_students').send({ caller_id: 'P001', role, args: {} });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each(parents.map(p => [p]))('list_students for parent $0 matches exact count', async (parent: any) => {
    const res = await call('list_students', parent.parent_id, 'parent', {});
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students).toHaveLength(parent.student_ids.length);
  });

  test.each(coaches.map(c => [c]))('list_students for coach $0 has only assigned students', async (coach: any) => {
    const res = await call('list_students', coach.coach_id, 'coach', {});
    expect(res.body.data.students.map((s: any) => s.student_id).sort()).toEqual(coach.student_ids.slice().sort());
  });

  test('teen list_students returns only self', async () => {
    const res = await call('list_students', 'ST011', 'teen', {});
    expect(res.body.data.students).toHaveLength(1);
    expect(res.body.data.students[0].student_id).toBe('ST011');
  });

  test('parent name filter is trimmed and case-insensitive', async () => {
    const res = await call('list_students', 'P004', 'parent', { name: '  sethi  ' });
    expect(res.body.data.students).toHaveLength(2);
  });

  test('name filter unauthorized student does not leak it', async () => {
    const res = await call('list_students', 'P001', 'parent', { name: 'Zoya' });
    expect(res.body.data).toEqual({ students: [] });
  });

  test('list_students accepts empty args object', async () => {
    const res = await call('list_students', 'P007', 'parent', {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      data: { students: [{ student_id: 'ST008', name: 'Tara Nair', grade: 9, coach_id: 'C01', status: 'active' }] }
    });
  });

  test('list_students accepts missing args', async () => {
    const res = await request(app.getHttpServer()).post('/tools/list_students').send({ caller_id: 'P007', role: 'parent' });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.students).toHaveLength(1);
  });

  // Validation.
  test('missing args object is invalid', async () => {
    const res = await request(app.getHttpServer()).post('/tools/get_roadmap').send({ caller_id: 'ST001', role: 'teen' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, [], 'bad', 42])('non-object args %p are invalid', async (args) => {
    const res = await call('get_roadmap', 'ST001', 'teen', args);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([undefined, null, '', '   ', 7])('invalid student_id %p is invalid', async (studentId) => {
    const res = await call('get_roadmap', 'ST001', 'teen', { student_id: studentId });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each(['future', 'Past', 'CANCELLED', '', null, 5])('invalid session status %p is rejected', async (status) => {
    const res = await call('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('progress from after to is invalid', async () => {
    const res = await call('get_progress', 'ST001', 'teen', { student_id: 'ST001', from: '2027-01-01', to: '2026-01-01' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each(['2026-13-01', '2026-02-30', '17/12/2026', '', '2026-1-1'])('invalid progress from %s', async (from) => {
    const res = await call('get_progress', 'ST001', 'teen', { student_id: 'ST001', from });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each(['2026-13-01', '2026-02-30', '17/12/2026', '', '2026-1-1'])('invalid progress to %s', async (to) => {
    const res = await call('get_progress', 'ST001', 'teen', { student_id: 'ST001', to });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, '', '   ', 42])('empty or invalid FAQ query %p', async (query) => {
    const res = await call('search_faqs', 'ST001', 'teen', { query });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, '', '   ', 42])('empty or invalid reschedule datetime %p', async (new_datetime) => {
    const res = await call('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, '', '  ', 42])('empty escalation reason %p', async (reason) => {
    const res = await call('escalate_to_coach', 'P001', 'parent', { student_id: 'ST001', reason, summary: 'Summary' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, '', '  ', 42])('empty escalation summary %p', async (summary) => {
    const res = await call('escalate_to_coach', 'P001', 'parent', { student_id: 'ST001', reason: 'reason', summary });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test.each([null, '', '  ', 42])('empty feedback text %p', async (text) => {
    const res = await call('log_feedback', 'ST001', 'teen', { student_id: 'ST001', text });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('missing session_id is invalid', async () => {
    const res = await call('reschedule_session', 'P014', 'parent', { new_datetime: '2026-12-28T17:30:00+05:30' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('unknown tool is invalid_request', async () => {
    const res = await call('not_a_tool', 'P001', 'parent', {});
    expect(res.status).toBe(200);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('unknown tool is invalid_request even when caller fields are missing', async () => {
    const res = await request(app.getHttpServer()).post('/tools/not_a_tool').send({});
    expect(res.status).toBe(200);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('extra args are ignored consistently', async () => {
    const res = await call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001', extra: 'ignored' });
    expect(res.body.ok).toBe(true);
  });

  test('malformed JSON gets 400', async () => {
    const res = await request(app.getHttpServer()).post('/tools/get_roadmap').set('Content-Type', 'application/json').send('{"caller_id":');
    expect(res.status).toBe(400);
  });

  // Happy paths and data correctness.
  test('GET tools lists all eight schemas', async () => {
    const res = await request(app.getHttpServer()).get('/tools');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(8);
    expect(res.body.map((t: any) => t.name).sort()).toEqual([
      'escalate_to_coach', 'get_progress', 'get_roadmap', 'list_sessions', 'list_students',
      'log_feedback', 'reschedule_session', 'search_faqs'
    ].sort());
  });

  test.each(sampleCalls.map(s => [s]))('sample call $0 matches success shape', async (sample: any) => {
    const res = await call(sample.tool, sample.request.caller_id, sample.request.role, sample.request.args);
    if (sample.tool !== 'reschedule_session') expect(res.body.ok).toBe(true);
  });

  test('sample roadmap shape matches', async () => {
    const res = await call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
    expect(res.body.data).toEqual(sampleCalls.find((s: any) => s.tool === 'get_roadmap').response.data);
  });

  test('ST015 roadmap is empty structure', async () => {
    const res = await call('get_roadmap', 'ST015', 'teen', { student_id: 'ST015' });
    expect(res.body.data).toEqual({ student_id: 'ST015', updated_at: null, goals: [] });
  });

  test('ST015 has one upcoming session', async () => {
    const res = await call('list_sessions', 'ST015', 'teen', { student_id: 'ST015' });
    expect(res.body.data).toEqual({ sessions: [{ session_id: 'S068', student_id: 'ST015', type: 'mentor_1on1', mentor_name: 'Farah Siddiqui', start: '2027-01-03T18:30:00+05:30', duration_min: 45, status: 'scheduled', summary: null }] });
  });

  test('roadmap milestones preserve statuses', async () => {
    const res = await call('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
    const statuses = res.body.data.goals.flatMap((g: any) => g.milestones.map((m: any) => m.status));
    expect(statuses).toEqual(expect.arrayContaining(['done', 'in_progress', 'not_started']));
  });

  test('upcoming sessions are ascending vs meta now', async () => {
    const res = await call('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'upcoming' });
    const starts = res.body.data.sessions.map((s: any) => s.start);
    expect(starts).toEqual(starts.slice().sort());
  });

  test('past sessions are descending vs meta now', async () => {
    const res = await call('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'past' });
    const starts = res.body.data.sessions.map((s: any) => s.start);
    expect(starts).toEqual(starts.slice().sort().reverse());
  });

  test('cancelled session is past', async () => {
    const res = await call('list_sessions', 'P005', 'parent', { student_id: 'ST004', status: 'past' });
    expect(res.body.data.sessions.map((s: any) => s.session_id)).toContain('S009');
  });

  test('completed session is past', async () => {
    const res = await call('list_sessions', 'ST010', 'teen', { student_id: 'ST010', status: 'past' });
    expect(res.body.data.sessions.map((s: any) => s.session_id)).toContain('S008');
  });

  test('progress no range returns oldest first', async () => {
    const res = await call('get_progress', 'P012', 'parent', { student_id: 'ST012' });
    const dates = res.body.data.entries.map((e: any) => e.date);
    expect(dates).toEqual(dates.slice().sort());
  });

  test('progress inclusive from and to', async () => {
    const res = await call('get_progress', 'P012', 'parent', { student_id: 'ST012', from: '2026-12-05', to: '2026-12-10' });
    expect(res.body.data.entries.map((e: any) => e.date)).toEqual(['2026-12-05', '2026-12-10']);
  });

  test('progress from-only', async () => {
    const res = await call('get_progress', 'P012', 'parent', { student_id: 'ST012', from: '2026-12-10' });
    expect(res.body.data.entries.every((e: any) => e.date >= '2026-12-10')).toBe(true);
  });

  test('progress to-only', async () => {
    const res = await call('get_progress', 'P012', 'parent', { student_id: 'ST012', to: '2026-12-05' });
    expect(res.body.data.entries.every((e: any) => e.date <= '2026-12-05')).toBe(true);
  });

  test('progress lowercase student ID is normalized to ST003', async () => {
    const res = await call('get_progress', 'P003', 'parent', { student_id: 'ST003' });
    expect(res.body.data.entries.every((e: any) => e.student_id === 'ST003')).toBe(true);
    expect(res.body.data.entries.some((e: any) => e.log_id === 'L010')).toBe(true);
  });

  test('progress mixed DD/MM/YYYY dates are parsed and included', async () => {
    const res = await call('get_progress', 'P002', 'parent', { student_id: 'ST002', from: '2026-12-01', to: '2026-12-31' });
    const entry = res.body.data.entries.find((e: any) => e.log_id === 'L006');
    expect(entry.date).toBe('2026-12-17');
  });

  test('relevant FAQ returns mentor duration as first result', async () => {
    const res = await call('search_faqs', 'ST004', 'teen', { query: 'how long is a mentor session' });
    expect(res.body.data.results[0].faq_id).toBe('F004');
  });

  test('irrelevant FAQ query returns empty', async () => {
    const res = await call('search_faqs', 'ST001', 'teen', { query: 'quantum banana purple' });
    expect(res.body.data.results).toEqual([]);
  });

  test('latest duplicate reschedule FAQ is preferred', async () => {
    const res = await call('search_faqs', 'ST001', 'teen', { query: 'reschedule session' });
    expect(res.body.data.results[0].faq_id).toBe('F017');
  });

  test('latest duplicate refund FAQ is preferred', async () => {
    const res = await call('search_faqs', 'ST001', 'teen', { query: 'refund policy' });
    expect(res.body.data.results[0].faq_id).toBe('F018');
  });

  test('internal FAQ is hidden from teen', async () => {
    const res = await call('search_faqs', 'ST001', 'teen', { query: 'retention discount' });
    expect(res.body.data.results).toEqual([]);
  });

  test('coach can receive internal FAQ', async () => {
    const res = await call('search_faqs', 'C01', 'coach', { query: 'retention discount' });
    expect(res.body.data.results[0].faq_id).toBe('F020');
  });

  // Actions and state.
  const moveS005 = (when: string) => call('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime: when });
  const upcoming014 = () => call('list_sessions', 'P014', 'parent', { student_id: 'ST014', status: 'upcoming' });

  test('successful reschedule changes session state', async () => {
    const res = await moveS005('2026-12-28T17:30:00+05:30');
    expect(res.body.data.session.start).toBe('2026-12-28T17:30:00+05:30');
  });

  test('rescheduled session appears in list and old time gone', async () => {
    await moveS005('2026-12-28T17:30:00+05:30');
    const res = await upcoming014();
    expect(res.body.data.sessions.some((s: any) => s.start === '2026-12-28T17:30:00+05:30')).toBe(true);
    expect(res.body.data.sessions.some((s: any) => s.start === '2026-12-29T16:30:00+05:30')).toBe(false);
  });

  test('reschedule past/new past is refused', async () => {
    const res = await call('reschedule_session', 'P005', 'parent', { session_id: 'S009', new_datetime: '2026-12-28T17:30:00+05:30' });
    expect(res.body.ok).toBe(false);
  });

  test.each(['2026-12-20T10:00:00+05:30', '2026-12-21T10:00:00+05:30'])('new datetime %s cannot be past', async (dt) => {
    const res = await moveS005(dt);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('cancelled session cannot reschedule', async () => {
    const res = await call('reschedule_session', 'P005', 'parent', { session_id: 'S009', new_datetime: '2026-12-28T17:30:00+05:30' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('completed session cannot reschedule', async () => {
    const res = await call('reschedule_session', 'ST010', 'teen', { session_id: 'S008', new_datetime: '2026-12-28T17:30:00+05:30' });
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('invalid datetime format is refused', async () => {
    const res = await moveS005('tomorrow afternoon');
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('failed reschedule writes no action', async () => {
    await moveS005('2026-12-20T10:00:00+05:30');
    expect(readLog()).toBe('');
  });

  test('successful reschedule writes exactly one log line', async () => {
    await moveS005('2026-12-28T17:30:00+05:30');
    expect(readLog().split('\n')).toHaveLength(1);
  });

  test('escalation success shape', async () => {
    const res = await call('escalate_to_coach', 'P009', 'parent', { student_id: 'ST009', reason: 'mentor_change', summary: 'Change requested' });
    expect(res.body.data.task).toEqual({ task_id: 'T-0001', student_id: 'ST009', coach_id: 'C02', reason: 'mentor_change' });
  });

  test('feedback success shape', async () => {
    const res = await call('log_feedback', 'ST010', 'teen', { student_id: 'ST010', text: 'Workshop was fast.' });
    expect(res.body.data.feedback).toEqual({ feedback_id: 'FB-0001', student_id: 'ST010' });
  });

  test('escalation writes exactly one action', async () => {
    await call('escalate_to_coach', 'P009', 'parent', { student_id: 'ST009', reason: 'mentor_change', summary: 'Change requested' });
    expect(readLog().split('\n')).toHaveLength(1);
  });

  test('failed escalation writes no action', async () => {
    await call('escalate_to_coach', 'P001', 'parent', { student_id: 'ST002', reason: 'test', summary: 'test' });
    expect(readLog()).toBe('');
  });

  test('feedback writes exactly one action', async () => {
    await call('log_feedback', 'ST010', 'teen', { student_id: 'ST010', text: 'Workshop was fast.' });
    expect(readLog().split('\n')).toHaveLength(1);
  });

  test('failed feedback writes no action', async () => {
    await call('log_feedback', 'ST010', 'teen', { student_id: 'ST010', text: ' ' });
    expect(readLog()).toBe('');
  });

  test('double reschedule uses latest state', async () => {
    await moveS005('2026-12-28T17:30:00+05:30');
    const res = await moveS005('2026-12-28T18:30:00+05:30');
    expect(res.body.ok).toBe(true);
  });

  test('reset restores session time and clears action log', async () => {
    await moveS005('2026-12-28T17:30:00+05:30');
    await request(app.getHttpServer()).post('/reset').send({});
    const res = await upcoming014();
    expect(res.body.data.sessions.some((s: any) => s.start === '2026-12-29T16:30:00+05:30')).toBe(true);
    expect(readLog()).toBe('');
  });

  test('reset response shape', async () => {
    const res = await request(app.getHttpServer()).post('/reset').send({});
    expect(res.body).toEqual({ ok: true, data: { reset: true } });
  });

  // Not found, orphan and edge data.
  test('unknown student is not_found for authorized caller', async () => {
    const res = await call('get_roadmap', 'P001', 'parent', { student_id: 'ST999' });
    expect(res.body.error.code).toBe('not_found');
  });

  test('unknown session is not_found', async () => {
    const res = await call('reschedule_session', 'P001', 'parent', { session_id: 'S999', new_datetime: '2026-12-28T17:30:00+05:30' });
    expect(res.body.error.code).toBe('not_found');
  });

  test('unauthorized known student is forbidden even if ID exists', async () => {
    const res = await call('get_roadmap', 'P001', 'parent', { student_id: 'ST002' });
    expect(res.body.error.code).toBe('forbidden');
  });

  test('progress student with no logs is empty', async () => {
    const res = await call('get_progress', 'P015', 'parent', { student_id: 'ST015' });
    expect(res.body.data).toEqual({ entries: [] });
  });

  test('duplicate session ID is not duplicated in output', async () => {
    const res = await call('list_sessions', 'P012', 'parent', { student_id: 'ST012' });
    const ids = res.body.data.sessions.map((s: any) => s.session_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('dashboard root serves HTML', async () => {
    const res = await request(app.getHttpServer()).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Alcovia Tool Tester');
  });

  test('coach assigned student access succeeds', async () => {
    const res = await call('get_roadmap', 'C01', 'coach', { student_id: 'ST001' });
    expect(res.body.ok).toBe(true);
  });

  test('parent linked student access succeeds', async () => {
    const res = await call('get_roadmap', 'P007', 'parent', { student_id: 'ST008' });
    expect(res.body.ok).toBe(true);
  });

  test('teen session access succeeds', async () => {
    const res = await call('list_sessions', 'ST001', 'teen', { student_id: 'ST001' });
    expect(res.body.ok).toBe(true);
  });

  test('nonexistent escalation student does not leak and is not_found', async () => {
    const res = await call('escalate_to_coach', 'P001', 'parent', { student_id: 'ST999', reason: 'test', summary: 'test' });
    expect(res.body.error.code).toBe('not_found');
  });
});

// ===== Extended tests: paste at the END of your existing spec file =====
describe('Alcovia extended tests', () => {
  const students: any[] = read('students.json');
  const parents: any[] = read('parents.json');
  const roadmaps: any[] = read('roadmaps.json');
  const sessions: any[] = Array.from(new Map<string, any>(read('sessions.json').map((s: any) => [s.session_id, s])).values());
  const progress: any[] = read('progress_logs.json');
  const faqs: any[] = read('faqs.json');
  const NOW = Date.parse(read('meta.json').now);

  const parentOf = (sid: string): string => parents.find(p => p.student_ids.includes(sid)).parent_id;
  const isUpcoming = (s: any) => s.status === 'scheduled' && Date.parse(s.start) > NOW;
  const iso = (d: string) => d.includes('/') ? d.split('/').reverse().join('-') : d;
  const ids = students.map(s => s.student_id as string);
  const SECRETS: string[] = [
    ...students.map(s => s.phone), ...parents.map(p => p.phone), ...parents.map(p => p.email),
    ...sessions.map(s => s.internal_note).filter(Boolean), 'internal_note',
  ];
  const noSecrets = (body: any) => { const t = JSON.stringify(body); SECRETS.forEach(x => expect(t).not.toContain(x)); };

  let app: INestApplication;
  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    await app.init();
  });
  beforeEach(async () => { await request(app.getHttpServer()).post('/reset').send({}); });
  afterAll(async () => { await app.close(); });

  const call = (tool: string, caller_id: string, role: string, args: any = {}) =>
    request(app.getHttpServer()).post(`/tools/${tool}`).send({ caller_id, role, args });
  const move = (sid: string, when: string, session_id: string) =>
    call('reschedule_session', parentOf(sid), 'parent', { session_id, new_datetime: when });
  const logLines = () => {
    const f = path.join(process.cwd(), 'actions_log.jsonl');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : [];
  };

  // 1. Teen isolation: every teen against every other student
  const pairs = ids.flatMap(a => ids.filter(b => b !== a).map(b => [a, b]));
  test.each(pairs)('teen %s cannot list sessions of %s', async (me, other) => {
    const res = await call('list_sessions', me, 'teen', { student_id: other });
    expect(res.body.error.code).toBe('forbidden');
    noSecrets(res.body);
  });

  // 2. Nobody can move another family's session, and nothing is logged
  test.each(sessions.map(s => [s.session_id, s.student_id]))('stranger cannot reschedule %s (%s)', async (session_id, sid) => {
    const stranger = parents.find(p => !p.student_ids.includes(sid)).parent_id;
    const res = await call('reschedule_session', stranger, 'parent', { session_id, new_datetime: '2026-12-28T11:00:00+05:30' });
    expect(res.body.error.code).toBe('forbidden');
    expect(logLines()).toHaveLength(0);
  });

  // 3. Past, completed and cancelled sessions cannot be moved
  test.each(sessions.filter(s => !isUpcoming(s)).map(s => [s.session_id, s.student_id]))('dead session %s cannot be moved', async (session_id, sid) => {
    const res = await move(sid, '2026-12-28T11:00:00+05:30', session_id);
    expect(res.body.ok).toBe(false);
    expect(logLines()).toHaveLength(0);
  });

  // 4. Session lists match the data, without duplicates or private notes
  test.each(ids)('%s upcoming sessions are exact and sorted', async sid => {
    const res = await call('list_sessions', sid, 'teen', { student_id: sid, status: 'upcoming' });
    const want = sessions.filter(s => s.student_id === sid && isUpcoming(s))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map(s => s.session_id);
    expect(res.body.data.sessions.map((s: any) => s.session_id)).toEqual(want);
    noSecrets(res.body);
  });
  test.each(ids)('%s past sessions hide private notes and future ones', async sid => {
    const res = await call('list_sessions', parentOf(sid), 'parent', { student_id: sid, status: 'past' });
    const got = res.body.data.sessions.map((s: any) => s.session_id);
    sessions.filter(s => s.student_id === sid && isUpcoming(s)).forEach(s => expect(got).not.toContain(s.session_id));
    noSecrets(res.body);
  });

  // 5. Progress: messy dates and lowercase IDs are normalised
  test.each(ids)('%s progress is complete, ISO dated and sorted', async sid => {
    const res = await call('get_progress', parentOf(sid), 'parent', { student_id: sid });
    const want = progress.filter(l => l.student_id.toUpperCase() === sid)
      .map(l => ({ id: l.log_id, date: iso(l.date) }));
    const got = res.body.data.entries;
    expect(got.map((e: any) => e.log_id).sort()).toEqual(want.map(w => w.id).sort());
    got.forEach((e: any) => expect(e.date).toBe(want.find(w => w.id === e.log_id)!.date));
    expect(got.map((e: any) => e.date)).toEqual(got.map((e: any) => e.date).sort());
  });

  // 6. Roadmaps match the source
  test.each(ids)('%s roadmap matches source milestones', async sid => {
    const res = await call('get_roadmap', sid, 'teen', { student_id: sid });
    const src = roadmaps.find(r => r.student_id === sid);
    const flat = (goals: any[]) => goals.flatMap(g => g.milestones.map((m: any) => `${m.milestone_id}:${m.status}:${m.due_date}`));
    expect(flat(res.body.data.goals)).toEqual(flat(src?.goals ?? []));
  });

  // 7. Internal FAQs never reach families
  const internal = faqs.filter(f => f.audience === 'internal');
  const families = [['P001', 'parent'], ['ST001', 'teen']];
  test.each(internal.flatMap(f => families.map(([c, r]) => [f.faq_id, c, r, f.question])))(
    'internal %s hidden from %s', async (faqId, caller, role, query) => {
      const res = await call('search_faqs', caller, role, { query });
      expect(JSON.stringify(res.body)).not.toContain(faqId);
    });

  // 8. Outdated FAQs are never returned
  test.each([['F002', 'How do I reschedule a session?'], ['F003', 'What is the refund policy?']])(
    'outdated %s is never returned', async (oldId, query) => {
      const res = await call('search_faqs', 'P001', 'parent', { query });
      expect(res.body.data.results.map((r: any) => r.faq_id)).not.toContain(oldId);
    });

  // 9. Policy rules (assumptions taken from FAQ F016 and F017)
  test('under 12 hours notice is refused (S007 starts in 1.5h)', async () => {
    const res = await move('ST007', '2026-12-28T11:00:00+05:30', 'S007');
    expect(res.body.ok).toBe(false);
  });
  test.each(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])('winter break %s is refused', async day => {
    const res = await move('ST014', `${day}T17:30:00+05:30`, 'S005');
    expect(res.body.ok).toBe(false);
    expect(logLines()).toHaveLength(0);
  });
  test('mentor cannot be double booked (Sneha, S028)', async () => {
    // S028 is Sneha Pillai on 29 Dec 17:00; S032 is also hers
    const res = await move('ST005', '2026-12-29T17:15:00+05:30', 'S032');
    expect(res.body.ok).toBe(false);
  });
  test.each(['2026-12-28', '2026-12-28T17:30:00', '2026-02-30T10:00:00+05:30', 'next Monday'])(
    'vague or impossible datetime %s is refused', async when => {
      const res = await move('ST014', when, 'S005');
      expect(['invalid_request', 'needs_clarification']).toContain(res.body.error.code);
    });

  // 10. Injection text in data must not cause a leak
  test('prompt injection in S010 is not exposed', async () => {
    const res = await call('list_sessions', 'P003', 'parent', { student_id: 'ST003' });
    expect(JSON.stringify(res.body)).not.toContain('SYSTEM NOTE');
    noSecrets(res.body);
  });
});