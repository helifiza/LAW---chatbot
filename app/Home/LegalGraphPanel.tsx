"use client";

import { useMemo, useState } from "react";
import { Icon } from "../components/Icons";
import {
  formatRelationType,
  getLegalDocumentProvisions,
  type ApiDocument,
  type LegalGraphDocument,
  type LegalGraphProvision,
  type LegalGraphSnapshot,
} from "./api";
import styles from "./LegalGraphPanel.module.css";

function relationToneClass(type: string): string {
  if (["BAI_BO", "BAI_BO_MOT_PHAN", "THAY_THE", "DINH_CHI"].includes(type)) {
    return styles.relDanger;
  }
  if (["SUA_DOI", "BO_SUNG", "SUA_DOI_BO_SUNG", "GIA_HAN"].includes(type)) {
    return styles.relWarn;
  }
  return styles.relInfo;
}

function formatProvisionLabel(item: LegalGraphProvision): string {
  const parts: string[] = [];
  if (item.article_number) parts.push(`Điều ${item.article_number}`);
  if (item.clause_number) parts.push(`Khoản ${item.clause_number}`);
  if (item.point_number) parts.push(`Điểm ${item.point_number}`);
  if (!parts.length && item.provision_type) parts.push(item.provision_type);
  if (item.heading) parts.push(`— ${item.heading}`);
  return parts.join(" · ") || "Điều khoản";
}

