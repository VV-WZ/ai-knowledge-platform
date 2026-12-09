from __future__ import annotations

import uuid

import psycopg

from app.core.config import settings
from tests.conftest import connect_kwargs, requires_db


@requires_db
def test_users_policy_blocks_anonymous_and_allows_login_lookup() -> None:
    owner_kwargs = connect_kwargs(settings.database_url)
    app_kwargs = connect_kwargs(settings.app_database_url)
    user_id = uuid.uuid4()
    email = f"users-policy-{uuid.uuid4().hex[:8]}@example.com"

    with psycopg.connect(**owner_kwargs) as owner:
        owner.execute(
            "INSERT INTO users (id, email, display_name) VALUES (%s, %s, 'policy')",
            (user_id, email),
        )
        owner.commit()

    try:
        with psycopg.connect(**app_kwargs) as app_conn:
            # No identity GUC: users_self must not fall back to "see everything".
            app_conn.execute("SELECT set_config('app.user_id', '', true)")
            rows = app_conn.execute(
                "SELECT id FROM users WHERE id = %s", (user_id,)
            ).fetchall()
            assert rows == []
            app_conn.rollback()

            # Login/register uses the narrow email lookup policy.
            app_conn.execute("SELECT set_config('app.auth_email', %s, true)", (email,))
            rows = app_conn.execute(
                "SELECT id FROM users WHERE email = %s", (email,)
            ).fetchall()
            assert [row[0] for row in rows] == [user_id]
            app_conn.rollback()
    finally:
        with psycopg.connect(**owner_kwargs) as owner:
            owner.execute("DELETE FROM users WHERE id = %s", (user_id,))
            owner.commit()


@requires_db
def test_rls_blocks_cross_tenant_reads_and_writes() -> None:
    owner_kwargs = connect_kwargs(settings.database_url)
    app_kwargs = connect_kwargs(settings.app_database_url)

    user_a = uuid.uuid4()
    user_b = uuid.uuid4()
    workspace_a = uuid.uuid4()
    workspace_b = uuid.uuid4()
    deck_a = uuid.uuid4()
    deck_b = uuid.uuid4()
    page_a = uuid.uuid4()
    page_b = uuid.uuid4()
    fact_a = uuid.uuid4()
    fact_b = uuid.uuid4()

    with psycopg.connect(**owner_kwargs) as owner:
        for user_id, label in ((user_a, "rls-a"), (user_b, "rls-b")):
            owner.execute(
                "INSERT INTO users (id, email, display_name) VALUES (%s, %s, %s)",
                (user_id, f"{label}-{uuid.uuid4().hex[:8]}@example.com", label),
            )
        for workspace_id, user_id, label in (
            (workspace_a, user_a, "RLS A"),
            (workspace_b, user_b, "RLS B"),
        ):
            owner.execute(
                "INSERT INTO workspaces (id, owner_id, name) VALUES (%s, %s, %s)",
                (workspace_id, user_id, label),
            )
            owner.execute(
                "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (%s, %s, 'owner')",
                (workspace_id, user_id),
            )
        for deck_id, workspace_id in ((deck_a, workspace_a), (deck_b, workspace_b)):
            owner.execute(
                "INSERT INTO decks (id, workspace_id, title) VALUES (%s, %s, 'RLS deck')",
                (deck_id, workspace_id),
            )
        for page_id, deck_id, workspace_id in (
            (page_a, deck_a, workspace_a),
            (page_b, deck_b, workspace_b),
        ):
            owner.execute(
                "INSERT INTO pages (id, deck_id, workspace_id, title) VALUES (%s, %s, %s, 'RLS page')",
                (page_id, deck_id, workspace_id),
            )
        for fact_id, user_id, workspace_id, label in (
            (fact_a, user_a, workspace_a, "rls-fact-a"),
            (fact_b, user_b, workspace_b, "rls-fact-b"),
        ):
            owner.execute(
                """
                INSERT INTO memory_facts
                  (id, user_id, workspace_id, scope, category, content, content_hash,
                   evidence_refs, locked, status)
                VALUES (%s, %s, %s, 'workspace', 'workspace_knowledge', %s, %s,
                        '[]'::jsonb, false, 'active')
                """,
                (fact_id, user_id, workspace_id, label, f"hash-{fact_id}"),
            )
        owner.commit()

    try:
        with psycopg.connect(**app_kwargs) as app_conn:
            app_conn.execute("SELECT set_config('app.user_id', %s, true)", (str(user_a),))
            visible = {row[0] for row in app_conn.execute("SELECT id FROM pages").fetchall()}
            assert page_a in visible
            assert page_b not in visible

            visible_facts = {
                row[0] for row in app_conn.execute("SELECT id FROM memory_facts").fetchall()
            }
            assert fact_a in visible_facts
            assert fact_b not in visible_facts

            updated = app_conn.execute(
                "UPDATE pages SET title = 'tampered' WHERE id = %s", (page_b,)
            )
            assert updated.rowcount == 0
            updated_fact = app_conn.execute(
                "UPDATE memory_facts SET content = 'tampered' WHERE id = %s", (fact_b,)
            )
            assert updated_fact.rowcount == 0

            app_conn.rollback()

            app_conn.execute("SELECT set_config('app.user_id', %s, true)", (str(user_b),))
            visible_b = {row[0] for row in app_conn.execute("SELECT id FROM pages").fetchall()}
            assert page_b in visible_b
            assert page_a not in visible_b
            visible_facts_b = {
                row[0] for row in app_conn.execute("SELECT id FROM memory_facts").fetchall()
            }
            assert fact_b in visible_facts_b
            assert fact_a not in visible_facts_b
            app_conn.rollback()
    finally:
        with psycopg.connect(**owner_kwargs) as owner:
            owner.execute(
                "DELETE FROM memory_facts WHERE id = ANY(%s)", ([fact_a, fact_b],)
            )
            owner.execute(
                "DELETE FROM workspaces WHERE id = ANY(%s)", ([workspace_a, workspace_b],)
            )
            owner.execute("DELETE FROM users WHERE id = ANY(%s)", ([user_a, user_b],))
            owner.commit()
