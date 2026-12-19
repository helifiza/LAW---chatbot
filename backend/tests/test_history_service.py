import unittest

from app.core.errors import DocumentLimitError, HistoryNotFoundError
from app.repositories.history_repository import HistoryRepository
from app.repositories.user_repository import UserRepository
from app.services.history_service import HistoryService
from tests.postgres import database_for


class HistoryServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        database = database_for(self)
        self.user = UserRepository(database).create_user("Test", "test@example.com", "hash")
        self.repository = HistoryRepository(database)

    def test_missing_history_raises_domain_error(self) -> None:
        service = HistoryService(self.repository)
        with self.assertRaises(HistoryNotFoundError):
            service.require_active("missing")

    def test_document_limit_is_enforced_in_backend(self) -> None:
        service = HistoryService(self.repository, max_documents=1)
        history = service.create(self.user["id"], "Test")
        service.start_document(history.id, "one.pdf", "application/pdf", 10)
        with self.assertRaises(DocumentLimitError):
            service.start_document(history.id, "two.pdf", "application/pdf", 10)

    def test_delete_and_restore_history(self) -> None:
        service = HistoryService(self.repository)
        history = service.create(self.user["id"], "Test")

        service.delete_history(history.id)

        with self.assertRaises(HistoryNotFoundError):
            service.get_any(history.id)
        self.assertEqual(
            [item.id for item in service.list_deleted_histories()], [history.id]
        )

        restored = service.restore_history(history.id)
        self.assertEqual(restored.id, history.id)
        self.assertEqual(service.get_any(history.id).id, history.id)


if __name__ == "__main__":
    unittest.main()
