from pathlib import Path

import psycopg
from pgvector.psycopg import register_vector
from psycopg import sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


def open_database(
    conninfo: str, provider: str, model: str, dimension: int
) -> ConnectionPool:
    """Initialize the schema before registering vector types on pooled connections."""
    schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
    with psycopg.connect(conninfo, connect_timeout=10) as connection:
        connection.execute("SELECT pg_advisory_xact_lock(hashtext('slaw.schema'))")
        connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
        connection.execute(sql.SQL(schema).format(dimension=sql.Literal(dimension)))
        connection.execute(
            """INSERT INTO embedding_config(provider, model, dimension)
               VALUES (%s, %s, %s) ON CONFLICT DO NOTHING""",
            (provider, model, dimension),
        )
        stored = connection.execute(
            "SELECT provider, model, dimension FROM embedding_config"
        ).fetchone()
        if stored != (provider, model, dimension):
            raise ValueError(
                f"Cấu hình embedding khác với dữ liệu hiện có {stored}. "
                "Khôi phục cấu hình cũ hoặc lập chỉ mục lại trong CSDL mới."
            )

    return ConnectionPool(
        conninfo, min_size=1, max_size=10, open=True,
        kwargs={"row_factory": dict_row, "connect_timeout": 10},
        configure=register_vector,
        check=ConnectionPool.check_connection,
    )


class Repository:
    def __init__(self, pool: ConnectionPool) -> None:
        self._pool = pool

    def _connection(self):
        return self._pool.connection()
