from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Sequence

from app.domain.models import (
    DocumentRecord,
    DocumentStatus,
    HistoryStatus,
    MessageRecord,
    MessageRole,
    HistoryRecord,
    utc_now,
)
from app.repositories.database import Repository


def _to_iso(value: datetime) -> str:
    return value.isoformat()


def _from_iso(value: str) -> datetime:
    return datetime.fromisoformat(value)


class HistoryRepository(Repository):
    @staticmethod
    def _history_from_row(row: dict[str, Any]) -> HistoryRecord:
        return HistoryRecord(
            id=row["id"],
            user_id=row["user_id"],
            title=row["title"],
            status=row["status"], 
            created_at=_from_iso(row["created_at"]),
            updated_at=_from_iso(row["updated_at"]),
            deleted_at=_from_iso(row["deleted_at"]) if row["deleted_at"] else None,
        )

    @staticmethod
    def _document_from_row(row: dict[str, Any]) -> DocumentRecord:
        return DocumentRecord(
            id=row["id"],
            history_id=row["history_id"],
            file_name=row["file_name"],
            mime_type=row["mime_type"],
            size_bytes=int(row["size_bytes"]),
            status=row["status"],
            chunk_count=int(row["chunk_count"]),
            error_message=row["error_message"],
            created_at=_from_iso(row["created_at"]),
            linh_vuc=row["linh_vuc"],
            graph_status=row["graph_status"],
            graph_error=row["graph_error"],
        )

    @staticmethod
    def _message_from_row(row: dict[str, Any]) -> MessageRecord:
        return MessageRecord(
            id=int(row["id"]),
            history_id=row["history_id"],
            role=row["role"],
            content=row["content"],
            sources=row["sources"],
            created_at=_from_iso(row["created_at"]),
        )

    def create_history(self, user_id: str, title: str) -> HistoryRecord:
        now = utc_now()
        history = HistoryRecord(
            id=str(uuid.uuid4()),
            user_id = user_id,
            title=title,
            status=HistoryStatus.ACTIVE.value,
            created_at=now,
            updated_at=now,
        )
        with self._connection() as connection:
            connection.execute(
                """
                INSERT INTO history(id, user_id, title,status, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    history.id,
                    history.user_id,
                    history.title,
                    history.status,
                    _to_iso(history.created_at),
                    _to_iso(history.updated_at),
                ),
            )
        return history

    def get_history(
        self, history_id: str, *, include_deleted: bool = False
    ) -> HistoryRecord | None:
        query = "SELECT * FROM history WHERE id = %s"
        if not include_deleted:
            query += " AND deleted_at IS NULL"
        with self._connection() as connection:
            row = connection.execute(query, (history_id,)).fetchone()
        return self._history_from_row(row) if row else None

    def set_history_status(self, history_id: str, status: str) -> HistoryRecord | None:
        now = utc_now()
        with self._connection() as connection:
            connection.execute(
                """UPDATE history SET status = %s, updated_at = %s
                   WHERE id = %s AND deleted_at IS NULL""",
                (status, _to_iso(now), history_id),
            )
        return self.get_history(history_id)

    def list_histories_by_user(self, user_id: str, status: str | None = None) -> list[HistoryRecord]:
        query = "SELECT * FROM history WHERE user_id = %s AND deleted_at IS NULL"
        params: list[object] = [user_id]
        if status:
            query += " AND status = %s"
            params.append(status)
        query += " ORDER BY updated_at DESC"
        with self._connection() as connection:
            rows = connection.execute(query, params).fetchall()
        return [self._history_from_row(row) for row in rows]

    def touch_history(self, history_id: str, title: str |None = None) -> HistoryRecord | None:
        now = utc_now()
        with self._connection() as connection:
            if title is not None:
                connection.execute(
                    """
                    UPDATE history
                    SET updated_at = %s, title = %s
                    WHERE id = %s AND deleted_at IS NULL
                    """,
                    (_to_iso(now), title, history_id),
                )
            else:
                connection.execute(
                    """
                    UPDATE history
                    SET updated_at = %s
                    WHERE id = %s AND deleted_at IS NULL
                    """,
                    (_to_iso(now), history_id),
                )
        return self.get_history(history_id)

    def soft_delete_history(self, history_id: str) -> bool:
        now = utc_now()
        with self._connection() as connection:
            cursor = connection.execute(
                """UPDATE history
                   SET deleted_at = %s, updated_at = %s
                   WHERE id = %s AND deleted_at IS NULL""",
                (_to_iso(now), _to_iso(now), history_id),
            )
        return cursor.rowcount > 0

    def list_deleted_histories(
        self, *, limit: int = 100, offset: int = 0
    ) -> list[HistoryRecord]:
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT * FROM history
                   WHERE deleted_at IS NOT NULL
                   ORDER BY deleted_at DESC
                   LIMIT %s OFFSET %s""",
                (limit, offset),
            ).fetchall()
        return [self._history_from_row(row) for row in rows]

    def restore_history(self, history_id: str) -> HistoryRecord | None:
        now = utc_now()
        with self._connection() as connection:
            cursor = connection.execute(
                """UPDATE history
                   SET deleted_at = NULL, updated_at = %s
                   WHERE id = %s AND deleted_at IS NOT NULL""",
                (_to_iso(now), history_id),
            )
        if cursor.rowcount == 0:
            return None
        return self.get_history(history_id)

    def create_document(
        self,
        history_id: str,
        file_name: str,
        mime_type: str,
        size_bytes: int,
    ) -> DocumentRecord:
        now = utc_now()
        document = DocumentRecord(
            id=str(uuid.uuid4()),
            history_id=history_id,
            file_name=file_name,
            mime_type=mime_type,
            size_bytes=size_bytes,
            status=DocumentStatus.PROCESSING.value,
            chunk_count=0,
            error_message=None,
            created_at=now,
            linh_vuc=None,
            graph_status="pending",
            graph_error=None,
        )
        with self._connection() as connection:
            connection.execute(
                """
                INSERT INTO documents(
                    id, history_id, file_name, mime_type, size_bytes,
                    status, chunk_count, error_message, created_at, linh_vuc
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    document.id,
                    document.history_id,
                    document.file_name,
                    document.mime_type,
                    document.size_bytes,
                    document.status,
                    document.chunk_count,
                    document.error_message,
                    _to_iso(document.created_at),
                    document.linh_vuc,
                ),
            )
        return document

    def update_document_status(
        self,
        document_id: str,
        status: str,
        chunk_count: int = 0,
        error_message: str | None = None,
    ) -> DocumentRecord | None:
        with self._connection() as connection:
            connection.execute(
                """
                UPDATE documents
                SET status = %s, chunk_count = %s, error_message = %s
                WHERE id = %s
                """,
                (status, chunk_count, error_message, document_id),
            )
        return self.get_document(document_id)

    def update_document_linh_vuc(
        self,
        document_id: str,
        linh_vuc: str | None,
    ) -> DocumentRecord | None:
        """Gọi sau khi LinhVucClassificationService phân loại xong. Cho phép ghi None (giữ nguyên "chưa xác định") nếu phân
        loại thất bại hoặc model không chắc chắn."""
        with self._connection() as connection:
            connection.execute(
                "UPDATE documents SET linh_vuc = %s WHERE id = %s",
                (linh_vuc, document_id),
            )
        return self.get_document(document_id)

    def update_document_graph_status(
        self, document_id: str, status: str, error_message: str | None = None
    ) -> DocumentRecord | None:
        with self._connection() as connection:
            connection.execute(
                "UPDATE documents SET graph_status = %s, graph_error = %s WHERE id = %s",
                (status, error_message, document_id),
            )
        return self.get_document(document_id)

    def get_document(self, document_id: str) -> DocumentRecord | None:
        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM documents WHERE id = %s", (document_id,)
            ).fetchone()
        return self._document_from_row(row) if row else None

    def list_documents(self, history_id: str) -> list[DocumentRecord]:
        with self._connection() as connection:
            rows = connection.execute(
                """
                SELECT * FROM documents
                WHERE history_id = %s
                ORDER BY created_at ASC
                """,
                (history_id,),
            ).fetchall()
        return [self._document_from_row(row) for row in rows]

    def count_documents(
        self,
        history_id: str,
        statuses: Sequence[str] | None = None,
    ) -> int:
        query = "SELECT COUNT(*) AS total FROM documents WHERE history_id = %s"
        params: list[object] = [history_id]
        if statuses:
            query += " AND status = ANY(%s)"
            params.append(list(statuses))
        with self._connection() as connection:
            return int(connection.execute(query, params).fetchone()["total"])

    def delete_document(self, history_id: str, document_id: str) -> bool:
        with self._connection() as connection:
            cursor = connection.execute(
                "DELETE FROM documents WHERE id = %s AND history_id = %s",
                (document_id, history_id),
            )
        return cursor.rowcount > 0

    def add_message(
        self,
        history_id: str,
        role: MessageRole | str,
        content: str,
        sources: str | None = None,
    ) -> MessageRecord:
        now = utc_now()
        role_value = role.value if isinstance(role, MessageRole) else role
        with self._connection() as connection:
            cursor = connection.execute(
                """
                INSERT INTO messages(history_id, role, content, sources, created_at)
                VALUES (%s, %s, %s, %s, %s) RETURNING id
                """,
                (history_id, role_value, content,sources, _to_iso(now)),
            )
            message_id = int(cursor.fetchone()["id"])
        return MessageRecord(
            id=message_id,
            history_id=history_id,
            role=role_value,
            content=content,
            sources=sources,
            created_at=now,
        )

    def list_messages(
        self,
        history_id: str,
        limit: int | None = None,
    ) -> list[MessageRecord]:
        with self._connection() as connection:
            if limit is None:
                rows = connection.execute(
                    """
                    SELECT * FROM messages
                    WHERE history_id = %s ORDER BY id ASC
                    """,
                    (history_id,),
                ).fetchall()
            else:
                rows = connection.execute(
                    """
                    SELECT * FROM (
                        SELECT * FROM messages
                        WHERE history_id = %s
                        ORDER BY id DESC LIMIT %s
                    ) ORDER BY id ASC
                    """,
                    (history_id, limit),
                ).fetchall()
        return [self._message_from_row(row) for row in rows]
