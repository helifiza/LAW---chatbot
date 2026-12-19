from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from psycopg.errors import UniqueViolation

from app.repositories.database import Repository


class UserRepository(Repository):
    @staticmethod
    def _normalize_email(email: str) -> str:
        """
        Chuẩn hóa email.

        Ví dụ:
        '  Test@Example.com ' -> 'test@example.com'
        """
        return email.strip().lower()

    @staticmethod
    def _row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": row["id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "password_hash": row["password_hash"],
            "role": row["role"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def create_user(
        self,
        full_name: str,
        email: str,
        password_hash: str,
        role: str = "user",
    ) -> dict[str, str]:
        """
        Tạo tài khoản mới.

        Lưu ý:
        - password_hash phải là mật khẩu đã được AuthService mã hóa.
        - Không truyền mật khẩu gốc vào hàm này.
        - Kết quả trả về không chứa password_hash.
        """
        normalized_name = full_name.strip()
        normalized_email = self._normalize_email(email)

        if not normalized_name:
            raise ValueError("Họ và tên không được để trống.")

        if not normalized_email:
            raise ValueError("Email không được để trống.")

        if not password_hash:
            raise ValueError("Mật khẩu chưa được mã hóa.")

        user_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()

        try:
            with self._connection() as connection:
                connection.execute(
                    """
                    INSERT INTO users (
                        id,
                        full_name,
                        email,
                        password_hash,
                        role,
                        created_at,
                        updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        user_id,
                        normalized_name,
                        normalized_email,
                        password_hash,
                        role,
                        now,
                        now,
                    ),
                )

        except UniqueViolation as error:
            if error.diag.constraint_name == "users_email_lower":
                raise ValueError("Email này đã được đăng ký.") from error
            raise

        # Không trả password_hash về frontend.
        return {
            "id": user_id,
            "full_name": normalized_name,
            "email": normalized_email,
            "role": role,
            "created_at": now,
            "updated_at": now,
        }

    def find_by_email(
        self,
        email: str,
    ) -> dict[str, Any] | None:
        """
        Tìm tài khoản theo email.

        Hàm này có trả password_hash vì AuthService cần
        dùng nó để kiểm tra mật khẩu khi đăng nhập.
        """
        normalized_email = self._normalize_email(email)

        with self._connection() as connection:
            row = connection.execute(
                """
                SELECT
                    id,
                    full_name,
                    email,
                    password_hash,
                    role,
                    created_at,
                    updated_at
                FROM users
                WHERE lower(email) = %s
                LIMIT 1
                """,
                (normalized_email,),
            ).fetchone()

        if row is None:
            return None

        return self._row_to_dict(row)

    def find_by_id(
        self,
        user_id: str,
    ) -> dict[str, str] | None:
        """
        Tìm tài khoản theo ID.

        Hàm này không trả password_hash, phù hợp để dùng
        cho API /auth/me sau này.
        """
        with self._connection() as connection:
            row = connection.execute(
                """
                SELECT
                    id,
                    full_name,
                    email,
                    role,
                    created_at,
                    updated_at
                FROM users
                WHERE id = %s
                LIMIT 1
                """,
                (user_id,),
            ).fetchone()

        if row is None:
            return None

        return {
            "id": row["id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "role": row["role"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }