"""One-time offline import from the last SQLite/Chroma layout."""
import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from pgvector import Vector
from psycopg import sql
from psycopg.types.json import Jsonb

from app.core.config import Settings
from app.repositories.database import open_database

TABLES = (
    "users", "history", "documents", "messages", "legal_documents",
    "legal_document_versions", "legal_document_fields", "legal_metadata_evidence",
    "legal_provisions", "legal_relations", "legal_relation_evidence",
    "legal_relation_provisions",
)


def copy_vectors(target, settings):
    import chromadb

    # Chroma may update its files on open. Work on a disposable copy.
    with TemporaryDirectory() as temp:
        shutil.copytree("/legacy/chroma_gemini", temp, dirs_exist_ok=True)
        client = chromadb.PersistentClient(path=temp)
        try:
            collection = client.get_collection(os.getenv(
                "CHROMA_COLLECTION_NAME", "slaw_documents_gemini_embedding_001_768_v1"
            ))
            config = collection.metadata or {}
            if (config.get("embedding_model") != settings.embedding_model or
                    config.get("embedding_provider") != settings.embedding_provider):
                raise ValueError("Embedding model or provider mismatch")
            for offset in range(0, collection.count(), 200):
                batch = collection.get(limit=200, offset=offset,
                                       include=["embeddings", "documents", "metadatas"])
                for key, text, meta, vector in zip(
                    batch["ids"], batch["documents"], batch["metadatas"],
                    batch["embeddings"], strict=True,
                ):
                    history = meta.pop("history_id")
                    document = meta.pop("document_id")
                    for field in ("chuong", "muc", "dieu", "linh_vuc", "document_type"):
                        meta[field] = meta.get(field) or None
                    target.execute(
                        """INSERT INTO chunks
                           (history_id, document_id, element_id, content, metadata, embedding)
                           VALUES (%s, %s, %s, %s, %s, %s)""",
                        (history, document, key, text, Jsonb(meta), Vector(vector)),
                    )
        finally:
            client.close()


def migrate(source, target, settings):
    target.execute("LOCK TABLE users IN EXCLUSIVE MODE")
    if target.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        raise RuntimeError("Import requires an empty destination")
    for table in TABLES:
        rows = source.execute(f'SELECT * FROM "{table}"')
        names = [column[0] for column in rows.description]
        if table == "legal_relations":
            names = ["relation_effective_date" if n == "effective_date" else n for n in names]
        statement = sql.SQL("COPY {} ({}) FROM STDIN").format(
            sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, names))
        )
        with target.cursor().copy(statement) as copy:
            for row in rows:
                copy.write_row(row)
    if target.execute("SELECT 1 FROM documents WHERE chunk_count > 0 LIMIT 1").fetchone():
        copy_vectors(target, settings)
        if target.execute(
            """SELECT d.id FROM documents d LEFT JOIN chunks c ON c.document_id = d.id
               GROUP BY d.id HAVING count(c.element_id) <> d.chunk_count LIMIT 1"""
        ).fetchone():
            raise RuntimeError("Chunk counts do not match, rolling back")
    target.execute(
        """SELECT setval(pg_get_serial_sequence('messages', 'id'),
                         COALESCE(max(id), 1), max(id) IS NOT NULL) FROM messages"""
    )
    return target.execute("SELECT count(*) AS users FROM users").fetchone()["users"]


if __name__ == "__main__":
    settings = Settings.from_env()
    path = Path("/legacy/slaw_gemini.db")
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as source, open_database(
        settings.database_url, settings.embedding_provider,
        settings.embedding_model, settings.embedding_dimension,
    ) as pool, pool.connection() as target:
        count = migrate(source, target, settings)
    print(f"Import complete, users = {count}")
