export type ErrorCode = 'forbidden' | 'not_found' | 'invalid_request' | 'needs_clarification';

export class ToolError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(message);
  }
}
