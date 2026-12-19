export type StoredUser = {
  id: string;
  full_name: string;
  email: string;
  role: string;
};

export type ApiDocument = {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  status: "processing" | "ready" | "failed";
  chunk_count: number;
  error_message: string | null;
  created_at: string;
  graph_status: "pending" | "processing" | "ready" | "failed" | "skipped";
  graph_error: string | null;
};

export type QuestionSource = {
  document_id: string;
  file_name: string;
  page_number: number;
  page_end_number: number;
  dieu: string | null;
  score: number;
  excerpt: string;
};

export type ApiMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources: QuestionSource[] | null;
  created_at: string;
};

export type HistoryStatus = "active" | "archived";

export type HistoryInfo = {
  history_id: string;
  user_id?: string;
  title: string;
  status: HistoryStatus;
  created_at: string;
  updated_at: string;
};

export type HistorySnapshot = HistoryInfo & {
  documents: ApiDocument[];
  messages: ApiMessage[];
};

export type HistorySummary = {
  history_id: string;
  title: string;
  status: HistoryStatus;
  created_at: string;
  updated_at: string;
};

export type DeletedHistorySummary = HistorySummary & {
  user_id: string;
  deleted_at: string;
};

export type UploadResult = {
  documents: ApiDocument[];
  errors: Array<{ file_name: string; message: string }>;
};

export type QuestionTrace = {
  route?: string;
  scope?: string;
  coverage?: string | Record<string, unknown>;
  router_source?: string;
  total_time_ms?: number;
  warnings?: string[];
  effect_status?: string;
  citation_validation?: {
    citation_count?: number;
    coverage?: number;
    claim_count?: number;
    cited_claim_count?: number;
    claim_coverage?: number;
    has_valid_citation?: boolean;
  };
  [key: string]: unknown;
};

export type QuestionResult = {
  question: string;
  answer: string;
  sources: QuestionSource[];
  retrieved_count: number;
  trace?: QuestionTrace | null;
};

export type LegalGraphDocument = {
  id: string;
  upload_document_id: string | null;
  document_number: string | null;
  normalized_document_number?: string | null;
  document_type: string | null;
  title: string | null;
  issuing_authority?: string | null;
  signer?: string | null;
  issued_date?: string | null;
  effective_date: string | null;
  expiry_date?: string | null;
  primary_linh_vuc_code: string | null;
  status_declared?: string | null;
  source_type: "user_upload" | "referenced_only";
  extraction_confidence?: number | null;
  verification_status: string;
};

export type LegalGraphRelation = {
  id: string;
  history_id: string;
  source_document_id: string;
  target_document_id: string;
  relation_type: string;
  relation_effective_date: string | null;
  affected_provisions: string | null;
  raw_target_reference: string | null;
  confidence: number;
  created_at: string;
};

export type LegalGraphEvidence = {
  id: string;
  relation_id: string;
  upload_document_id: string;
  element_id: string;
  page_number: number;
  page_end_number: number;
  quote: string;
  extractor?: string | null;
};

export type LegalGraphProvision = {
  id: string;
  document_id: string;
  parent_provision_id: string | null;
  provision_type: string;
  article_number: string | null;
  clause_number: string | null;
  point_number: string | null;
  heading: string | null;
  element_id: string;
  page_number: number;
  page_end_number: number;
  text: string;
};

export type LegalGraphSnapshot = {
  documents: LegalGraphDocument[];
  fields: Array<{
    document_id: string;
    linh_vuc_code: string;
    is_primary: number;
    confidence?: number;
  }>;
  provisions: LegalGraphProvision[];
  relations: LegalGraphRelation[];
  relation_provisions: Array<{
    relation_id: string;
    target_provision_id: string;
    relation_type: string;
  }>;
  evidence: LegalGraphEvidence[];
  metadata_evidence: Array<Record<string, unknown>>;
  pagination: {
    limit: number;
    offset: number;
    document_total: number;
    relation_total: number;
    provision_total: number;
  };
};

export type LegalProvisionsResponse = {
  items: LegalGraphProvision[];
  versions: Array<{
    id: string;
    legal_document_id: string;
    upload_document_id: string;
    file_name: string;
    is_latest: number;
    created_at: string;
  }>;
  limit: number;
  offset: number;
};

