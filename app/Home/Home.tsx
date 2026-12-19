"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Icon, SlawEmblem, type IconName } from "../components/Icons";
import { LegalGraphPanel } from "./LegalGraphPanel";
import { LegalMarkdown } from "./LegalMarkdown";
import styles from "./Home.module.css";
import {
  ApiError,
  HISTORY_STORAGE_KEY,
  archiveHistory,
  askHistoryQuestion,
  clearHistoryDocuments,
  clearStoredSession,
  closeHistory,
  createHistory,
  deleteHistoryDocument,
  formatQueryIntent,
  getHealth,
  getHistory,
  getLegalGraph,
  isUnauthorizedError,
  listDeletedHistories,
  listHistories,
  logout,
  readStoredUser,
  rebuildDocumentGraph,
  reopenHistory,
  restoreDeletedHistory,
  uploadHistoryDocuments,
  type ApiDocument,
  type DeletedHistorySummary,
  type HealthStatus,
  type HistorySnapshot,
  type HistoryStatus,
  type HistorySummary,
  type LegalGraphSnapshot,
  type QuestionSource,
  type QuestionTrace,
  type StoredUser,
} from "./api";

const MAX_FILES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ["pdf"];

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  attachments?: string[];
  sources?: QuestionSource[];
  trace?: QuestionTrace | null;
  error?: boolean;
  retryQuestion?: string;
};

type LegalPromptSuggestion = {
  category: string;
  icon: IconName;
  prompt: string;
};

const SINGLE_DOC_PROMPTS: LegalPromptSuggestion[] = [
  {
    category: "Tóm tắt văn bản",
    icon: "bookOpen",
    prompt:
      "Tóm tắt phạm vi điều chỉnh, đối tượng áp dụng và các nội dung cốt lõi của văn bản này.",
  },
  {
    category: "Tra cứu quy định",
    icon: "scales",
    prompt:
      "Các điều kiện, quyền hạn, nghĩa vụ và trường hợp ngoại lệ đáng chú ý nhất trong tài liệu là gì?",
  },
  {
    category: "Kiểm tra hiệu lực",
    icon: "shieldCheck",
    prompt:
      "Văn bản này có hiệu lực thi hành từ thời điểm nào và có điều khoản chuyển tiếp gì không?",
  },
  {
    category: "Quan hệ pháp lý",
    icon: "graph",
    prompt:
      "Liệt kê các văn bản được căn cứ, sửa đổi, bổ sung, thay thế hoặc bãi bỏ trong tài liệu đã tải lên.",
  },
];

const MULTI_DOC_PROMPT: LegalPromptSuggestion = {
  category: "Đối chiếu đa văn bản",
  icon: "layers",
  prompt:
    "So sánh điểm giống và khác nhau về các quy định chính giữa các văn bản đã tải lên trong phiên.",
};

function makeId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function fileSignature(file: File): string {
  return `${file.name}-${file.size}`;
}

