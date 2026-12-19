import unittest

from app.domain.models import DocumentStatus, MessageRole
from app.repositories.history_repository import HistoryRepository
from app.repositories.user_repository import UserRepository
from tests.postgres import database_for


class HistoryRepositoryTests(unittest.TestCase):
    def setUp(self) -> None:
        database = database_for(self)
        self.users = UserRepository(database)
        user = self.users.create_user("Test", "test@example.com", "hash")
        self.user_id = user["id"]
        self.repository = HistoryRepository(database)

    def test_history_keeps_documents_and_history(self) -> None:
        history = self.repository.create_history(self.user_id, "Test")
        document = self.repository.create_document(
            history.id, "luat.pdf", "application/pdf", 1024
        )
        self.repository.update_document_status(
            document.id, DocumentStatus.READY.value, chunk_count=4
        )
        self.repository.add_message(history.id, MessageRole.USER, "Điều 1 là gì?")
        self.repository.add_message(history.id, MessageRole.ASSISTANT, "Trả lời")
        self.assertEqual(self.repository.list_documents(history.id)[0].chunk_count, 4)
        self.assertEqual(
            [item.role for item in self.repository.list_messages(history.id)],
            ["user", "assistant"],
        )

    def test_soft_delete_history_hides_but_preserves_state(self) -> None:
        history = self.repository.create_history(self.user_id, "Test")
        self.repository.create_document(history.id, "test.txt", "text/plain", 12)
        self.repository.add_message(history.id, MessageRole.USER, "test")
        self.assertTrue(self.repository.soft_delete_history(history.id))

        self.assertIsNone(self.repository.get_history(history.id))
        self.assertEqual(self.repository.list_histories_by_user(self.user_id), [])
        deleted = self.repository.get_history(history.id, include_deleted=True)
        self.assertIsNotNone(deleted)
        self.assertIsNotNone(deleted.deleted_at)
        self.assertEqual(len(self.repository.list_documents(history.id)), 1)
        self.assertEqual(len(self.repository.list_messages(history.id)), 1)

        restored = self.repository.restore_history(history.id)
        self.assertIsNotNone(restored)
        self.assertIsNone(restored.deleted_at)
        self.assertEqual(
            [item.id for item in self.repository.list_histories_by_user(self.user_id)],
            [history.id],
        )

    def test_case_insensitive_email_is_unique(self) -> None:
        self.assertEqual(self.users.find_by_email("TEST@EXAMPLE.COM")["id"], self.user_id)
        with self.assertRaisesRegex(ValueError, "Email"):
            self.users.create_user("Duplicate", " Test@Example.com ", "hash")


if __name__ == "__main__":
    unittest.main()
