#!/usr/bin/env python3
"""Validate Supabase PostgreSQL target identity without revealing connection strings."""

from __future__ import annotations

import os
import re
import sys
from urllib.parse import parse_qs, unquote, urlsplit

_PROJECT_REF = re.compile(r"^[a-z0-9]{20}$")
_BAD_PERCENT_ESCAPE = re.compile(r"%(?![0-9a-fA-F]{2})")


class TargetValidationError(ValueError):
    """A safe-to-display configuration error that never includes secret values."""


def validate_project_ref(label: str, project_ref: str) -> None:
    if not _PROJECT_REF.fullmatch(project_ref or ""):
        raise TargetValidationError(
            f"{label} must be a 20-character lowercase Supabase project reference"
        )


def validate_database_url(label: str, project_ref: str, database_url: str) -> str:
    """Return the database hostname after verifying it belongs to project_ref."""
    validate_project_ref(f"{label} project ref", project_ref)
    if not database_url or any(char.isspace() for char in database_url):
        raise TargetValidationError(
            f"{label} must be a PostgreSQL URL; verify that reserved credential characters are URI-encoded"
        )
    if "#" in database_url:
        raise TargetValidationError(
            f"{label} contains an unencoded fragment delimiter; URI-encode reserved characters such as #"
        )

    try:
        parsed = urlsplit(database_url)
        hostname = (parsed.hostname or "").lower()
        username = unquote(parsed.username or "")
        password = parsed.password
        # Accessing .port catches malformed authority syntax without exposing it.
        _ = parsed.port
    except ValueError:
        raise TargetValidationError(
            f"{label} is not a valid PostgreSQL URL; verify URI encoding and host syntax"
        ) from None

    if parsed.scheme.lower() not in {"postgres", "postgresql"} or not hostname:
        raise TargetValidationError(
            f"{label} must use a PostgreSQL URL for the configured Supabase project"
        )
    if not username or password is None or not unquote(password):
        raise TargetValidationError(
            f"{label} must contain database credentials; verify URI-encoding of reserved characters"
        )

    if parsed.fragment or "#" in database_url or parsed.netloc.count("@") != 1:
        raise TargetValidationError(
            f"{label} has malformed credential delimiters; URI-encode reserved characters such as @ and #"
        )

    # Literal percent signs in URI user-info are commonly caused by a password
    # copied without percent-encoding. Do not include the URL in the diagnostic.
    authority_userinfo = parsed.netloc.rsplit("@", 1)[0]
    if _BAD_PERCENT_ESCAPE.search(authority_userinfo):
        raise TargetValidationError(
            f"{label} has malformed percent-encoding in its credentials; URI-encode reserved characters"
        )

    query = parse_qs(parsed.query, keep_blank_values=True)
    if any(value.lower() == "disable" for value in query.get("sslmode", [])):
        raise TargetValidationError(f"{label} must not disable PostgreSQL TLS")

    direct_host = f"db.{project_ref}.supabase.co"
    if hostname == direct_host:
        return hostname

    is_supabase_pooler = hostname == "pooler.supabase.com" or hostname.endswith(
        ".pooler.supabase.com"
    )
    if is_supabase_pooler and username.rsplit(".", 1)[-1] == project_ref:
        return hostname

    raise TargetValidationError(
        f"{label} does not identify its configured Supabase project; use that project's direct DB host or pooler username"
    )


def validate_restore_targets(
    production_ref: str,
    production_url: str,
    restore_ref: str,
    restore_url: str,
) -> None:
    validate_project_ref("Production", production_ref)
    validate_project_ref("Restore-test", restore_ref)
    if production_ref == restore_ref:
        raise TargetValidationError(
            "Restore-test project ref must differ from the production project ref"
        )

    validate_database_url("SUPABASE_DB_URL", production_ref, production_url)
    validate_database_url("RESTORE_TEST_DB_URL", restore_ref, restore_url)


def main() -> int:
    try:
        validate_restore_targets(
            os.environ.get("SUPABASE_PROJECT_REF", ""),
            os.environ.get("SUPABASE_DB_URL", ""),
            os.environ.get("RESTORE_TEST_PROJECT_REF", ""),
            os.environ.get("RESTORE_TEST_DB_URL", ""),
        )
    except TargetValidationError as exc:
        print(f"::error::{exc}", file=sys.stderr)
        return 1

    print(
        "restore_target_identity=passed production_ref_match=true "
        "restore_ref_match=true separate_projects=true"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