function extensionOf(fileName: string): string {
  return fileName.split(".").pop()?.toLowerCase() || "";
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatScoreLabel(score: number): string {
  if (!Number.isFinite(score)) return "";
  if (score === 1) return "Toàn văn";
  if (score >= 0 && score <= 1) return `${Math.round(score * 100)}%`;
  return `Điểm ${score.toFixed(2)}`;
}

function describeDocumentStatus(doc: ApiDocument): string {
  if (doc.status === "processing") return "Đang lập chỉ mục…";
  if (doc.status === "failed") return "Lỗi lập chỉ mục";
  const chunks = `${doc.chunk_count} đoạn`;
  if (doc.graph_status === "processing" || doc.graph_status === "pending") {
    return `${chunks} · đang dựng đồ thị`;
  }
  if (doc.graph_status === "failed") {
    return `${chunks} · đồ thị lỗi`;
  }
  if (doc.graph_status === "ready") {
    return `${chunks} · đồ thị sẵn sàng`;
  }
  return chunks;
}

function messagesFromSnapshot(snapshot: HistorySnapshot): ChatMessage[] {
  return snapshot.messages.map((msg) => ({
    id: `server-${msg.id}`,
    role: msg.role,
    content: msg.content,
    createdAt: msg.created_at,
    sources: msg.sources ?? undefined,
  }));
}

async function restoreStoredHistory(): Promise<HistorySnapshot | null> {
  const stored = window.localStorage.getItem(HISTORY_STORAGE_KEY);
  if (!stored) return null;
  try {
    return await getHistory(stored);
  } catch (error) {
    if (error instanceof ApiError && [404, 410].includes(error.status)) {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
      return null;
    }
    throw error;
  }
}

export default function Home() {
  const router = useRouter();

  // Workspace view & panels
  const [view, setView] = useState<"chat" | "history" | "trash">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Retrieval options
  const [topK, setTopK] = useState<number>(8);
  const [debugTrace, setDebugTrace] = useState<boolean>(false);

  // Auth & system health
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Active conversation state
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [historyTitle, setHistoryTitle] = useState<string>(
    "Phiên tra cứu pháp luật mới",
  );
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>("active");
  const [documents, setDocuments] = useState<ApiDocument[]>([]);
  const [legalGraph, setLegalGraph] = useState<LegalGraphSnapshot | null>(null);
  const [isGraphRefreshing, setIsGraphRefreshing] = useState(false);
  const [rebuildingDocId, setRebuildingDocId] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  // Loading & interactive states
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmClearDocs, setConfirmClearDocs] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [highlightedSourceKey, setHighlightedSourceKey] = useState<
    string | null
  >(null);
  const [expandedAllMessages, setExpandedAllMessages] = useState<
    Record<string, boolean>
  >({});

  // History & Admin Trash lists
  const [historyList, setHistoryList] = useState<HistorySummary[]>([]);
  const [deletedHistoryList, setDeletedHistoryList] = useState<
    DeletedHistorySummary[]
  >([]);
  const [isHistoryListLoading, setIsHistoryListLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [historyFilter, setHistoryFilter] = useState<
    "all" | "active" | "archived"
  >("all");
  const [confirmDeleteHistoryId, setConfirmDeleteHistoryId] = useState<
    string | null
  >(null);

  const initializationRef = useRef<Promise<void> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const handleUnauthorized = useCallback(() => {
    clearStoredSession();
    router.replace("/?expired=1");
  }, [router]);

  const refreshHistoryListSilently = useCallback(async () => {
    try {
      const items = await listHistories();
      setHistoryList(items);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
      }
    }
  }, [handleUnauthorized]);

  const refreshLegalGraph = useCallback(
    async (targetHistoryId: string) => {
      setIsGraphRefreshing(true);
      try {
        const snapshot = await getLegalGraph(targetHistoryId);
        setLegalGraph(snapshot);
      } catch (err) {
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        setLegalGraph(null);
      } finally {
        setIsGraphRefreshing(false);
      }
    },
    [handleUnauthorized],
  );

  // Initial load: health, auth check via /histories, and stored session snapshot
  useEffect(() => {
    let active = true;

    getHealth()
      .then((res) => {
        if (active) setHealth(res);
      })
      .catch(() => undefined);

    const runInit = async () => {
      const storedProfile = readStoredUser();
      try {
        const [histories, snapshot] = await Promise.all([
          listHistories(),
          restoreStoredHistory(),
        ]);
        if (!active) return;
        setCurrentUser(storedProfile);
        setHistoryList(histories);
        if (snapshot) {
          setHistoryId(snapshot.history_id);
          setHistoryTitle(snapshot.title || "Cuộc trò chuyện mới");
          setHistoryStatus(snapshot.status);
          setDocuments(snapshot.documents);
          setMessages(messagesFromSnapshot(snapshot));
        } else {
          setHistoryId(null);
          setHistoryTitle("Phiên tra cứu pháp luật mới");
          setHistoryStatus("active");
          setDocuments([]);
          setMessages([]);
        }
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : "Không khởi tạo được không gian làm việc.",
        );
      } finally {
        if (active) setIsHistoryLoading(false);
      }
    };

    initializationRef.current ??= runInit();
    return () => {
      active = false;
    };
  }, [handleUnauthorized]);

  // Close overlays on Escape & outside click for settings popover
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setSidebarOpen(false);
        setSettingsOpen(false);
        setConfirmClearDocs(false);
        setConfirmDeleteHistoryId(null);
      }
    }
    function onPointerDown(event: MouseEvent) {
      if (
        settingsOpen &&
        settingsRef.current &&
        event.target instanceof Node &&
        !settingsRef.current.contains(event.target)
      ) {
        setSettingsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [settingsOpen]);

  // Scroll to bottom when messages or asking state changes
  useEffect(() => {
    if (view === "chat") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, isAsking, view]);

  // Auto-resize composer textarea
  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "0px";
    textareaRef.current.style.height = `${Math.min(
      textareaRef.current.scrollHeight,
      150,
    )}px`;
  }, [draft]);

  // Poll while ANY document is indexing OR building legal graph
  const hasBackgroundWork = useMemo(
    () =>
      documents.some(
        (doc) =>
          doc.status === "processing" ||
          (doc.status === "ready" &&
            (doc.graph_status === "processing" ||
              doc.graph_status === "pending")),
      ),
    [documents],
  );

  useEffect(() => {
    if (!historyId || !hasBackgroundWork) return;
    let inFlight = false;
    let attempts = 0;
    const targetId = historyId;

    const timer = window.setInterval(() => {
      if (inFlight) return;
      attempts += 1;
      if (attempts > 120) {
        window.clearInterval(timer);
        return;
      }
      inFlight = true;
      void getHistory(targetId)
        .then((snapshot) => {
          setDocuments(snapshot.documents);
          const stillBusy = snapshot.documents.some(
            (d) =>
              d.status === "processing" ||
              (d.status === "ready" &&
                (d.graph_status === "processing" ||
                  d.graph_status === "pending")),
          );
          if (!stillBusy) {
            window.clearInterval(timer);
            void refreshLegalGraph(targetId);
          }
        })
        .catch((err) => {
          if (isUnauthorizedError(err)) {
            window.clearInterval(timer);
            handleUnauthorized();
          }
        })
        .finally(() => {
          inFlight = false;
        });
    }, 1600);

    return () => window.clearInterval(timer);
  }, [historyId, hasBackgroundWork, refreshLegalGraph, handleUnauthorized]);

  // Fetch legal graph whenever ready documents or graph readiness changes
  const graphSignature = useMemo(
    () =>
      documents
        .filter((d) => d.status === "ready")
        .map((d) => `${d.id}:${d.graph_status}`)
        .join("|"),
    [documents],
  );

  useEffect(() => {
    if (!historyId || !graphSignature) return;
    let active = true;
    getLegalGraph(historyId)
      .then((snapshot) => {
        if (active) setLegalGraph(snapshot);
      })
      .catch((err) => {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        setLegalGraph(null);
      });
    return () => {
      active = false;
    };
  }, [historyId, graphSignature, handleUnauthorized]);

  const activeLegalGraph = useMemo(
    () => (historyId && graphSignature ? legalGraph : null),
    [historyId, graphSignature, legalGraph],
  );

  const readyDocuments = useMemo(
    () => documents.filter((d) => d.status === "ready"),
    [documents],
  );

  const activeDocCount = useMemo(
    () => documents.filter((d) => d.status !== "failed").length,
    [documents],
  );

  const pendingNames = useMemo(
    () =>
      documents
        .filter((d) => pendingIds.includes(d.id))
        .map((d) => d.file_name),
    [documents, pendingIds],
  );

  const legalDocByUploadId = useMemo(
    () =>
      new Map(
        (activeLegalGraph?.documents ?? [])
          .filter((item) => item.upload_document_id)
          .map((item) => [item.upload_document_id as string, item]),
      ),
    [activeLegalGraph],
  );

  const graphNodeCount =
    activeLegalGraph?.pagination?.document_total ??
    activeLegalGraph?.documents?.length ??
    0;

  const filteredHistoryList = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return historyList.filter((item) => {
      if (historyFilter !== "all" && item.status !== historyFilter) {
        return false;
      }
      if (!q) return true;
      return (item.title || "").toLowerCase().includes(q);
    });
  }, [historyList, historySearch, historyFilter]);

  const filteredDeletedList = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return deletedHistoryList;
    return deletedHistoryList.filter(
      (item) =>
        (item.title || "").toLowerCase().includes(q) ||
        item.user_id.toLowerCase().includes(q),
    );
  }, [deletedHistoryList, historySearch]);

  const promptSuggestions = useMemo(() => {
    if (readyDocuments.length >= 2) {
      return [MULTI_DOC_PROMPT, ...SINGLE_DOC_PROMPTS.slice(0, 3)];
    }
    return SINGLE_DOC_PROMPTS;
  }, [readyDocuments.length]);

  async function ensureActiveHistory(targetId: string): Promise<void> {
    if (historyStatus !== "archived") return;
    const reopened = await reopenHistory(targetId);
    setHistoryStatus(reopened.status);
    setHistoryList((prev) =>
      prev.map((item) =>
        item.history_id === targetId
          ? { ...item, status: reopened.status, updated_at: reopened.updated_at }
          : item,
      ),
    );
  }

  async function handleReopenActive() {
    if (!historyId) return;
    setError("");
    try {
      await ensureActiveHistory(historyId);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không thể mở lại phiên tra cứu.",
      );
    }
  }

  async function addFiles(fileList: FileList | null) {
    if (isUploading || isAsking || isHistoryLoading) return;
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    setError("");
    setConfirmClearDocs(false);

    const known = new Set(
      documents.map((item) => `${item.file_name}-${item.size_bytes}`),
    );
    const accepted: File[] = [];
    const rejected: string[] = [];

    incoming.forEach((file) => {
      const sig = fileSignature(file);
      if (known.has(sig)) {
        rejected.push(`${file.name}: đã có trong phiên`);
        return;
      }
      if (!ALLOWED_EXTENSIONS.includes(extensionOf(file.name))) {
        rejected.push(`${file.name}: chỉ hỗ trợ định dạng PDF`);
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        rejected.push(`${file.name}: vượt quá giới hạn 10 MB`);
        return;
      }
      if (activeDocCount + accepted.length >= MAX_FILES) {
        rejected.push(`Tối đa ${MAX_FILES} tài liệu trong một phiên`);
        return;
      }
      accepted.push(file);
      known.add(sig);
    });

    if (!accepted.length) {
      if (rejected.length) setError(rejected.join(" · "));
      return;
    }

    let activeHistoryId = historyId;
    try {
      if (!activeHistoryId) {
        const created = await createHistory();
        window.localStorage.setItem(HISTORY_STORAGE_KEY, created.history_id);
        setHistoryId(created.history_id);
        setHistoryTitle(created.title || "Cuộc trò chuyện mới");
        setHistoryStatus(created.status);
        activeHistoryId = created.history_id;
        void refreshHistoryListSilently();
      } else if (historyStatus === "archived") {
        await ensureActiveHistory(activeHistoryId);
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không khởi tạo được phiên mới.",
      );
      return;
    }

    const oldIds = new Set(documents.map((d) => d.id));
    setIsUploading(true);
    try {
      const result = await uploadHistoryDocuments(activeHistoryId, accepted);
      setDocuments(result.documents);
      setPendingIds((current) => [
        ...current,
        ...result.documents
          .filter((item) => !oldIds.has(item.id) && item.status === "processing")
          .map((item) => item.id),
      ]);
      const allErrors = [
        ...rejected,
        ...result.errors.map((item) => `${item.file_name}: ${item.message}`),
      ];
      if (allErrors.length) setError(allErrors.join(" · "));
      setView("chat");
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không thể tải tài liệu lên.",
      );
    } finally {
      setIsUploading(false);
    }
  }

  async function removeFile(documentId: string) {
    if (!historyId || isUploading || isAsking || isHistoryLoading) return;
    setError("");
    try {
      if (historyStatus === "archived") {
        await ensureActiveHistory(historyId);
      }
      await deleteHistoryDocument(historyId, documentId);
      setDocuments((current) => current.filter((d) => d.id !== documentId));
      setPendingIds((current) => current.filter((id) => id !== documentId));
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không thể xóa tài liệu.",
      );
    }
  }

  async function clearAllFiles() {
    if (!historyId || isUploading || isAsking || isHistoryLoading) return;
    setError("");
    setConfirmClearDocs(false);
    try {
      if (historyStatus === "archived") {
        await ensureActiveHistory(historyId);
      }
      await clearHistoryDocuments(historyId);
      setDocuments([]);
      setLegalGraph(null);
      setPendingIds([]);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không thể xóa danh sách tài liệu.",
      );
    }
  }

  async function handleRebuildGraph(uploadDocumentId: string) {
    if (!historyId || rebuildingDocId) return;
    setRebuildingDocId(uploadDocumentId);
    setError("");
    try {
      if (historyStatus === "archived") {
        await ensureActiveHistory(historyId);
      }
      await rebuildDocumentGraph(historyId, uploadDocumentId);
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === uploadDocumentId ? { ...d, graph_status: "processing" } : d,
        ),
      );
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không thể dựng lại đồ thị pháp lý.",
      );
    } finally {
      setRebuildingDocId(null);
    }
  }

  async function startNewSession() {
    if (isHistoryLoading || isUploading || isAsking) return;
    setIsHistoryLoading(true);
    setError("");
    setConfirmClearDocs(false);
    try {
      if (historyId && (documents.length > 0 || messages.length > 0)) {
        try {
          await archiveHistory(historyId);
        } catch {
          /* ignore if already archived/deleted */
        }
      }
      const created = await createHistory();
      window.localStorage.setItem(HISTORY_STORAGE_KEY, created.history_id);
      setHistoryId(created.history_id);
      setHistoryTitle(created.title || "Cuộc trò chuyện mới");
      setHistoryStatus(created.status);
      setDocuments([]);
      setLegalGraph(null);
      setPendingIds([]);
      setMessages([]);
      setDraft("");
      setSidebarOpen(false);
      setView("chat");
      void refreshHistoryListSilently();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không tạo được phiên tra cứu mới.",
      );
    } finally {
      setIsHistoryLoading(false);
    }
  }

  async function openHistoryManager() {
    setView("history");
    setSidebarOpen(false);
    setHistorySearch("");
    setConfirmDeleteHistoryId(null);
    setIsHistoryListLoading(true);
    try {
      setHistoryList(await listHistories());
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không tải được danh sách lịch sử.",
      );
    } finally {
      setIsHistoryListLoading(false);
    }
  }

  async function openTrashManager() {
    setView("trash");
    setSidebarOpen(false);
    setHistorySearch("");
    setIsHistoryListLoading(true);
    try {
      setDeletedHistoryList(await listDeletedHistories());
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không tải được thùng rác quản trị.",
      );
    } finally {
      setIsHistoryListLoading(false);
    }
  }

  async function openConversation(id: string) {
    setSidebarOpen(false);
    if (id === historyId) {
      setView("chat");
      return;
    }
    setIsHistoryLoading(true);
    setError("");
    try {
      const snapshot = await getHistory(id);
      window.localStorage.setItem(HISTORY_STORAGE_KEY, snapshot.history_id);
      setHistoryId(snapshot.history_id);
      setHistoryTitle(snapshot.title || "Cuộc trò chuyện mới");
      setHistoryStatus(snapshot.status);
      setDocuments(snapshot.documents);
      setMessages(messagesFromSnapshot(snapshot));
      setPendingIds([]);
      setView("chat");
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không mở được cuộc trò chuyện này.",
      );
    } finally {
      setIsHistoryLoading(false);
    }
  }

  async function toggleArchiveFromList(item: HistorySummary) {
    setError("");
    try {
      const updated =
        item.status === "archived"
          ? await reopenHistory(item.history_id)
          : await archiveHistory(item.history_id);
      setHistoryList((prev) =>
        prev.map((h) =>
          h.history_id === item.history_id
            ? { ...h, status: updated.status, updated_at: updated.updated_at }
            : h,
        ),
      );
      if (item.history_id === historyId) {
        setHistoryStatus(updated.status);
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không cập nhật được trạng thái lưu trữ.",
      );
    }
  }

  async function deleteConversation(id: string) {
    setError("");
    setConfirmDeleteHistoryId(null);
    try {
      await closeHistory(id);
      setHistoryList((prev) => prev.filter((item) => item.history_id !== id));
      if (id === historyId) {
        window.localStorage.removeItem(HISTORY_STORAGE_KEY);
        setHistoryId(null);
        setHistoryTitle("Phiên tra cứu pháp luật mới");
        setHistoryStatus("active");
        setDocuments([]);
        setLegalGraph(null);
        setPendingIds([]);
        setMessages([]);
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Không thể xóa cuộc trò chuyện.",
      );
    }
  }

  async function restoreFromTrash(id: string) {
    setError("");
    try {
      await restoreDeletedHistory(id);
      setDeletedHistoryList((prev) =>
        prev.filter((item) => item.history_id !== id),
      );
      void refreshHistoryListSilently();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Không thể khôi phục cuộc trò chuyện.",
      );
    }
  }

  async function submitQuestion(overrideQuestion?: string) {
    const question = (overrideQuestion ?? draft).trim();
    if (!question || isAsking || isUploading || isHistoryLoading) return;

    if (!readyDocuments.length) {
      const hasProcessing = documents.some((d) => d.status === "processing");
      setError(
        hasProcessing
          ? "Tài liệu đang được lập chỉ mục. Vui lòng chờ hoàn tất rồi đặt câu hỏi."
          : "Vui lòng tải lên ít nhất một văn bản PDF và chờ lập chỉ mục xong trước khi đặt câu hỏi.",
      );
      return;
    }

    if (!historyId) {
      setError("Chưa có phiên làm việc hợp lệ. Hãy tải tài liệu lên trước.");
      return;
    }

    const activeHistoryId = historyId;
    const isFirstExchange = messages.length === 0;

    setError("");
    if (!overrideQuestion) {
      setDraft("");
    }

    const userMsg: ChatMessage = {
      id: makeId(),
      role: "user",
      content: question,
      createdAt: new Date().toISOString(),
      attachments: pendingNames.length ? [...pendingNames] : undefined,
    };
    setMessages((prev) => [...prev, userMsg]);
    setPendingIds([]);
    setIsAsking(true);

    try {
      if (historyStatus === "archived") {
        await ensureActiveHistory(activeHistoryId);
      }

      const result = await askHistoryQuestion(
        activeHistoryId,
        question,
        topK,
        debugTrace,
      );

      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "assistant",
          content: result.answer,
          createdAt: new Date().toISOString(),
          sources: result.sources,
          trace: result.trace ?? null,
        },
      ]);

      if (isFirstExchange) {
        void getHistory(activeHistoryId)
          .then((snap) => {
            if (snap.title) setHistoryTitle(snap.title);
            void refreshHistoryListSilently();
          })
          .catch(() => undefined);
      } else {
        void refreshHistoryListSilently();
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      const errText =
        err instanceof Error ? err.message : "Không thể nhận phản hồi từ máy chủ.";
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "assistant",
          content: `Không thể xử lý câu hỏi: ${errText}`,
          createdAt: new Date().toISOString(),
          error: true,
          retryQuestion: question,
        },
      ]);
    } finally {
      setIsAsking(false);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      /* proceed with client sign-out */
    } finally {
      clearStoredSession();
      setIsLoggingOut(false);
      router.push("/");
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitQuestion();
    }
  }

  function jumpToSource(messageId: string, sourceIndex: number) {
    const key = `${messageId}-src-${sourceIndex}`;
    const element = document.getElementById(key) as HTMLDetailsElement | null;
    if (element) {
      element.open = true;
      element.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    setHighlightedSourceKey(key);
    window.setTimeout(() => {
      setHighlightedSourceKey((curr) => (curr === key ? null : curr));
    }, 2400);
  }

  async function copyAnswer(messageId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(messageId);
      window.setTimeout(() => {
        setCopiedMessageId((curr) => (curr === messageId ? null : curr));
      }, 2000);
    } catch {
      /* clipboard permission denied */
    }
  }

  const systemStatus = isHistoryLoading
    ? { label: "Đang tải phiên…", tone: styles.statusNeutral }
    : isUploading || hasBackgroundWork
      ? { label: "Đang lập chỉ mục", tone: styles.statusBusy }
      : readyDocuments.length > 0
        ? { label: "Đối chứng nguồn", tone: styles.statusReady }
        : { label: "Chờ tải văn bản", tone: styles.statusNeutral };

  return (
    <main className={styles.outerPage}>
    <div
      className={styles.workspace}
      onDragEnter={(event) => {
        event.preventDefault();
        if (event.dataTransfer.types.includes("Files")) {
          setIsDragging(true);
        }
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget;
        if (
          !nextTarget ||
          !(nextTarget instanceof Node) ||
          !event.currentTarget.contains(nextTarget)
        ) {
          setIsDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        if (event.dataTransfer.files?.length) {
          void addFiles(event.dataTransfer.files);
        }
      }}
    >
      {/* ==================== SIDEBAR ==================== */}
      <aside
        className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}
        aria-label="Thanh điều hướng và tài liệu phiên"
      >
        <div className={styles.sidebarTop}>
          <div className={styles.brandBar}>
            <div className={styles.brandGroup}>
              <SlawEmblem size={34} />
              <div className={styles.brandText}>
                <span className={styles.brandName}>SLaw</span>
                <span className={styles.brandTag}>
                  Hỏi đáp pháp luật Việt Nam
                </span>
              </div>
            </div>
            <button
              type="button"
              className={styles.mobileCloseBtn}
              aria-label="Đóng thanh điều hướng"
              onClick={() => setSidebarOpen(false)}
            >
              <Icon name="close" size={17} />
            </button>
          </div>

          <button
            type="button"
            className={styles.newSessionBtn}
            onClick={() => void startNewSession()}
            disabled={isHistoryLoading || isUploading || isAsking}
          >
            <Icon name="plus" size={16} strokeWidth={2.2} />
            <span>Phiên tra cứu mới</span>
          </button>

          <nav className={styles.navList} aria-label="Chế độ xem">
            <button
              type="button"
              className={`${styles.navBtn} ${view === "chat" ? styles.navBtnActive : ""}`}
              aria-current={view === "chat" ? "page" : undefined}
              onClick={() => {
                setView("chat");
                setSidebarOpen(false);
              }}
            >
              <span className={styles.navBtnLabel}>
                <Icon name="message" size={16} />
                <span>Không gian hỏi đáp</span>
              </span>
              {messages.length > 0 && (
                <span className={styles.navCount}>{messages.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`${styles.navBtn} ${view === "history" ? styles.navBtnActive : ""}`}
              aria-current={view === "history" ? "page" : undefined}
              onClick={() => void openHistoryManager()}
              disabled={isHistoryLoading || isUploading || isAsking}
            >
              <span className={styles.navBtnLabel}>
                <Icon name="history" size={16} />
                <span>Lịch sử tra cứu</span>
              </span>
              {historyList.length > 0 && (
                <span className={styles.navCount}>{historyList.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`${styles.navBtn} ${graphOpen ? styles.navBtnActive : ""}`}
              aria-pressed={graphOpen}
              onClick={() => {
                setView("chat");
                setGraphOpen((prev) => !prev);
                setSidebarOpen(false);
              }}
            >
              <span className={styles.navBtnLabel}>
                <Icon name="graph" size={16} />
                <span>Đồ thị pháp lý</span>
              </span>
              {graphNodeCount > 0 && (
                <span className={styles.navCount}>{graphNodeCount}</span>
              )}
            </button>

            {currentUser?.role === "admin" && (
              <button
                type="button"
                className={`${styles.navBtn} ${view === "trash" ? styles.navBtnActive : ""}`}
                aria-current={view === "trash" ? "page" : undefined}
                onClick={() => void openTrashManager()}
                disabled={isHistoryLoading || isUploading || isAsking}
              >
                <span className={styles.navBtnLabel}>
                  <Icon name="trash" size={16} />
                  <span>Thùng rác (Admin)</span>
                </span>
              </button>
            )}
          </nav>
        </div>

        <div className={styles.sidebarScroll}>
          {/* Recent Conversations Quick Switcher */}
          {historyList.length > 0 && (
            <section className={styles.sidebarBlock}>
              <div className={styles.blockHeader}>
                <span className={styles.blockTitle}>Phiên gần đây</span>
                <button
                  type="button"
                  className={styles.textActionBtn}
                  onClick={() => void openHistoryManager()}
                >
                  Tất cả
                </button>
              </div>
              <div className={styles.recentList}>
                {historyList.slice(0, 4).map((item) => (
                  <button
                    key={item.history_id}
                    type="button"
                    className={`${styles.recentItem} ${
                      item.history_id === historyId
                        ? styles.recentItemActive
                        : ""
                    }`}
                    onClick={() => void openConversation(item.history_id)}
                    title={item.title || "Cuộc trò chuyện mới"}
                  >
                    <Icon name="message" size={14} />
                    <span className={styles.recentItemTitle}>
                      {item.title || "Cuộc trò chuyện mới"}
                    </span>
                    {item.status === "archived" && (
                      <span className={styles.archivedTag}>Lưu trữ</span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Session Documents Section */}
          <section className={styles.sidebarBlock}>
            <div className={styles.blockHeader}>
              <span className={styles.blockTitle}>
                Văn bản phiên ({activeDocCount}/{MAX_FILES})
              </span>
              {documents.length > 0 &&
                (confirmClearDocs ? (
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className={styles.dangerConfirmBtn}
                      onClick={() => void clearAllFiles()}
                    >
                      Xóa hết
                    </button>
                    <button
                      type="button"
                      className={styles.textActionBtn}
                      onClick={() => setConfirmClearDocs(false)}
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={styles.textActionBtn}
                    onClick={() => setConfirmClearDocs(true)}
                    disabled={isHistoryLoading || isUploading || isAsking}
                  >
                    Xóa tất cả
                  </button>
                ))}
            </div>

            <div
              className={styles.capacityBar}
              aria-label={`Đã dùng ${activeDocCount} trên ${MAX_FILES} tài liệu`}
            >
              {Array.from({ length: MAX_FILES }).map((_, index) => (
                <span
                  key={index}
                  className={`${styles.capacitySegment} ${
                    index < activeDocCount ? styles.capacityFilled : ""
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              className={styles.uploadTrigger}
              onClick={() => fileInputRef.current?.click()}
              disabled={
                isUploading ||
                isAsking ||
                isHistoryLoading ||
                activeDocCount >= MAX_FILES
              }
            >
              <span className={styles.uploadIconBox}>
                <Icon name="upload" size={18} />
              </span>
              <span className={styles.uploadCopy}>
                <strong>
                  {isUploading
                    ? "Đang tải & lập chỉ mục…"
                    : activeDocCount >= MAX_FILES
                      ? "Đã đạt tối đa 5 văn bản"
                      : "Tải lên văn bản PDF"}
                </strong>
                <small>PDF có lớp văn bản · ≤ 10 MB/tệp</small>
              </span>
            </button>

            <div className={styles.docList}>
              {documents.map((doc) => {
                const legalMeta = legalDocByUploadId.get(doc.id);
                const isFailed = doc.status === "failed";
                const isBusy =
                  doc.status === "processing" ||
                  doc.graph_status === "processing" ||
                  doc.graph_status === "pending";

                return (
                  <div
                    key={doc.id}
                    className={`${styles.docItem} ${
                      isFailed ? styles.docItemFailed : ""
                    }`}
                  >
                    <span
                      className={`${styles.docTypeBadge} ${
                        isFailed
                          ? styles.docTypeBadgeError
                          : doc.status === "ready"
                            ? styles.docTypeBadgeReady
                            : ""
                      }`}
                    >
                      <Icon
                        name={
                          isFailed
                            ? "fileAlert"
                            : doc.status === "ready"
                              ? "fileCheck"
                              : "file"
                        }
                        size={16}
                      />
                    </span>

                    <div className={styles.docBody}>
                      <strong className={styles.docName} title={doc.file_name}>
                        {doc.file_name}
                      </strong>
                      <div className={styles.docMetaLine}>
                        <span
                          className={`${styles.statusDot} ${
                            isFailed
                              ? styles.statusDotError
                              : isBusy
                                ? styles.statusDotPulse
                                : ""
                          }`}
                        />
                        <span>
                          {formatFileSize(doc.size_bytes)} ·{" "}
                          {describeDocumentStatus(doc)}
                        </span>
                      </div>

                      {legalMeta && (
                        <div className={styles.docTags}>
                          {legalMeta.document_type && (
                            <span className={styles.docTagPill}>
                              {legalMeta.document_type}
                            </span>
                          )}
                          {legalMeta.document_number && (
                            <span className={styles.docTagPill}>
                              {legalMeta.document_number}
                            </span>
                          )}
                          {legalMeta.primary_linh_vuc_code && (
                            <span className={styles.docTagPill}>
                              {legalMeta.primary_linh_vuc_code}
                            </span>
                          )}
                        </div>
                      )}

                      {doc.error_message && (
                        <p className={styles.docErrorText}>
                          {doc.error_message}
                        </p>
                      )}

                      {!doc.error_message &&
                        doc.graph_status === "failed" &&
                        doc.graph_error && (
                          <p className={styles.docErrorText}>
                            Đồ thị: {doc.graph_error}{" "}
                            <button
                              type="button"
                              className={styles.textActionBtn}
                              onClick={() => void handleRebuildGraph(doc.id)}
                            >
                              Thử lại
                            </button>
                          </p>
                        )}
                    </div>

                    <button
                      type="button"
                      className={styles.docDeleteBtn}
                      aria-label={`Xóa tài liệu ${doc.file_name}`}
                      title={`Xóa ${doc.file_name}`}
                      onClick={() => void removeFile(doc.id)}
                      disabled={isHistoryLoading || isUploading || isAsking}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                );
              })}

              {documents.length === 0 && (
                <p className={styles.emptyDocsNote}>
                  Chưa có văn bản trong phiên này. Kéo thả tệp PDF vào cửa sổ
                  hoặc bấm nút phía trên để tải lên.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Account Footer */}
        <div className={styles.sidebarFooter}>
          <div className={styles.accountCard}>
            <div className={styles.accountIdentity}>
              <span className={styles.accountAvatar}>
                {currentUser ? userInitials(currentUser.full_name) : "SL"}
              </span>
              <div className={styles.accountDetails}>
                <strong className={styles.accountName}>
                  {currentUser ? currentUser.full_name : "Người dùng SLAW"}
                </strong>
                <span className={styles.accountMeta}>
                  {currentUser?.role === "admin"
                    ? "Quản trị viên"
                    : currentUser?.email || "Phiên đã xác thực"}
                </span>
              </div>
            </div>

            <button
              type="button"
              className={styles.logoutIconBtn}
              onClick={() => void handleLogout()}
              disabled={isLoggingOut}
              aria-label="Đăng xuất tài khoản"
              title="Đăng xuất"
            >
              <Icon name="logout" size={16} />
            </button>
          </div>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="Đóng thanh điều hướng"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ==================== MAIN STAGE ==================== */}
      <div className={styles.mainStage}>
        <main className={styles.centerColumn}>
          {/* Top Header */}
          <header className={styles.topHeader}>
            <div className={styles.headerLeft}>
              <button
                type="button"
                className={styles.mobileMenuBtn}
                aria-label="Mở thanh điều hướng"
                onClick={() => setSidebarOpen(true)}
              >
                <Icon name="menu" size={18} />
              </button>

              <div className={styles.titleWrap}>
                <div className={styles.titleLine}>
                  <h1>
                    {view === "history"
                      ? "Lịch sử các phiên tra cứu"
                      : view === "trash"
                        ? "Thùng rác hệ thống (Quản trị viên)"
                        : historyTitle}
                  </h1>
                  {view === "chat" && historyStatus === "archived" && (
                    <span className={styles.archivedTag}>Đã lưu trữ</span>
                  )}
                </div>
                <p className={styles.subtitleLine}>
                  {view === "history"
                    ? "Tìm kiếm, mở lại, lưu trữ hoặc dọn dẹp các cuộc trò chuyện trước đây"
                    : view === "trash"
                      ? "Xem và khôi phục các cuộc trò chuyện đã xóa mềm của người dùng"
                      : documents.length > 0
                        ? `${readyDocuments.length}/${documents.length} văn bản sẵn sàng · Top-${topK} đoạn đối chiếu`
                        : "Tải văn bản PDF có lớp văn bản để bắt đầu tra cứu"}
                </p>
              </div>
            </div>

            <div className={styles.headerRight}>
              {view !== "chat" ? (
                <button
                  type="button"
                  className={styles.toolbarBtn}
                  onClick={() => setView("chat")}
                >
                  <Icon name="arrowLeft" size={15} />
                  <span>Quay lại hỏi đáp</span>
                </button>
              ) : (
                <>
                  <span className={`${styles.statusPill} ${systemStatus.tone}`}>
                    <Icon name="shieldCheck" size={14} />
                    <span>{systemStatus.label}</span>
                  </span>

                  <div className={styles.popoverAnchor} ref={settingsRef}>
                    <button
                      type="button"
                      className={`${styles.toolbarBtn} ${
                        settingsOpen ? styles.toolbarBtnActive : ""
                      }`}
                      aria-expanded={settingsOpen}
                      aria-label="Cấu hình truy hồi RAG"
                      title="Cấu hình truy hồi RAG"
                      onClick={() => setSettingsOpen((v) => !v)}
                    >
                      <Icon name="sliders" size={15} />
                      <span>Truy hồi</span>
                    </button>

                    {settingsOpen && (
                      <div className={styles.settingsPopover} role="dialog">
                        <div className={styles.settingGroup}>
                          <span className={styles.settingLabel}>
                            Số đoạn trích đối chiếu (Top-K)
                          </span>
                          <span className={styles.settingHint}>
                            Tăng số đoạn giúp câu hỏi tổng hợp/so sánh bao phủ
                            nhiều Điều khoản hơn.
                          </span>
                          <div className={styles.topKGrid}>
                            {[5, 8, 12, 16].map((val) => (
                              <button
                                key={val}
                                type="button"
                                className={`${styles.topKOption} ${
                                  topK === val ? styles.topKOptionActive : ""
                                }`}
                                onClick={() => setTopK(val)}
                              >
                                {val}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className={styles.toggleSwitchRow}>
                          <div>
                            <div className={styles.settingLabel}>
                              Chi tiết kiểm chứng RAG
                            </div>
                            <div className={styles.settingHint}>
                              Hiển thị nhánh định tuyến, độ phủ trích dẫn và
                              thời gian xử lý.
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={debugTrace}
                            onChange={(e) => setDebugTrace(e.target.checked)}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`${styles.toolbarBtn} ${
                      graphOpen ? styles.toolbarBtnActive : ""
                    }`}
                    aria-pressed={graphOpen}
                    onClick={() => setGraphOpen((v) => !v)}
                  >
                    <Icon name="graph" size={15} />
                    <span>Đồ thị ({graphNodeCount})</span>
                  </button>
                </>
              )}
            </div>
          </header>

          {/* System / Archived Notices */}
          {((health && !health.gemini_configured) ||
            (view === "chat" && historyStatus === "archived")) && (
            <div className={styles.bannerStack}>
              {health && !health.gemini_configured && (
                <div className={`${styles.banner} ${styles.bannerWarn}`}>
                  <div className={styles.bannerContent}>
                    <Icon name="alert" size={16} />
                    <span>
                      Máy chủ chưa nhận khóa <strong>GEMINI_API_KEY</strong>{" "}
                      trong <code>backend/.env</code>. Bạn vẫn xem được lịch sử,
                      nhưng lập chỉ mục và hỏi đáp AI cần cấu hình khóa này.
                    </span>
                  </div>
                </div>
              )}

              {view === "chat" && historyStatus === "archived" && (
                <div className={`${styles.banner} ${styles.bannerInfo}`}>
                  <div className={styles.bannerContent}>
                    <Icon name="archive" size={16} />
                    <span>
                      Phiên tra cứu này đang ở trạng thái{" "}
                      <strong>Lưu trữ</strong>. Hệ thống sẽ tự động mở lại khi
                      bạn đặt câu hỏi tiếp, hoặc bấm mở lại ngay.
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.bannerBtn}
                    onClick={() => void handleReopenActive()}
                  >
                    <Icon name="reopen" size={14} />
                    Mở lại phiên
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW: HISTORY OR TRASH ==================== */}
          {view === "history" || view === "trash" ? (
            <div className={styles.managerWrap}>
              <div className={styles.managerInner}>
                {error && (
                  <div className={styles.errorAlert} role="alert">
                    <div className={styles.errorAlertLeft}>
                      <Icon name="alert" size={16} />
                      <span>{error}</span>
                    </div>
                    <button
                      type="button"
                      className={styles.errorDismiss}
                      aria-label="Đóng thông báo lỗi"
                      onClick={() => setError("")}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                )}

                <div className={styles.managerControls}>
                  <div className={styles.searchBox}>
                    <Icon name="search" size={16} />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder={
                        view === "trash"
                          ? "Tìm theo tiêu đề hoặc mã người dùng…"
                          : "Tìm kiếm cuộc trò chuyện theo tiêu đề…"
                      }
                      aria-label="Tìm kiếm cuộc trò chuyện"
                    />
                    {historySearch && (
                      <button
                        type="button"
                        className={styles.errorDismiss}
                        aria-label="Xóa từ khóa tìm kiếm"
                        onClick={() => setHistorySearch("")}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    )}
                  </div>

                  {view === "history" && (
                    <div className={styles.filterTabs} role="tablist">
                      {(
                        [
                          ["all", "Tất cả"],
                          ["active", "Đang mở"],
                          ["archived", "Đã lưu trữ"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={historyFilter === key}
                          className={`${styles.filterTab} ${
                            historyFilter === key ? styles.filterTabActive : ""
                          }`}
                          onClick={() => setHistoryFilter(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {isHistoryListLoading ? (
                  <div className={styles.emptyManager}>
                    Đang tải danh sách phiên tra cứu…
                  </div>
                ) : view === "history" ? (
                  filteredHistoryList.length === 0 ? (
                    <div className={styles.emptyManager}>
                      {historySearch || historyFilter !== "all"
                        ? "Không tìm thấy phiên tra cứu nào khớp bộ lọc hiện tại."
                        : "Bạn chưa có phiên tra cứu nào được lưu."}
                    </div>
                  ) : (
                    <div className={styles.historyCardList}>
                      {filteredHistoryList.map((item) => {
                        const isCurrent = item.history_id === historyId;
                        const isConfirming =
                          confirmDeleteHistoryId === item.history_id;

                        return (
                          <article
                            key={item.history_id}
                            className={`${styles.historyCard} ${
                              isCurrent ? styles.historyCardActive : ""
                            }`}
                          >
                            <button
                              type="button"
                              className={styles.historyCardMain}
                              onClick={() =>
                                void openConversation(item.history_id)
                              }
                            >
                              <div className={styles.historyCardTitleRow}>
                                <span className={styles.historyCardTitle}>
                                  {item.title || "Cuộc trò chuyện mới"}
                                </span>
                                {isCurrent && (
                                  <span className={styles.archivedTag}>
                                    Đang mở
                                  </span>
                                )}
                                {item.status === "archived" && (
                                  <span className={styles.archivedTag}>
                                    Đã lưu trữ
                                  </span>
                                )}
                              </div>
                              <div className={styles.historyCardMeta}>
                                Cập nhật: {formatDateTime(item.updated_at)} · Tạo
                                lúc: {formatDateTime(item.created_at)}
                              </div>
                            </button>

                            <div className={styles.historyCardActions}>
                              <button
                                type="button"
                                className={styles.rowBtn}
                                onClick={() => void toggleArchiveFromList(item)}
                              >
                                <Icon
                                  name={
                                    item.status === "archived"
                                      ? "reopen"
                                      : "archive"
                                  }
                                  size={14}
                                />
                                <span>
                                  {item.status === "archived"
                                    ? "Mở lại"
                                    : "Lưu trữ"}
                                </span>
                              </button>

                              {isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    className={styles.rowBtnDanger}
                                    onClick={() =>
                                      void deleteConversation(item.history_id)
                                    }
                                  >
                                    Xác nhận xóa
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.rowBtn}
                                    onClick={() =>
                                      setConfirmDeleteHistoryId(null)
                                    }
                                  >
                                    Hủy
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className={styles.rowBtn}
                                  aria-label={`Xóa ${item.title || "cuộc trò chuyện"}`}
                                  onClick={() =>
                                    setConfirmDeleteHistoryId(item.history_id)
                                  }
                                >
                                  <Icon name="trash" size={14} />
                                  <span>Xóa</span>
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )
                ) : filteredDeletedList.length === 0 ? (
                  <div className={styles.emptyManager}>
                    Thùng rác hiện đang trống.
                  </div>
                ) : (
                  <div className={styles.historyCardList}>
                    {filteredDeletedList.map((item) => (
                      <article
                        key={item.history_id}
                        className={styles.historyCard}
                      >
                        <div className={styles.historyCardMain}>
                          <div className={styles.historyCardTitleRow}>
                            <span className={styles.historyCardTitle}>
                              {item.title || "Cuộc trò chuyện mới"}
                            </span>
                          </div>
                          <div className={styles.historyCardMeta}>
                            Đã xóa lúc: {formatDateTime(item.deleted_at)} · Người
                            dùng: <code>{item.user_id.slice(0, 12)}…</code>
                          </div>
                        </div>
                        <div className={styles.historyCardActions}>
                          <button
                            type="button"
                            className={styles.rowBtnSuccess}
                            onClick={() =>
                              void restoreFromTrash(item.history_id)
                            }
                          >
                            <Icon name="reopen" size={14} />
                            <span>Khôi phục</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ==================== VIEW: CHAT WORKSPACE ==================== */
            <>
              <div className={styles.messageScroller}>
                <div className={styles.messageContainer}>
                  {/* Onboarding Empty State */}
                  {messages.length === 0 && !isAsking && (
                    <section className={styles.heroCard}>
                      <div className={styles.heroHeader}>
                        <SlawEmblem size={42} />
                        <div className={styles.heroCopy}>
                          <h2>
                            {readyDocuments.length > 0
                              ? "Văn bản đã sẵn sàng để tra cứu & đối chứng"
                              : documents.length > 0
                                ? "Hệ thống đang xử lý văn bản pháp luật của bạn"
                                : "Bắt đầu phiên phân tích văn bản pháp luật"}
                          </h2>
                          <p>
                            {readyDocuments.length > 0
                              ? `Đã lập chỉ mục thành công ${readyDocuments.length} văn bản. Chọn một mẫu câu hỏi pháp lý bên dưới hoặc nhập yêu cầu cụ thể của bạn.`
                              : "Tải lên tối đa 5 văn bản PDF có lớp văn bản. SLAW phân đoạn theo Chương, Mục, Điều và chỉ trả lời khi xác thực được trích dẫn hợp lệ từ tài liệu."}
                          </p>
                        </div>
                      </div>

                      {documents.length === 0 ? (
                        <>
                          <div className={styles.workflowSteps}>
                            <div className={styles.stepBox}>
                              <span className={styles.stepNum}>Bước 1</span>
                              <strong>Tải PDF có lớp văn bản</strong>
                              <span>
                                Hỗ trợ Luật, Nghị định, Thông tư… tối đa 10
                                MB/tệp (PDF scan cần OCR trước).
                              </span>
                            </div>
                            <div className={styles.stepBox}>
                              <span className={styles.stepNum}>Bước 2</span>
                              <strong>Lập chỉ mục &amp; Đồ thị</strong>
                              <span>
                                Tự động tách Chương/Mục/Điều, nhận diện số hiệu
                                và quan hệ sửa đổi – bãi bỏ.
                              </span>
                            </div>
                            <div className={styles.stepBox}>
                              <span className={styles.stepNum}>Bước 3</span>
                              <strong>Hỏi đáp đối chứng nguồn</strong>
                              <span>
                                Truy hồi kết hợp Vector + BM25 + Reranker, kiểm
                                chứng trích dẫn đến từng trang.
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            className={styles.heroDropzone}
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading || isHistoryLoading}
                          >
                            <Icon name="upload" size={26} />
                            <strong>
                              Chọn tệp PDF từ máy hoặc kéo thả vào đây
                            </strong>
                            <span>
                              Định dạng .pdf · Tối đa 5 tài liệu trong một phiên
                              làm việc
                            </span>
                          </button>
                        </>
                      ) : readyDocuments.length === 0 ? (
                        <div className={styles.stepBox}>
                          <div className={styles.typingRow}>
                            <span className={styles.typingDots}>
                              <span />
                              <span />
                              <span />
                            </span>
                            <strong>
                              {documents.some((d) => d.status === "processing")
                                ? "Đang tách điều khoản, nhúng vector và dựng đồ thị pháp lý…"
                                : "Tài liệu tải lên gặp lỗi trích xuất. Vui lòng kiểm tra thông báo lỗi ở cột bên trái và tải tệp PDF khác."}
                            </strong>
                          </div>
                        </div>
                      ) : (
                        <div className={styles.promptGrid}>
                          {promptSuggestions.map((item) => (
                            <button
                              key={item.prompt}
                              type="button"
                              className={styles.promptCard}
                              onClick={() => {
                                setDraft(item.prompt);
                                textareaRef.current?.focus();
                              }}
                            >
                              <span className={styles.promptCategory}>
                                <Icon name={item.icon} size={13} />
                                {item.category}
                              </span>
                              <span className={styles.promptText}>
                                {item.prompt}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Message Stream */}
                  {messages.map((msg) => {
                    const isUser = msg.role === "user";
                    const sources = msg.sources ?? [];
                    const attachments = msg.attachments ?? [];
                    const allOpen = Boolean(expandedAllMessages[msg.id]);
                    const coveragePct =
                      typeof msg.trace?.citation_validation?.coverage ===
                      "number"
                        ? Math.round(
                            msg.trace.citation_validation.coverage * 100,
                          )
                        : null;

                    return (
                      <article
                        key={msg.id}
                        className={`${styles.messageRow} ${
                          isUser ? styles.userRow : styles.assistantRow
                        }`}
                      >
                        {!isUser && (
                          <span
                            className={`${styles.avatar} ${styles.assistantAvatar}`}
                            aria-hidden="true"
                          >
                            <Icon name="bot" size={18} />
                          </span>
                        )}

                        <div className={styles.messageStack}>
                          <div
                            className={`${styles.bubble} ${
                              isUser
                                ? styles.userBubble
                                : msg.error
                                  ? `${styles.assistantBubble} ${styles.assistantBubbleError}`
                                  : styles.assistantBubble
                            }`}
                          >
                            {attachments.length > 0 && (
                              <div className={styles.attachmentList}>
                                {attachments.map((fileName) => (
                                  <span
                                    key={fileName}
                                    className={styles.attachmentChip}
                                  >
                                    <Icon name="file" size={13} />
                                    {fileName}
                                  </span>
                                ))}
                              </div>
                            )}

                            {isUser ? (
                              <p>{msg.content}</p>
                            ) : (
                              <LegalMarkdown
                                content={msg.content}
                                sources={sources}
                                onSelectSource={(idx) =>
                                  jumpToSource(msg.id, idx)
                                }
                              />
                            )}

                            {!isUser && msg.trace && (
                              <div className={styles.traceBar}>
                                <span className={styles.tracePill}>
                                  {formatQueryIntent(msg.trace.route)}
                                </span>
                                {coveragePct !== null && (
                                  <span>Phủ trích dẫn: {coveragePct}%</span>
                                )}
                                {typeof msg.trace.total_time_ms === "number" && (
                                  <span>
                                    {(msg.trace.total_time_ms / 1000).toFixed(2)}s
                                  </span>
                                )}
                              </div>
                            )}

                            {!isUser && sources.length > 0 && (
                              <div className={styles.sourcesSection}>
                                <div className={styles.sourcesHeader}>
                                  <span className={styles.sourcesTitle}>
                                    <Icon name="shieldCheck" size={14} />
                                    Nguồn đối chứng ({sources.length})
                                  </span>
                                  {sources.length > 1 && (
                                    <button
                                      type="button"
                                      className={styles.textActionBtn}
                                      onClick={() =>
                                        setExpandedAllMessages((prev) => ({
                                          ...prev,
                                          [msg.id]: !allOpen,
                                        }))
                                      }
                                    >
                                      {allOpen
                                        ? "Thu gọn nguồn"
                                        : "Mở tất cả nguồn"}
                                    </button>
                                  )}
                                </div>

                                <div className={styles.sourceGrid}>
                                  {sources.map((src, idx) => {
                                    const domId = `${msg.id}-src-${idx}`;
                                    const isHighlighted =
                                      highlightedSourceKey === domId;
                                    const pageLabel =
                                      src.page_number === src.page_end_number
                                        ? `Trang ${src.page_number}`
                                        : `Trang ${src.page_number}–${src.page_end_number}`;
                                    const scoreLabel = formatScoreLabel(
                                      src.score,
                                    );

                                    return (
                                      <details
                                        key={`${domId}-${allOpen ? "o" : "c"}`}
                                        id={domId}
                                        open={allOpen || undefined}
                                        className={`${styles.sourceCard} ${
                                          isHighlighted
                                            ? styles.sourceCardHighlighted
                                            : ""
                                        }`}
                                      >
                                        <summary
                                          className={styles.sourceSummary}
                                        >
                                          <span className={styles.sourceIndex}>
                                            {idx + 1}
                                          </span>
                                          <strong
                                            className={styles.sourceFile}
                                            title={src.file_name}
                                          >
                                            {src.file_name}
                                          </strong>
                                          <span className={styles.sourceBadges}>
                                            {src.dieu && (
                                              <span
                                                className={styles.dieuBadge}
                                              >
                                                {src.dieu}
                                              </span>
                                            )}
                                            <span className={styles.pageBadge}>
                                              {pageLabel}
                                            </span>
                                            {scoreLabel && (
                                              <span
                                                className={styles.scoreBadge}
                                              >
                                                {scoreLabel}
                                              </span>
                                            )}
                                          </span>
                                        </summary>
                                        <p className={styles.sourceExcerpt}>
                                          {src.excerpt}
                                        </p>
                                      </details>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          <div className={styles.messageFooter}>
                            {msg.createdAt && (
                              <span>{formatShortTime(msg.createdAt)}</span>
                            )}
                            {!isUser && !msg.error && (
                              <button
                                type="button"
                                className={styles.msgActionBtn}
                                onClick={() =>
                                  void copyAnswer(msg.id, msg.content)
                                }
                              >
                                <Icon
                                  name={
                                    copiedMessageId === msg.id
                                      ? "check"
                                      : "copy"
                                  }
                                  size={13}
                                />
                                <span>
                                  {copiedMessageId === msg.id
                                    ? "Đã sao chép"
                                    : "Sao chép"}
                                </span>
                              </button>
                            )}
                            {!isUser && msg.retryQuestion && (
                              <button
                                type="button"
                                className={styles.msgActionBtn}
                                onClick={() =>
                                  void submitQuestion(msg.retryQuestion)
                                }
                              >
                                <Icon name="refresh" size={13} />
                                <span>Thử hỏi lại</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isUser && (
                          <span
                            className={`${styles.avatar} ${styles.userAvatar}`}
                            aria-hidden="true"
                          >
                            {currentUser
                              ? userInitials(currentUser.full_name)
                              : "BN"}
                          </span>
                        )}
                      </article>
                    );
                  })}

                  {isAsking && (
                    <article
                      className={`${styles.messageRow} ${styles.assistantRow}`}
                    >
                      <span
                        className={`${styles.avatar} ${styles.assistantAvatar}`}
                        aria-hidden="true"
                      >
                        <Icon name="bot" size={18} />
                      </span>
                      <div className={styles.messageStack}>
                        <div
                          className={`${styles.bubble} ${styles.assistantBubble}`}
                        >
                          <div
                            className={styles.typingRow}
                            role="status"
                            aria-live="polite"
                          >
                            <span className={styles.typingDots}>
                              <span />
                              <span />
                              <span />
                            </span>
                            <span>
                              Đang truy hồi điều khoản và kiểm chứng trích dẫn…
                            </span>
                          </div>
                        </div>
                      </div>
                    </article>
                  )}

                  <div ref={bottomRef} />
                </div>
              </div>

              {/* Composer */}
              <div className={styles.composerDock}>
                <div className={styles.composerCard}>
                  {pendingNames.length > 0 && (
                    <div className={styles.pendingStrip}>
                      {pendingNames.map((name) => (
                        <span key={name} className={styles.pendingChip}>
                          <Icon name="file" size={13} />
                          {name}
                        </span>
                      ))}
                    </div>
                  )}

                  {error && (
                    <div className={styles.errorAlert} role="alert">
                      <div className={styles.errorAlertLeft}>
                        <Icon name="alert" size={16} />
                        <span>{error}</span>
                      </div>
                      <button
                        type="button"
                        className={styles.errorDismiss}
                        aria-label="Đóng thông báo lỗi"
                        onClick={() => setError("")}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  )}

                  <div className={styles.composerInputRow}>
                    <button
                      type="button"
                      className={styles.attachBtn}
                      aria-label="Tải thêm văn bản PDF"
                      title="Tải thêm văn bản PDF"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={
                        isUploading ||
                        isAsking ||
                        isHistoryLoading ||
                        activeDocCount >= MAX_FILES
                      }
                    >
                      <Icon name="clip" size={18} />
                    </button>

                    <textarea
                      ref={textareaRef}
                      className={styles.textarea}
                      rows={1}
                      maxLength={4000}
                      value={draft}
                      placeholder={
                        readyDocuments.length > 0
                          ? "Đặt câu hỏi về điều khoản, hiệu lực hoặc so sánh các văn bản đã tải lên…"
                          : isUploading || hasBackgroundWork
                            ? "Đang lập chỉ mục tài liệu, bạn có thể soạn sẵn câu hỏi…"
                            : "Tải lên ít nhất 1 văn bản PDF để bắt đầu hỏi đáp…"
                      }
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      disabled={isHistoryLoading}
                    />

                    <button
                      type="button"
                      className={styles.sendBtn}
                      aria-label="Gửi câu hỏi"
                      title="Gửi câu hỏi (Enter)"
                      disabled={
                        !draft.trim() ||
                        !readyDocuments.length ||
                        isAsking ||
                        isUploading ||
                        isHistoryLoading
                      }
                      onClick={() => void submitQuestion()}
                    >
                      <Icon name="send" size={17} />
                    </button>
                  </div>
                </div>

                <div className={styles.composerMeta}>
                  <span>Enter để gửi · Shift + Enter để xuống dòng</span>
                  <span>
                    SLAW chỉ trả lời dựa trên nguồn tài liệu của phiên
                    {draft.length > 3200 ? ` · ${draft.length}/4000` : ""}
                  </span>
                </div>
              </div>
            </>
          )}
        </main>

        {/* ==================== RIGHT LEGAL GRAPH PANEL ==================== */}
        {graphOpen && (
          <div className={styles.graphDrawer}>
            <LegalGraphPanel
              historyId={historyId}
              graph={activeLegalGraph}
              uploadedDocuments={documents}
              isRefreshing={isGraphRefreshing}
              rebuildingDocId={rebuildingDocId}
              onRefresh={() => {
                if (historyId) void refreshLegalGraph(historyId);
              }}
              onRebuildUpload={(docId) => void handleRebuildGraph(docId)}
              onAskAbout={(prompt) => {
                setView("chat");
                setDraft(prompt);
                requestAnimationFrame(() => textareaRef.current?.focus());
              }}
              onClose={() => setGraphOpen(false)}
            />
          </div>
        )}
      </div>

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className={styles.dropOverlay}>
          <Icon name="upload" size={40} />
          <strong>Thả văn bản PDF vào không gian làm việc</strong>
          <span>
            Chỉ hỗ trợ định dạng .PDF có lớp văn bản · Tối đa 10 MB/tệp (tối đa{" "}
            {MAX_FILES} tệp/phiên)
          </span>
        </div>
      )}

      <input
        ref={fileInputRef}
        className={styles.hiddenInput}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={(event) => {
          void addFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
    </main>
  );
}
