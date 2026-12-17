import { Injectable } from '@nestjs/common';
import { DataService } from '../data/data.service';
import { ToolError } from '../common/errors';

@Injectable()
export class AuthzService {
  constructor(private readonly data: DataService) {}

  validateCaller(callerId: unknown, role: unknown): { callerId: string; role: 'teen' | 'parent' | 'coach' } {
    if (typeof callerId !== 'string' || callerId.trim() === '') {
      throw new ToolError('invalid_request', 'caller_id is required');
    }
    if (typeof role !== 'string' || !['teen', 'parent', 'coach'].includes(role)) {
      throw new ToolError('invalid_request', 'role must be teen, parent, or coach');
    }
    const id = callerId.trim();
    let exists = false;
    if (role === 'teen') exists = this.data.students.some(s => s.student_id === id);
    if (role === 'parent') exists = this.data.parents.some(p => p.parent_id === id);
    if (role === 'coach') exists = this.data.coaches.some(c => c.coach_id === id);
    if (!exists) throw new ToolError('forbidden', 'Caller is not authorized');
    return { callerId: id, role: role as 'teen' | 'parent' | 'coach' };
  }

  allowedStudentIds(callerId: string, role: 'teen' | 'parent' | 'coach'): Set<string> {
    if (role === 'teen') return new Set([callerId]);
    if (role === 'parent') {
      const parent = this.data.parents.find(p => p.parent_id === callerId);
      const parentIds = new Set(parent?.student_ids ?? []);
      return new Set(this.data.students
        .filter(s => parentIds.has(s.student_id) && (s.parent_ids ?? []).includes(callerId))
        .map(s => s.student_id));
    }
    const coach = this.data.coaches.find(c => c.coach_id === callerId);
    const coachIds = new Set(coach?.student_ids ?? []);
    return new Set(this.data.students
      .filter(s => s.coach_id === callerId && coachIds.has(s.student_id))
      .map(s => s.student_id));
  }

  requireStudent(callerId: string, role: 'teen' | 'parent' | 'coach', studentId: unknown): string {
    if (typeof studentId !== 'string' || studentId.trim() === '') {
      throw new ToolError('invalid_request', 'student_id is required');
    }
    const id = studentId.trim();
    if (!this.allowedStudentIds(callerId, role).has(id)) {
      if (!this.data.students.some(s => s.student_id === id)) {
        throw new ToolError('not_found', 'Student not found');
      }
      throw new ToolError('forbidden', 'Caller cannot access this student');
    }
    return id;
  }

  requireSession(callerId: string, role: 'teen' | 'parent' | 'coach', sessionId: unknown): any {
    if (typeof sessionId !== 'string' || sessionId.trim() === '') {
      throw new ToolError('invalid_request', 'session_id is required');
    }
    const id = sessionId.trim();
    const sessions = this.data.sessions.filter(s => s.session_id === id);
    if (sessions.length === 0) throw new ToolError('not_found', 'Session not found');
    const session = sessions[0];
    this.requireStudent(callerId, role, session.student_id);
    return session;
  }
}