export type HealthStatus = {
  status: string;
  version: string;
  embedding_provider: string;
  embedding_model: string;
  embedding_dimension: number;
  generation_provider: string;
  generation_model: string;
  gemini_configured: boolean;
  hyde_enabled: boolean;
  reranker_model: string;
  reranker_loaded: boolean;
  vector_count: number;
};

export const USER_STORAGE_KEY = "slaw.user";
export const HISTORY_STORAGE_KEY = "slaw.rag.history_id";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  process.env.NEXT_PUBLIC_RAG_API_BASE_URL ??
  "/api/v1";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isUnauthorizedError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

export function readStoredUser(): StoredUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(USER_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredUser>;
    if (!parsed.id || !parsed.role) {
      window.localStorage.removeItem(USER_STORAGE_KEY);
      return null;
    }
    return {
      id: parsed.id,
      full_name: (parsed.full_name ?? "").trim() || parsed.email || parsed.id,
      email: parsed.email ?? "",
      role: parsed.role,
    };
  } catch {
    window.localStorage.removeItem(USER_STORAGE_KEY);
    return null;
  }
}

export function saveStoredUser(user: StoredUser): void {
  if (typeof window === "undefined") return;
  const previous = readStoredUser();
  if (previous && previous.id !== user.id) {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  }
  window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(USER_STORAGE_KEY);
  window.localStorage.removeItem(HISTORY_STORAGE_KEY);
}

type ValidationDetail = {
  loc?: Array<string | number>;
  msg?: string;
};

function formatErrorMessage(payload: unknown, status: number): string {
  if (!payload || typeof payload !== "object") {
    if (status === 502 || status === 503 || status === 504) {
      return "Dịch vụ backend tạm thời không phản hồi. Hãy kiểm tra container backend.";
    }
    return `Yêu cầu tới máy chủ thất bại (HTTP ${status}).`;
  }

  const record = payload as {
    detail?: unknown;
    message?: unknown;
    error?: {
      code?: string;
      message?: string;
      details?: ValidationDetail[];
    };
  };

  if (Array.isArray(record.error?.details) && record.error.details.length > 0) {
    const first = record.error.details[0];
    const cleanedMsg = (first.msg || "").replace(/^Value error,\s*/i, "").trim();
    if (cleanedMsg) {
      return cleanedMsg;
    }
  }

  if (typeof record.error?.message === "string" && record.error.message.trim()) {
    const msg = record.error.message.trim();
    if (msg.startsWith("<!DOCTYPE") || msg.startsWith("<html")) {
      return `Máy chủ trả về lỗi giao thức (HTTP ${status}).`;
    }
    return msg;
  }

  if (typeof record.detail === "string" && record.detail.trim()) {
    return record.detail.trim();
  }

  if (Array.isArray(record.detail) && record.detail.length > 0) {
    const first = record.detail[0] as ValidationDetail;
    const cleaned = (first?.msg || "").replace(/^Value error,\s*/i, "").trim();
    if (cleaned) return cleaned;
  }

  if (typeof record.message === "string" && record.message.trim()) {
    return record.message.trim();
  }

  return `Yêu cầu tới máy chủ thất bại (HTTP ${status}).`;
}

async function readPayload(response: Response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: { message: text } };
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${url}`, {
      credentials: "include",
      ...init,
    });
  } catch {
    throw new ApiError(
      "Không kết nối được máy chủ SLAW (FastAPI). Hãy kiểm tra dịch vụ backend đang hoạt động.",
      0,
      "NETWORK_ERROR",
    );
  }
  const payload = await readPayload(response);
  if (!response.ok) {
    const message = formatErrorMessage(payload, response.status);
    const code =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { code?: string } }).error?.code
        : undefined;
    throw new ApiError(message, response.status, code);
  }
  return payload as T;
}

export async function getHealth(): Promise<HealthStatus> {
  return request<HealthStatus>("/health");
}

export async function register(input: {
  full_name: string;
  email: string;
  password: string;
  confirm_password: string;
}): Promise<{ message: string; user: StoredUser }> {
  return request<{ message: string; user: StoredUser }>("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function login(
  email: string,
  password: string,
): Promise<{ message: string; user: StoredUser }> {
  return request<{ message: string; user: StoredUser }>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export async function logout(): Promise<void> {
  await request<{ message: string } | null>("/auth/logout", { method: "POST" });
}

export function createHistory(question?: string): Promise<HistoryInfo> {
  const body = question ? JSON.stringify({ question }) : undefined;
  return request<HistoryInfo>("/histories", {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body,
  });
}

export function getHistory(historyId: string): Promise<HistorySnapshot> {
  return request<HistorySnapshot>(`/histories/${historyId}`);
}

export async function closeHistory(historyId: string): Promise<void> {
  await request<null>(`/histories/${historyId}`, { method: "DELETE" });
}

export function uploadHistoryDocuments(
  historyId: string,
  files: File[],
): Promise<UploadResult> {
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  return request<UploadResult>(`/histories/${historyId}/documents`, {
    method: "POST",
    body,
  });
}

export async function deleteHistoryDocument(
  historyId: string,
  documentId: string,
): Promise<void> {
  await request<null>(`/histories/${historyId}/documents/${documentId}`, {
    method: "DELETE",
  });
}

export async function clearHistoryDocuments(historyId: string): Promise<void> {
  await request<null>(`/histories/${historyId}/documents`, {
    method: "DELETE",
  });
}

export function askHistoryQuestion(
  historyId: string,
  question: string,
  topK = 8,
  debug = false,
): Promise<QuestionResult> {
  return request<QuestionResult>(`/histories/${historyId}/questions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, top_k: topK, debug }),
  });
}

