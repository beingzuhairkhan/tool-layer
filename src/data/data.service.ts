import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

const dataDir = path.join(process.cwd(), 'data');

function readJson<T>(name: string): T {
  return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8')) as T;
}

@Injectable()
export class DataService {
  students: any[];
  parents: any[];
  coaches: any[];
  roadmaps: any[];
  sessions: any[];
  progress: any[];
  faqs: any[];
  meta: any;
  sampleCalls: any[];

  constructor() {
    this.students = [];
    this.parents = [];
    this.coaches = [];
    this.roadmaps = [];
    this.sessions = [];
    this.progress = [];
    this.faqs = [];
    this.meta = {};
    this.sampleCalls = [];
    this.reset();
  }

  reset(): void {
    this.students = readJson<any[]>('students.json');
    this.parents = readJson<any[]>('parents.json');
    this.coaches = readJson<any[]>('coaches.json');
    this.roadmaps = readJson<any[]>('roadmaps.json');
    this.sessions = readJson<any[]>('sessions.json');
    this.progress = readJson<any[]>('progress_logs.json');
    this.faqs = readJson<any[]>('faqs.json');
    this.meta = readJson<any>('meta.json');
    this.sampleCalls = readJson<any[]>('sample_calls.json');
    const logPath = path.join(process.cwd(), 'actions_log.jsonl');
    fs.writeFileSync(logPath, '');
  }

  appendAction(entry: any): void {
    const logPath = path.join(process.cwd(), 'actions_log.jsonl');
    fs.appendFileSync(logPath, JSON.stringify(entry) + '\n');
  }
}
