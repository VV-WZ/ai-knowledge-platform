from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db, set_auth_lookup_email, set_current_user
from app.core.errors import AppError, Conflict, Unauthenticated
from app.core.security import (
    hash_password,
    hash_token,
    new_api_token,
    new_session_token,
    validate_password_strength,
    verify_password,
)
from app.deps import get_current_user
from app.models import ApiToken, Session, User
from app.schemas import (
    AuthOut,
    LoginIn,
    RegisterIn,
    SessionOut,
    TokenCreatedOut,
    TokenCreateIn,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _cookie_settings() -> dict[str, object]:
    return {
        "key": settings.session_cookie_name,
        "httponly": True,
        "secure": settings.session_cookie_secure,
        "samesite": "lax",
        "path": "/",
        "max_age": settings.session_ttl_days * 24 * 3600,
    }


def _client_ip(request: Request) -> str | None:
    host = request.client.host if request.client else None
    if not host:
        return None
    try:
        return str(ip_address(host))
    except ValueError:
        return None


async def _create_session(db: AsyncSession, user: User, request: Request) -> tuple[str, datetime]:
    token = new_session_token()
    expires_at = datetime.now(UTC) + timedelta(days=settings.session_ttl_days)
    # Set the RLS GUC before adding the session row so an autoflush of the
    # INSERT passes sessions_self's WITH CHECK.
    await set_current_user(db, user.id)
    db.add(
        Session(
            user_id=user.id,
            token_hash=hash_token(token),
            user_agent=request.headers.get("user-agent"),
            ip=_client_ip(request),
            expires_at=expires_at,
            last_seen_at=datetime.now(UTC),
        )
    )
    return token, expires_at


@router.post("/register", response_model=AuthOut, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthOut:
    try:
        validate_password_strength(payload.password)
    except ValueError as exc:
        raise AppError(str(exc), code="weak_password", status_code=422) from exc

    await set_auth_lookup_email(db, str(payload.email))
    existing = await db.scalar(select(User).where(User.email == str(payload.email)))
    if existing is not None:
        raise Conflict("邮箱已被注册", code="already_exists")

    user = User(
        email=str(payload.email),
        password_hash=hash_password(payload.password),
        display_name=payload.display_name,
    )
    db.add(user)
    await db.flush()

    token, expires_at = await _create_session(db, user, request)
    await db.commit()
    response.set_cookie(value=token, **_cookie_settings())
    return AuthOut(user=UserOut.model_validate(user), session=SessionOut(expires_at=expires_at))


@router.post("/login", response_model=AuthOut)
async def login(
    payload: LoginIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthOut:
    await set_auth_lookup_email(db, str(payload.email))
    user = await db.scalar(select(User).where(User.email == str(payload.email)))
    if (
        user is None
        or user.password_hash is None
        or not verify_password(payload.password, user.password_hash)
    ):
        raise Unauthenticated("邮箱或密码错误")
    if user.status != "active" or user.deleted_at is not None:
        raise Unauthenticated("账号已停用")

    user.last_login_at = datetime.now(UTC)
    token, expires_at = await _create_session(db, user, request)
    await db.commit()
    response.set_cookie(value=token, **_cookie_settings())
    return AuthOut(user=UserOut.model_validate(user), session=SessionOut(expires_at=expires_at))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request, response: Response, db: AsyncSession = Depends(get_db)
) -> Response:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        digest = hash_token(token)
        from app.core.db import set_auth_lookup_token

        await set_auth_lookup_token(db, digest.hex())
        await db.execute(delete(Session).where(Session.token_hash == digest))
        await db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/tokens", response_model=list[TokenCreatedOut])
async def list_tokens(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[TokenCreatedOut]:
    rows = (
        await db.scalars(
            select(ApiToken).where(ApiToken.user_id == user.id).order_by(ApiToken.created_at.desc())
        )
    ).all()
    return [
        TokenCreatedOut(
            id=row.id,
            name=row.name,
            scopes=row.scopes,
            expires_at=row.expires_at,
            plaintext="",
        )
        for row in rows
    ]


@router.post("/tokens", response_model=TokenCreatedOut, status_code=status.HTTP_201_CREATED)
async def create_token(
    payload: TokenCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TokenCreatedOut:
    plaintext = new_api_token()
    token = ApiToken(
        user_id=user.id,
        name=payload.name,
        token_hash=hash_token(plaintext),
        scopes=payload.scopes,
        expires_at=payload.expires_at,
    )
    db.add(token)
    await db.commit()
    return TokenCreatedOut(
        id=token.id,
        name=token.name,
        scopes=token.scopes,
        expires_at=token.expires_at,
        plaintext=plaintext,
    )


@router.delete("/tokens/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_token(
    token_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await db.execute(delete(ApiToken).where(ApiToken.id == token_id, ApiToken.user_id == user.id))
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