export function listHistories(): Promise<HistorySummary[]> {
  return request<HistorySummary[]>("/histories");
}

export function listDeletedHistories(): Promise<DeletedHistorySummary[]> {
  return request<DeletedHistorySummary[]>("/admin/histories/deleted");
}

export function restoreDeletedHistory(historyId: string): Promise<HistoryInfo> {
  return request<HistoryInfo>(`/admin/histories/${historyId}/restore`, {
    method: "PATCH",
  });
}

export function archiveHistory(historyId: string): Promise<HistoryInfo> {
  return request<HistoryInfo>(`/histories/${historyId}/archive`, {
    method: "PATCH",
  });
}

export function reopenHistory(historyId: string): Promise<HistoryInfo> {
  return request<HistoryInfo>(`/histories/${historyId}/reopen`, {
    method: "PATCH",
  });
}

export function getLegalGraph(
  historyId: string,
  limit = 100,
): Promise<LegalGraphSnapshot> {
  return request<LegalGraphSnapshot>(
    `/histories/${historyId}/legal-graph?limit=${limit}`,
  );
}

export function getLegalDocumentProvisions(
  historyId: string,
  legalDocumentId: string,
  limit = 120,
): Promise<LegalProvisionsResponse> {
  return request<LegalProvisionsResponse>(
    `/histories/${historyId}/legal-graph/documents/${legalDocumentId}/provisions?limit=${limit}`,
  );
}

export function rebuildDocumentGraph(
  historyId: string,
  uploadDocumentId: string,
): Promise<{ document_id: string; graph_status: string }> {
  return request<{ document_id: string; graph_status: string }>(
    `/histories/${historyId}/legal-graph/uploads/${uploadDocumentId}/rebuild`,
    { method: "POST" },
  );
}

export const LEGAL_RELATION_LABELS: Record<string, string> = {
  SUA_DOI: "Sửa đổi",
  BO_SUNG: "Bổ sung",
  SUA_DOI_BO_SUNG: "Sửa đổi, bổ sung",
  BAI_BO: "Bãi bỏ",
  BAI_BO_MOT_PHAN: "Bãi bỏ một phần",
  THAY_THE: "Thay thế",
  DINH_CHI: "Đình chỉ hiệu lực",
  GIA_HAN: "Gia hạn",
  HUONG_DAN_THI_HANH: "Hướng dẫn thi hành",
  QUY_DINH_CHI_TIET: "Quy định chi tiết",
  CAN_CU: "Căn cứ ban hành",
  HOP_NHAT: "Hợp nhất",
};

export const QUERY_INTENT_LABELS: Record<string, string> = {
  fact_lookup: "Tra cứu quy định chi tiết",
  document_summary: "Tóm tắt văn bản",
  multi_document_synthesis: "Tổng hợp đa văn bản",
  compare: "Đối chiếu & so sánh",
  relationship: "Quan hệ pháp lý",
  current_effect_check: "Kiểm tra hiệu lực",
};

export function formatRelationType(type: string): string {
  return LEGAL_RELATION_LABELS[type] ?? type;
}

export function formatQueryIntent(route?: string): string {
  if (!route) return "Truy hồi ngữ nghĩa";
  return QUERY_INTENT_LABELS[route] ?? route;
}
