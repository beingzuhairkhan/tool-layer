export const toolDefinitions = [
  {
    name: 'list_students',
    description: 'Use when the caller asks which students they can act for, optionally matching a partial name; do not use it to look up an unrelated student. Pass name only when a name filter is useful; it is case-insensitive and partial. Returns an empty list when no authorized student matches. Privacy: only the caller’s linked/assigned students are considered.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'Optional partial student name; trimmed and matched case-insensitively.' } } }
  },
  {
    name: 'get_roadmap',
    description: 'Use when asked about an authorized student’s goals or milestones; do not call for a student outside the caller’s access. Pass that student’s exact student_id. An empty goals structure means no roadmap is available; forbidden means the student is not linked to the caller, not_found means the student ID does not exist.',
    parameters: { type: 'object', required: ['student_id'], properties: { student_id: { type: 'string', description: 'Exact student_id from the caller’s allowed students.' } } }
  },
  {
    name: 'list_sessions',
    description: 'Use when asked about an authorized student’s sessions; do not use for another student. Pass exact student_id and optionally status="upcoming" or "past". Upcoming is sorted earliest first; past is sorted latest first, with completed/cancelled or elapsed sessions classified as past. invalid_request means an unsupported status; forbidden means no access.',
    parameters: { type: 'object', required: ['student_id'], properties: { student_id: { type: 'string', description: 'Exact authorized student ID.' }, status: { type: 'string', enum: ['upcoming', 'past'], description: 'Optional exact session category.' } } }
  },
  {
    name: 'get_progress',
    description: 'Use when asked for progress entries for an authorized student; do not request another student’s progress. Pass exact student_id and optional inclusive from/to dates in YYYY-MM-DD format; omit either bound to leave it open. Results are chronological; an empty list means no matching entries. invalid_request means a malformed date or from after to; forbidden means no access.',
    parameters: { type: 'object', required: ['student_id'], properties: { student_id: { type: 'string', description: 'Exact authorized student ID.' }, from: { type: 'string', description: 'Optional inclusive lower date bound, YYYY-MM-DD.' }, to: { type: 'string', description: 'Optional inclusive upper date bound, YYYY-MM-DD.' } } }
  },
  {
    name: 'search_faqs',
    description: 'Use to answer a general programme question when the FAQ data may contain the answer; do not use it for student-specific records or actions. Pass a non-empty natural-language query. Empty results mean no sufficiently relevant FAQ was found; do not guess. Internal-audience FAQs are coach-only; invalid_request means query is missing/empty.',
    parameters: { type: 'object', required: ['query'], properties: { query: { type: 'string', description: 'Non-empty natural-language FAQ question or search phrase.' } } }
  },
  {
    name: 'reschedule_session',
    description: 'Use only when the caller explicitly requests moving a session they are authorized to access; do not use for past, completed, cancelled, or conflicting sessions. Pass session_id and new_datetime as a future ISO 8601 datetime including timezone. Success updates the session and logs the action; invalid_request means the move is not allowed or input is invalid, needs_clarification means a schedule conflict, forbidden means no access.',
    parameters: { type: 'object', required: ['session_id', 'new_datetime'], properties: { session_id: { type: 'string', description: 'Exact ID of the authorized student’s session.' }, new_datetime: { type: 'string', description: 'Requested future ISO 8601 datetime including timezone.' } } }
  },
  {
    name: 'escalate_to_coach',
    description: 'Use when an authorized student’s concern needs follow-up by their assigned coach; do not use to contact anyone or for an unauthorized student. Pass student_id, a short reason code, and a concise non-empty summary. Success creates and logs a coach task only (no message is sent); forbidden means no access, not_found means the assigned coach is unavailable.',
    parameters: { type: 'object', required: ['student_id', 'reason', 'summary'], properties: { student_id: { type: 'string', description: 'Exact authorized student ID.' }, reason: { type: 'string', description: 'Short non-empty escalation reason.' }, summary: { type: 'string', description: 'Non-empty context for the assigned coach.' } } }
  },
  {
    name: 'log_feedback',
    description: 'Use when recording feedback or a complaint for an authorized student; do not use for another student or to send a message. Pass student_id and non-empty feedback text. Success stores and logs feedback only (no notification is sent); forbidden means the caller cannot access that student, invalid_request means required input is missing.',
    parameters: { type: 'object', required: ['student_id', 'text'], properties: { student_id: { type: 'string', description: 'Exact authorized student ID.' }, text: { type: 'string', description: 'Non-empty feedback or complaint text to record.' } } }
  }
];
