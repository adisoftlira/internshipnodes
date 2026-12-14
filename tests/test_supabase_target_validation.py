import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.supabase_target_validation import (
    TargetValidationError,
    validate_database_url,
    validate_restore_targets,
)


PRODUCTION_REF = "p" * 20
RESTORE_REF = "r" * 20


class SupabaseTargetValidationTests(unittest.TestCase):
    def test_direct_database_hosts_must_match_their_project_refs(self):
        url = f"postgresql://postgres:encoded%40password@db.{PRODUCTION_REF}.supabase.co:5432/postgres?sslmode=require"
        self.assertEqual(
            validate_database_url("SUPABASE_DB_URL", PRODUCTION_REF, url),
            f"db.{PRODUCTION_REF}.supabase.co",
        )

    def test_pooler_username_must_match_its_project_ref(self):
        url = f"postgresql://postgres.{RESTORE_REF}:encoded%23password@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require"
        self.assertEqual(
            validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url),
            "aws-0-us-east-1.pooler.supabase.com",
        )

    def test_restore_target_must_be_a_different_project(self):
        production_url = f"postgres://postgres:secret@db.{PRODUCTION_REF}.supabase.co/postgres"
        with self.assertRaisesRegex(TargetValidationError, "must differ"):
            validate_restore_targets(
                PRODUCTION_REF,
                production_url,
                PRODUCTION_REF,
                production_url,
            )

    def test_restore_url_cannot_claim_a_different_project_ref(self):
        production_url = f"postgres://postgres:secret@db.{PRODUCTION_REF}.supabase.co/postgres"
        wrong_restore_url = f"postgres://postgres:secret@db.{PRODUCTION_REF}.supabase.co/postgres"
        with self.assertRaisesRegex(TargetValidationError, "does not identify"):
            validate_restore_targets(
                PRODUCTION_REF,
                production_url,
                RESTORE_REF,
                wrong_restore_url,
            )

    def test_pooler_host_with_wrong_username_ref_is_rejected(self):
        url = f"postgres://postgres.{PRODUCTION_REF}:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
        with self.assertRaisesRegex(TargetValidationError, "does not identify"):
            validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url)

    def test_non_supabase_host_is_rejected(self):
        url = "postgres://postgres:secret@database.example.net:5432/postgres"
        with self.assertRaisesRegex(TargetValidationError, "does not identify"):
            validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url)

    def test_malformed_percent_encoding_is_rejected_without_echoing_url(self):
        secret_marker = "DO_NOT_PRINT_THIS_PASSWORD"
        url = f"postgres://postgres:{secret_marker}%Q1@db.{RESTORE_REF}.supabase.co/postgres"
        with self.assertRaises(TargetValidationError) as error:
            validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url)
        self.assertNotIn(secret_marker, str(error.exception))

    def test_raw_reserved_password_delimiters_are_rejected(self):
        for delimiter in ("@", "#"):
            url = f"postgres://postgres:password{delimiter}part@db.{RESTORE_REF}.supabase.co/postgres"
            with self.subTest(delimiter=delimiter):
                with self.assertRaisesRegex(TargetValidationError, "URI-encode reserved"):
                    validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url)

    def test_disabled_tls_is_rejected(self):
        url = f"postgres://postgres:secret@db.{RESTORE_REF}.supabase.co/postgres?sslmode=disable"
        with self.assertRaisesRegex(TargetValidationError, "must not disable"):
            validate_database_url("RESTORE_TEST_DB_URL", RESTORE_REF, url)


if __name__ == "__main__":
    unittest.main()
