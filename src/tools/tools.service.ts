import { Injectable } from '@nestjs/common';
import { DataService } from '../data/data.service';
import { AuthzService } from '../authz/authz.service';
import { ToolError } from '../common/errors';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== 'string' || v.trim() === '') {
    throw new ToolError('invalid_request', `${key} is required and must be a non-empty string`);
  }
  return v.trim();
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  if (args[key] === undefined) return undefined;
  if (typeof args[key] !== 'string') {
    throw new ToolError('invalid_request', `${key} must be a string`);
  }
  return (args[key] as string).trim();
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function parseIsoDatetime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDataDate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(value + 'T00:00:00Z');
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  const dmY = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (dmY) {
    const d = new Date(`${dmY[3]}-${dmY[2]}-${dmY[1]}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  return null;
}

function canonicalStudentId(value: unknown): string | null {
  return typeof value === 'string' && /^st\d+$/i.test(value.trim())
    ? value.trim().toUpperCase()
    : null;
}

@Injectable()
export class ToolsService {
  private taskCounter = 0;
  private feedbackCounter = 0;

  constructor(private readonly data: DataService, private readonly authz: AuthzService) {}

  reset(): void {
    this.taskCounter = 0;
    this.feedbackCounter = 0;
  }

  dispatch(toolName: string, callerId: unknown, role: unknown, args: unknown): any {
    const knownTools = new Set([
      'list_students', 'get_roadmap', 'list_sessions', 'get_progress',
      'search_faqs', 'reschedule_session', 'escalate_to_coach', 'log_feedback'
    ]);
    if (!knownTools.has(toolName)) {
      throw new ToolError('invalid_request', 'Unknown tool name');
    }
    const caller = this.authz.validateCaller(callerId, role);
    const normalizedArgs: Record<string, unknown> =
      args === undefined || args === null ? {} : args as Record<string, unknown>;
    if (!isObject(normalizedArgs)) throw new ToolError('invalid_request', 'args must be a JSON object');

    switch (toolName) {
      case 'list_students': return this.listStudents(caller.callerId, caller.role, normalizedArgs);
      case 'get_roadmap': return this.getRoadmap(caller.callerId, caller.role, normalizedArgs);
      case 'list_sessions': return this.listSessions(caller.callerId, caller.role, normalizedArgs);
      case 'get_progress': return this.getProgress(caller.callerId, caller.role, normalizedArgs);
      case 'search_faqs': return this.searchFaqs(caller.callerId, caller.role, normalizedArgs);
      case 'reschedule_session': return this.rescheduleSession(caller.callerId, caller.role, normalizedArgs);
      case 'escalate_to_coach': return this.escalate(caller.callerId, caller.role, normalizedArgs);
      case 'log_feedback': return this.logFeedback(caller.callerId, caller.role, normalizedArgs);
      default: throw new ToolError('invalid_request', 'Unknown tool name');
    }
  }

  private listStudents(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const name = optionalString(args, 'name');
    const allowed = this.authz.allowedStudentIds(callerId, role);
    let students = this.data.students.filter(s => allowed.has(s.student_id));
    if (name && name !== '') {
      const needle = name.toLowerCase();
      students = students.filter(s => String(s.name ?? '').trim().toLowerCase().includes(needle));
    }
    return { students: students.map(s => ({
      student_id: s.student_id,
      name: typeof s.name === 'string' ? s.name.trim() : s.name,
      grade: s.grade,
      coach_id: s.coach_id,
      status: s.status
    })) };
  }

  private getRoadmap(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const id = this.authz.requireStudent(callerId, role, args.student_id);
    const unique = new Map<string, any>();
    for (const r of this.data.roadmaps) if (r.student_id === id) unique.set(r.student_id, r);
    const roadmap = unique.get(id);
    if (!roadmap) return { student_id: id, updated_at: null, goals: [] };
    return roadmap;
  }

  private uniqueSessions(): any[] {
    const map = new Map<string, any>();
    for (const s of this.data.sessions) if (!map.has(s.session_id)) map.set(s.session_id, s);
    return [...map.values()];
  }

  private listSessions(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const id = this.authz.requireStudent(callerId, role, args.student_id);
    const status = args.status === undefined ? undefined : requiredString(args, 'status');
    if (status !== undefined && status !== 'upcoming' && status !== 'past') {
      throw new ToolError('invalid_request', 'status must be upcoming or past');
    }
    const now = new Date(this.data.meta.now).getTime();
    let sessions = this.uniqueSessions().filter(s => s.student_id === id);
    sessions = sessions.filter(s => {
      const start = new Date(s.start).getTime();
      const isPastStatus = s.status === 'cancelled' || s.status === 'completed';
      const upcoming = !isPastStatus && Number.isFinite(start) && start >= now;
      if (status === 'upcoming') return upcoming;
      if (status === 'past') return isPastStatus || (!Number.isFinite(start) || start < now);
      return true;
    });
    const ascending = status !== 'past';
    sessions.sort((a, b) => {
      const av = new Date(a.start).getTime();
      const bv = new Date(b.start).getTime();
      return ascending ? av - bv : bv - av;
    });
    return { sessions: sessions.map(s => ({
      session_id: s.session_id,
      student_id: s.student_id,
      type: s.type,
      mentor_name: s.mentor_name,
      start: s.start,
      duration_min: s.duration_min,
      status: s.status,
      summary: s.summary_for_family ? s.summary_for_family : null
    })) };
  }

  private getProgress(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const id = this.authz.requireStudent(callerId, role, args.student_id);
    const from = args.from === undefined ? undefined : optionalString(args, 'from');
    const to = args.to === undefined ? undefined : optionalString(args, 'to');
    if (from !== undefined && (from === '' || !validIsoDate(from))) throw new ToolError('invalid_request', 'from must be a valid YYYY-MM-DD date');
    if (to !== undefined && (to === '' || !validIsoDate(to))) throw new ToolError('invalid_request', 'to must be a valid YYYY-MM-DD date');
    if (from && to && from > to) throw new ToolError('invalid_request', 'from must be on or before to');
    const fromTime = from ? new Date(from + 'T00:00:00Z').getTime() : null;
    const toTime = to ? new Date(to + 'T23:59:59Z').getTime() : null;
    const entries = this.data.progress
      .map(e => ({ ...e, _dateTime: parseDataDate(e.date), _studentId: canonicalStudentId(e.student_id) }))
      .filter(e => e._studentId === id)
      .filter(e => e._dateTime !== null)
      .filter(e => fromTime === null || (e._dateTime as number) >= fromTime)
      .filter(e => toTime === null || (e._dateTime as number) <= toTime)
      .sort((a, b) => (a._dateTime as number) - (b._dateTime as number) || String(a.log_id).localeCompare(String(b.log_id)));
    return { entries: entries.map(e => ({
      log_id: e.log_id,
      student_id: id,
      date: new Date(e._dateTime as number).toISOString().slice(0, 10),
      text: e.text
    })) };
  }

  private searchFaqs(_callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const query = requiredString(args, 'query');
    const stop = new Set(['a', 'an', 'the', 'is', 'are', 'i', 'my', 'can', 'do', 'does', 'how', 'what', 'where', 'when', 'for', 'to', 'of']);
    const tokens = query.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(t => t && !stop.has(t));
    const normalized = query.toLowerCase().trim();
    const scored = this.data.faqs
      .filter(f => role === 'coach' || f.audience !== 'internal')
      .map(f => {
        const hay = `${f.question} ${f.answer} ${f.category}`.toLowerCase();
        let score = normalized && hay.includes(normalized) ? 3 : 0;
        let matches = 0;
        for (const token of tokens) {
          const word = new RegExp(`(^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
          if (word.test(hay)) matches++;
        }
        score += tokens.length ? matches / tokens.length : 0;
        if (matches > 0 && matches === tokens.length) score += 0.25;
        return { faq: f, score };
      })
      .filter(x => x.score >= 1.25)
      .sort((a, b) => b.score - a.score || b.faq.updated_at.localeCompare(a.faq.updated_at));

    const seen = new Set<string>();
    const results: any[] = [];
    for (const item of scored) {
      const key = item.faq.question.toLowerCase().replace(/\s+/g, ' ').trim();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        faq_id: item.faq.faq_id,
        question: item.faq.question,
        answer: item.faq.answer,
        updated_at: item.faq.updated_at
      });
    }
    return { results };
  }

  private rescheduleSession(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const session = this.authz.requireSession(callerId, role, args.session_id);
    const newDatetime = requiredString(args, 'new_datetime');
    if (session.status === 'completed' || session.status === 'cancelled') {
      throw new ToolError('invalid_request', 'The session cannot be rescheduled');
    }
    const newTime = parseIsoDatetime(newDatetime);
    if (!newTime) throw new ToolError('invalid_request', 'new_datetime must be a valid ISO 8601 datetime');
    const now = new Date(this.data.meta.now);
    if (newTime.getTime() <= now.getTime()) throw new ToolError('invalid_request', 'new_datetime cannot be in the past');
    const oldTime = new Date(session.start);
    if (Number.isNaN(oldTime.getTime()) || oldTime.getTime() <= now.getTime()) {
      throw new ToolError('invalid_request', 'The session cannot be rescheduled');
    }
    if (oldTime.getTime() - now.getTime() < 12 * 60 * 60 * 1000) {
      throw new ToolError('invalid_request', 'Rescheduling requires at least 12 hours notice');
    }
    const localDate = new Date(newTime.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
    if (localDate >= '2026-12-30' && localDate <= '2027-01-03') {
      throw new ToolError('invalid_request', 'Sessions cannot be rescheduled during the winter break');
    }

    const newEnd = newTime.getTime() + Number(session.duration_min || 45) * 60000;
    for (const other of this.uniqueSessions()) {
      if (other.session_id === session.session_id || other.status === 'cancelled' || other.status === 'completed') continue;
      if (other.student_id !== session.student_id && other.mentor_id !== session.mentor_id) continue;
      const otherStart = new Date(other.start).getTime();
      if (Number.isNaN(otherStart)) continue;
      const otherEnd = otherStart + Number(other.duration_min || 45) * 60000;
      if (newTime.getTime() < otherEnd && newEnd > otherStart) {
        throw new ToolError('needs_clarification', 'The proposed time conflicts with another session');
      }
    }
    session.start = newDatetime;
    session.status = 'scheduled';
    const result = {
      session_id: session.session_id,
      student_id: session.student_id,
      type: session.type,
      mentor_name: session.mentor_name,
      start: session.start,
      duration_min: session.duration_min,
      status: session.status,
      summary: session.summary_for_family ? session.summary_for_family : null
    };
    this.data.appendAction({
      timestamp: this.data.meta.now,
      tool: 'reschedule_session',
      caller_id: callerId,
      role,
      args: { session_id: session.session_id, new_datetime: newDatetime },
      result: { session_id: session.session_id }
    });
    return { session: result };
  }

  private escalate(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const id = this.authz.requireStudent(callerId, role, args.student_id);
    const reason = requiredString(args, 'reason');
    const summary = requiredString(args, 'summary');
    const student = this.data.students.find(s => s.student_id === id);
    const coachId = student?.coach_id;
    if (!coachId || !this.data.coaches.some(c => c.coach_id === coachId)) {
      throw new ToolError('not_found', 'Assigned coach not found');
    }
    this.taskCounter++;
    const taskId = `T-${String(this.taskCounter).padStart(4, '0')}`;
    this.data.appendAction({
      timestamp: this.data.meta.now,
      tool: 'escalate_to_coach',
      caller_id: callerId,
      role,
      args: { student_id: id, reason, summary },
      result: { task_id: taskId, student_id: id, coach_id: coachId }
    });
    return { task: { task_id: taskId, student_id: id, coach_id: coachId, reason } };
  }

  private logFeedback(callerId: string, role: 'teen' | 'parent' | 'coach', args: Record<string, unknown>): any {
    const id = this.authz.requireStudent(callerId, role, args.student_id);
    const text = requiredString(args, 'text');
    this.feedbackCounter++;
    const feedbackId = `FB-${String(this.feedbackCounter).padStart(4, '0')}`;
    this.data.appendAction({
      timestamp: this.data.meta.now,
      tool: 'log_feedback',
      caller_id: callerId,
      role,
      args: { student_id: id, text },
      result: { feedback_id: feedbackId, student_id: id }
    });
    return { feedback: { feedback_id: feedbackId, student_id: id } };
  }
}
