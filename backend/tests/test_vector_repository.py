import unittest
from dataclasses import replace

from psycopg.errors import DataException, ForeignKeyViolation

from app.domain.models import ChunkDetail
from app.repositories.vector_repository import VectorRepository
from app.repositories.history_repository import HistoryRepository
from app.repositories.user_repository import UserRepository
from tests.postgres import database_for


def make_chunk(history_id: str, document_id: str, element_id: str) -> ChunkDetail:
    text = f"Nội dung {history_id}"
    return ChunkDetail(
        history_id, document_id, "user", element_id, f"{document_id}.txt", 1, 1,
        "text", None, None, None, text, 0, len(text), 4,
        "2026-07-20T00:00:00+00:00",
    )


class VectorRepositoryTests(unittest.TestCase):
    def setUp(self):
        pool = database_for(self)
        self.vectors = VectorRepository(pool)
        self.histories = HistoryRepository(pool)
        user = UserRepository(pool).create_user("Test", "user@example.com", "hash")
        self.a = self.histories.create_history(user["id"], "A").id
        self.b = self.histories.create_history(user["id"], "B").id
        self.doc_a = self.histories.create_document(self.a, "a.txt", "text/plain", 12).id
        self.doc_b = self.histories.create_document(self.b, "b.txt", "text/plain", 12).id
        self.law = self.histories.create_document(self.a, "law.txt", "text/plain", 12).id

    def test_cosine_ranking_filters_upsert_and_cascade(self):
        a = replace(make_chunk(self.a, self.doc_a, "a"), linh_vuc="01")
        law = replace(make_chunk(self.a, self.law, "law"), linh_vuc="02")
        self.vectors.upsert([a, law], [[0, 1, 0], [1, 0, 0]])
        hits = self.vectors.query(self.a, [1, 0, 0], 2)
        self.assertEqual([hit.score for hit in hits], [1.0, 0.0])
        self.assertEqual(hits[0].chunk, law)
        self.assertEqual(self.vectors.query(self.a, [1, 0, 0], 1, [self.law], ["01"]), [])
        self.vectors.upsert([a], [[1, 0, 0]])
        self.assertEqual(self.vectors.count(), 2)
        self.assertEqual(self.vectors.query(self.a, [1, 0, 0], 1, [self.doc_a])[0].score, 1)
        self.histories.soft_delete_history(self.a)
        self.histories.restore_history(self.a)
        self.assertEqual(self.vectors.count(), 2)
        self.histories.delete_document(self.a, self.doc_a)
        self.assertEqual(self.vectors.list_chunks(self.a), [law])

    def test_invalid_dimension_rolls_back_all_batches(self):
        chunks = [make_chunk(self.a, self.doc_a, key) for key in ("a", "b")]
        with self.assertRaises(DataException):
            self.vectors.upsert(chunks, [[1, 0, 0], [0, 1]], batch_size=1)
        self.assertEqual(self.vectors.count(), 0)

    def test_document_must_belong_to_history(self):
        with self.assertRaises(ForeignKeyViolation):
            self.vectors.upsert([make_chunk(self.b, self.doc_a, "a")], [[1, 0, 0]])

    def test_query_and_delete_are_scoped_to_history(self) -> None:
        repository = self.vectors
        repository.upsert(
            [make_chunk(self.a, self.doc_a, "chunk-a"), make_chunk(self.b, self.doc_b, "chunk-b")],
            [[1.0, 0.0, 0.0], [1.0, 0.0, 0.0]],
        )
        results = repository.query(self.a, [1.0, 0.0, 0.0], 5)
        self.assertEqual([item.chunk.element_id for item in results], ["chunk-a"])
        repository.delete_document(self.a, self.doc_a)
        self.assertEqual(repository.query(self.a, [1.0, 0.0, 0.0], 5), [])
        self.assertEqual(repository.count(), 1)


    def test_document_type_is_stored_updated_and_used_as_query_filter(self) -> None:
        repository = self.vectors
        decree = replace(
            make_chunk(self.a, self.doc_a, "chunk-decree"),
            document_type="nghị định",
        )
        law = replace(
            make_chunk(self.a, self.law, "chunk-law"),
            document_type="luật",
        )
        repository.upsert([decree, law], [[1.0, 0.0, 0.0], [1.0, 0.0, 0.0]])

        decree_results = repository.query(
            self.a, [1.0, 0.0, 0.0], 5,
            document_type_filter=["NGHI DINH"],
        )
        self.assertEqual(
            [item.chunk.element_id for item in decree_results],
            ["chunk-decree"],
        )
        self.assertEqual(decree_results[0].chunk.document_type, "nghị định")

        updated_count = repository.update_document_metadata(
            self.a, self.law, document_type="nghị định"
        )
        self.assertEqual(updated_count, 1)
        updated_results = repository.query(
            self.a, [1.0, 0.0, 0.0], 5,
            document_type_filter=["nghị định"],
        )
        self.assertEqual(
            {item.chunk.element_id for item in updated_results},
            {"chunk-decree", "chunk-law"},
        )



if __name__ == "__main__":
    unittest.main()
