// errors.ts — the client's typed view of RFC 9457 problem documents
// (docs/08 §4.4). Clients branch on `code`, never on `detail`.
export interface ProblemField {
  path: string;
  code: string;
  message: string;
}

export interface ProblemDocument {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: string;
  requestId?: string;
  errors?: ProblemField[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly requestId: string | null;
  readonly errors: ProblemField[];

  constructor(status: number, problem: ProblemDocument) {
    super(problem.detail ?? problem.title ?? `Request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.code = problem.code ?? "internal_error";
    this.detail = problem.detail ?? problem.title ?? "Request failed";
    this.requestId = problem.requestId ?? null;
    this.errors = problem.errors ?? [];
  }
}
