from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import (
    get_db,
    set_api_token_lookup,
    set_auth_lookup_token,
    set_current_user,
)
from app.core.errors import NotFound, Unauthenticated
from app.core.security import hash_token
from app.models import ApiToken, Session, User, Workspace, WorkspaceMember


async def _load_session_user(db: AsyncSession, token: str, request: Request) -> User | None:
    digest = hash_token(token)
    await set_auth_lookup_token(db, digest.hex())
    session = await db.scalar(select(Session).where(Session.token_hash == digest))
    if session is None:
        return None
    if session.revoked_at is not None:
        return None
    if session.expires_at <= datetime.now(UTC):
        return None
    # users_self only exposes the row matching app.user_id, so set the GUC from
    # the validated session before reading the profile.
    await set_current_user(db, session.user_id)
    user = await db.scalar(select(User).where(User.id == session.user_id))
    if user is None or user.status != "active" or user.deleted_at is not None:
        return None
    session.last_seen_at = datetime.now(UTC)
    return user


async def _load_api_token_user(db: AsyncSession, token: str) -> User | None:
    digest = hash_token(token)
    await set_api_token_lookup(db, digest.hex())
    api_token = await db.scalar(select(ApiToken).where(ApiToken.token_hash == digest))
    if api_token is None or api_token.revoked_at is not None:
        return None
    if api_token.expires_at is not None and api_token.expires_at <= datetime.now(UTC):
        return None
    await set_current_user(db, api_token.user_id)
    user = await db.scalar(select(User).where(User.id == api_token.user_id))
    if user is None or user.status != "active" or user.deleted_at is not None:
        return None
    api_token.last_used_at = datetime.now(UTC)
    return user


async def get_current_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    sid = request.cookies.get(settings.session_cookie_name)
    if sid:
        user = await _load_session_user(db, sid, request)
        if user is not None:
            return user

    authorization = request.headers.get("Authorization", "")
    if authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            user = await _load_api_token_user(db, token)
            if user is not None:
                return user

    raise Unauthenticated("未登录或会话已过期")


async def require_workspace(db: AsyncSession, user: User, workspace_id: uuid.UUID) -> Workspace:
    member = await db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user.id,
        )
    )
    workspace = await db.scalar(
        select(Workspace).where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
    )
    if member is None or workspace is None:
        raise NotFound("工作区不存在或无权访问", code="workspace_not_found")
    return workspace
