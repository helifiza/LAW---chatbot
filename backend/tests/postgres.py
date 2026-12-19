import os
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql

from app.repositories.database import open_database


def database_for(case: unittest.TestCase):
    """Each test gets a private schema on the Docker test database."""
    if os.getenv("PGDATABASE") != "slaw_test":
        raise RuntimeError("Use docker compose run --rm --build test")
    schema = "test_" + uuid4().hex
    connection = psycopg.connect(autocommit=True)
    case.addCleanup(connection.close)
    connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
    connection.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    case.addCleanup(
        connection.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema))
    )
    pool = open_database(f"options=-csearch_path={schema},public", "fake", "test", 3)
    case.addCleanup(pool.close)
    return pool