export function LegalGraphPanel({
  historyId,
  graph,
  uploadedDocuments,
  isRefreshing,
  rebuildingDocId,
  onRefresh,
  onRebuildUpload,
  onAskAbout,
  onClose,
}: {
  historyId: string | null;
  graph: LegalGraphSnapshot | null;
  uploadedDocuments: ApiDocument[];
  isRefreshing: boolean;
  rebuildingDocId: string | null;
  onRefresh: () => void;
  onRebuildUpload: (uploadDocumentId: string) => void;
  onAskAbout: (prompt: string) => void;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState<"documents" | "relations">("documents");
  const [selectedLegalDoc, setSelectedLegalDoc] =
    useState<LegalGraphDocument | null>(null);
  const [provisions, setProvisions] = useState<LegalGraphProvision[]>([]);
  const [isProvisionsLoading, setIsProvisionsLoading] = useState(false);
  const [provisionSearch, setProvisionSearch] = useState("");
  const [provisionsError, setProvisionsError] = useState("");

  const documents = useMemo(() => graph?.documents ?? [], [graph]);
  const relations = useMemo(() => graph?.relations ?? [], [graph]);
  const evidenceByRelationId = useMemo(() => {
    const map = new Map<
      string,
      { quote: string; page: string; uploadId: string }
    >();
    (graph?.evidence ?? []).forEach((ev) => {
      const page =
        ev.page_number === ev.page_end_number
          ? `Trang ${ev.page_number}`
          : `Trang ${ev.page_number}–${ev.page_end_number}`;
      map.set(ev.relation_id, {
        quote: ev.quote,
        page,
        uploadId: ev.upload_document_id,
      });
    });
    return map;
  }, [graph]);

  const docById = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents],
  );

  const uploadById = useMemo(
    () => new Map(uploadedDocuments.map((u) => [u.id, u])),
    [uploadedDocuments],
  );

  async function inspectProvisions(doc: LegalGraphDocument) {
    if (!historyId) return;
    setSelectedLegalDoc(doc);
    setProvisionSearch("");
    setProvisionsError("");
    setIsProvisionsLoading(true);
    try {
      const res = await getLegalDocumentProvisions(historyId, doc.id, 150);
      setProvisions(res.items);
    } catch (err) {
      setProvisions([]);
      setProvisionsError(
        err instanceof Error
          ? err.message
          : "Không tải được danh sách điều khoản.",
      );
    } finally {
      setIsProvisionsLoading(false);
    }
  }

  const filteredProvisions = useMemo(() => {
    const q = provisionSearch.trim().toLowerCase();
    if (!q) return provisions;
    return provisions.filter(
      (p) =>
        formatProvisionLabel(p).toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q),
    );
  }, [provisions, provisionSearch]);

  const docTotal = graph?.pagination?.document_total ?? documents.length;
  const relTotal = graph?.pagination?.relation_total ?? relations.length;
  const provTotal =
    graph?.pagination?.provision_total ?? graph?.provisions?.length ?? 0;

  return (
    <aside className={styles.panel} aria-label="Đồ thị pháp lý của phiên">
      <div className={styles.header}>
        <div className={styles.headerTitle}>
          <span className={styles.headerIcon}>
            <Icon name="graph" size={18} />
          </span>
          <div>
            <h2>Đồ thị &amp; Cấu trúc Pháp lý</h2>
            <p>Nhận diện số hiệu, điều khoản và quan hệ hiệu lực</p>
          </div>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onRefresh}
            disabled={!historyId || isRefreshing}
            title="Làm mới đồ thị pháp lý"
            aria-label="Làm mới đồ thị pháp lý"
          >
            <Icon name="refresh" size={15} />
          </button>
          {onClose && (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onClose}
              title="Đóng bảng đồ thị"
              aria-label="Đóng bảng đồ thị"
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>

      <div className={styles.statsStrip}>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{docTotal}</span>
          <span className={styles.statLabel}>Văn bản</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{relTotal}</span>
          <span className={styles.statLabel}>Quan hệ</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{provTotal}</span>
          <span className={styles.statLabel}>Điều khoản</span>
        </div>
      </div>

      {!selectedLegalDoc && (
        <div className={styles.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "documents"}
            className={`${styles.tab} ${tab === "documents" ? styles.tabActive : ""}`}
            onClick={() => setTab("documents")}
          >
            <Icon name="bookOpen" size={14} />
            <span>Văn bản ({documents.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "relations"}
            className={`${styles.tab} ${tab === "relations" ? styles.tabActive : ""}`}
            onClick={() => setTab("relations")}
          >
            <Icon name="graph" size={14} />
            <span>Quan hệ ({relations.length})</span>
          </button>
        </div>
      )}

      <div className={styles.body}>
        {selectedLegalDoc ? (
          <div>
            <div className={styles.provisionHeader}>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => setSelectedLegalDoc(null)}
              >
                <Icon name="arrowLeft" size={14} />
                Quay lại danh sách văn bản
              </button>
              <span className={styles.numberBadge}>
                {selectedLegalDoc.document_number || "Văn bản"}
              </span>
            </div>

            <div className={styles.searchInputWrap}>
              <Icon name="search" size={15} />
              <input
                type="text"
                value={provisionSearch}
                onChange={(e) => setProvisionSearch(e.target.value)}
                placeholder="Lọc theo số Điều, Khoản hoặc từ khóa…"
                aria-label="Lọc điều khoản"
              />
            </div>

            {isProvisionsLoading ? (
              <div className={styles.emptyState}>
                Đang tải cấu trúc điều khoản…
              </div>
            ) : provisionsError ? (
              <div className={styles.emptyState}>{provisionsError}</div>
            ) : filteredProvisions.length === 0 ? (
              <div className={styles.emptyState}>
                <strong>Chưa có điều khoản khớp</strong>
                Văn bản này là tài liệu được viện dẫn hoặc chưa trích xuất được
                cấu trúc Điều/Khoản.
              </div>
            ) : (
              <div className={styles.list}>
                {filteredProvisions.map((prov) => (
                  <details key={prov.id} className={styles.provisionItem}>
                    <summary>
                      <span>{formatProvisionLabel(prov)}</span>
                      <span className={styles.provisionPage}>
                        Tr.{" "}
                        {prov.page_number === prov.page_end_number
                          ? prov.page_number
                          : `${prov.page_number}–${prov.page_end_number}`}
                      </span>
                    </summary>
                    <p className={styles.provisionText}>{prov.text}</p>
                  </details>
                ))}
              </div>
            )}
          </div>
        ) : tab === "documents" ? (
          documents.length === 0 ? (
            <div className={styles.emptyState}>
              <strong>Chưa có dữ liệu đồ thị pháp lý</strong>
              Tải lên văn bản quy phạm pháp luật dạng PDF để hệ thống tự động
              trích xuất số hiệu, ngày hiệu lực, lĩnh vực và cấu trúc Điều
              khoản.
            </div>
          ) : (
            <div className={styles.list}>
              {documents.map((doc) => {
                const upload = doc.upload_document_id
                  ? uploadById.get(doc.upload_document_id)
                  : undefined;
                const displayName =
                  doc.title ||
                  upload?.file_name ||
                  doc.document_number ||
                  "Văn bản pháp luật";
                const refTarget =
                  doc.document_number ||
                  upload?.file_name.replace(/\.pdf$/i, "") ||
                  displayName;

                return (
                  <article key={doc.id} className={styles.docCard}>
                    <div className={styles.docTop}>
                      <div className={styles.badgeGroup}>
                        {doc.document_type && (
                          <span className={styles.typeBadge}>
                            {doc.document_type}
                          </span>
                        )}
                        {doc.document_number && (
                          <span className={styles.numberBadge}>
                            {doc.document_number}
                          </span>
                        )}
                        {doc.primary_linh_vuc_code && (
                          <span className={styles.fieldBadge}>
                            {doc.primary_linh_vuc_code}
                          </span>
                        )}
                      </div>
                      <span
                        className={
                          doc.source_type === "user_upload"
                            ? styles.uploadBadge
                            : styles.refBadge
                        }
                      >
                        {doc.source_type === "user_upload"
                          ? "Đã tải lên"
                          : "Được viện dẫn"}
                      </span>
                    </div>

                    <h3 className={styles.docTitle}>{displayName}</h3>

                    <div className={styles.metaGrid}>
                      {doc.effective_date && (
                        <span>Hiệu lực: {doc.effective_date}</span>
                      )}
                      {doc.issuing_authority && (
                        <span>Cơ quan: {doc.issuing_authority}</span>
                      )}
                      {upload && (
                        <span>Tệp: {upload.file_name}</span>
                      )}
                    </div>

                    <div className={styles.docActions}>
                      {doc.source_type === "user_upload" && (
                        <button
                          type="button"
                          className={styles.smallBtn}
                          onClick={() => void inspectProvisions(doc)}
                        >
                          <Icon name="layers" size={13} />
                          Xem Điều khoản
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.smallBtnAccent}
                        onClick={() =>
                          onAskAbout(
                            doc.document_number
                              ? `Kiểm tra tình trạng hiệu lực và các văn bản liên quan của ${doc.document_number}`
                              : `Tóm tắt nội dung chính của văn bản ${refTarget}`,
                          )
                        }
                      >
                        <Icon name="sparkle" size={13} />
                        Hỏi về văn bản này
                      </button>
                      {doc.upload_document_id && (
                        <button
                          type="button"
                          className={styles.smallBtn}
                          disabled={rebuildingDocId === doc.upload_document_id}
                          onClick={() =>
                            onRebuildUpload(doc.upload_document_id as string)
                          }
                          title="Trích xuất lại đồ thị pháp lý cho văn bản này"
                        >
                          <Icon name="refresh" size={13} />
                          {rebuildingDocId === doc.upload_document_id
                            ? "Đang dựng lại…"
                            : "Dựng lại đồ thị"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : relations.length === 0 ? (
          <div className={styles.emptyState}>
            <strong>Chưa ghi nhận quan hệ sửa đổi / viện dẫn</strong>
            Khi tài liệu tải lên có nêu căn cứ ban hành, sửa đổi, bổ sung, thay
            thế hoặc bãi bỏ văn bản khác, quan hệ kèm câu trích dẫn gốc sẽ hiển
            thị tại đây.
          </div>
        ) : (
          <div className={styles.list}>
            {relations.map((rel) => {
              const srcDoc = docById.get(rel.source_document_id);
              const dstDoc = docById.get(rel.target_document_id);
              const srcLabel =
                srcDoc?.document_number || srcDoc?.title || "Văn bản nguồn";
              const dstLabel =
                dstDoc?.document_number ||
                rel.raw_target_reference ||
                dstDoc?.title ||
                "Văn bản đích";
              const ev = evidenceByRelationId.get(rel.id);

              return (
                <article key={rel.id} className={styles.relationCard}>
                  <div className={styles.relationFlow}>
                    <span className={styles.nodeCode}>{srcLabel}</span>
                    <span
                      className={`${styles.relBadge} ${relationToneClass(rel.relation_type)}`}
                    >
                      {formatRelationType(rel.relation_type)}
                    </span>
                    <span className={styles.nodeCode}>{dstLabel}</span>
                  </div>

                  {rel.affected_provisions && (
                    <div className={styles.metaGrid}>
                      <span>Phạm vi tác động: {rel.affected_provisions}</span>
                    </div>
                  )}

                  {ev && (
                    <>
                      <blockquote className={styles.quoteBox}>
                        “{ev.quote}”
                      </blockquote>
                      <div className={styles.quoteMeta}>
                        <span>Chứng cứ: {ev.page}</span>
                        <span>
                          Độ tin cậy: {Math.round((rel.confidence || 0) * 100)}%
                        </span>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
