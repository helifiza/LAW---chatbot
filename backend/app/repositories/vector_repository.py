from __future__ import annotations

from dataclasses import asdict
from typing import Sequence

from pgvector import Vector
from psycopg.types.json import Jsonb

from app.domain.legal_document import normalize_document_type, normalize_document_type_filter
from app.domain.models import ChunkDetail, SearchResult
from app.repositories.database import Repository


class VectorRepository(Repository):
    """Exact cosine search over the chunks of one conversation."""

    @staticmethod
    def _row(chunk: ChunkDetail, embedding: Sequence[float]) -> tuple:
        metadata = asdict(chunk)
        metadata["document_type"] = normalize_document_type(chunk.document_type)
        return (
            metadata.pop("history_id"), metadata.pop("document_id"),
            metadata.pop("element_id"), metadata.pop("text"),
            Jsonb(metadata), Vector(embedding),
        )

    @staticmethod
    def _chunk(row: dict) -> ChunkDetail:
        return ChunkDetail(
            history_id=row["history_id"], document_id=row["document_id"],
            element_id=row["element_id"], text=row["content"], **row["metadata"],
        )

    def upsert(
        self,
        chunks: Sequence[ChunkDetail],
        embeddings: Sequence[Sequence[float]],
        batch_size: int = 200,
    ) -> int:
        if len(chunks) != len(embeddings):
            raise ValueError(f"Số chunk ({len(chunks)}) khác số embedding ({len(embeddings)})")
        if batch_size < 1:
            raise ValueError("batch_size phải lớn hơn 0")
        with self._connection() as connection, connection.cursor() as cursor:
            for start in range(0, len(chunks), batch_size):
                cursor.executemany(
                    """INSERT INTO chunks
                       (history_id, document_id, element_id, content, metadata, embedding)
                       VALUES (%s, %s, %s, %s, %s, %s)
                       ON CONFLICT (history_id, document_id, element_id) DO UPDATE SET
                         content = excluded.content, metadata = excluded.metadata,
                         embedding = excluded.embedding""",
                    [self._row(chunk, embeddings[i]) for i, chunk in
                     enumerate(chunks[start:start + batch_size], start)],
                )
        return len(chunks)

    def query(
        self,
        history_id: str,
        query_embedding: Sequence[float],
        top_k: int,
        document_ids: Sequence[str] | None = None,
        linh_vuc_filter: Sequence[str] | None = None,
        document_type_filter: Sequence[str] | None = None,
    ) -> list[SearchResult]:
        query = """SELECT history_id, document_id, element_id, content, metadata,
                          embedding <=> %s AS distance
                   FROM chunks WHERE history_id = %s"""
        params: list[object] = [Vector(query_embedding), history_id]
        if document_ids is not None:
            query += " AND document_id = ANY(%s)"
            params.append(list(document_ids))
        if linh_vuc_filter:
            query += " AND metadata->>'linh_vuc' = ANY(%s)"
            params.append(list(linh_vuc_filter))
        types = normalize_document_type_filter(document_type_filter)
        if types:
            query += " AND metadata->>'document_type' = ANY(%s)"
            params.append(list(types))
        query += " ORDER BY distance, element_id LIMIT %s"
        params.append(max(1, top_k))
        with self._connection() as connection:
            rows = connection.execute(query, params).fetchall()
        return [
            SearchResult(chunk=self._chunk(row), score=1.0 - row["distance"])
            for row in rows
        ]

    def list_chunks(self, history_id: str) -> list[ChunkDetail]:
        return self._list(history_id, None)

    def list_chunks_by_documents(
        self, history_id: str, document_ids: Sequence[str],
    ) -> list[ChunkDetail]:
        return self._list(history_id, document_ids)

    def _list(
        self, history_id: str, document_ids: Sequence[str] | None,
    ) -> list[ChunkDetail]:
        query = """SELECT history_id, document_id, element_id, content, metadata
                   FROM chunks WHERE history_id = %s"""
        params: list[object] = [history_id]
        if document_ids is not None:
            query += " AND document_id = ANY(%s)"
            params.append(list(document_ids))
        query += " ORDER BY document_id, (metadata->>'chunk_index')::integer"
        with self._connection() as connection:
            return [self._chunk(row) for row in connection.execute(query, params)]

    def update_document_metadata(
        self, history_id: str, document_id: str, *, document_type: str | None,
    ) -> int:
        with self._connection() as connection:
            return connection.execute(
                """UPDATE chunks SET metadata = metadata || %s
                   WHERE history_id = %s AND document_id = %s""",
                (Jsonb({"document_type": normalize_document_type(document_type)}),
                 history_id, document_id),
            ).rowcount

    def delete_document(self, history_id: str, document_id: str) -> None:
        with self._connection() as connection:
            connection.execute(
                "DELETE FROM chunks WHERE history_id = %s AND document_id = %s",
                (history_id, document_id),
            )

    def delete_history(self, history_id: str) -> None:
        with self._connection() as connection:
            connection.execute("DELETE FROM chunks WHERE history_id = %s", (history_id,))

    def count(self) -> int:
        with self._connection() as connection:
            return connection.execute("SELECT count(*) FROM chunks").fetchone()["count"]
