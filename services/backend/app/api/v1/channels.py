from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.errors import NotFound
from app.deps import get_current_user, require_workspace
from app.models import ChannelBinding, User
from app.schemas import (
    ChannelBindingCreateIn,
    ChannelBindingOut,
    ChannelOut,
    ChannelScopes,
)

router = APIRouter(tags=["channels"])

SUPPORTED_CHANNELS: dict[str, str] = {
    "feishu": "飞书",
    "wecom": "企业微信",
    "telegram": "Telegram",
    "discord": "Discord",
    "slack": "Slack",
    "qq_official": "QQ 开放平台",
}

DEFAULT_SCOPES = ChannelScopes()


@router.get("/channels", response_model=list[ChannelOut])
async def list_channels(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChannelOut]:
    counts = dict(
        (
            await db.execute(
                select(ChannelBinding.channel, func.count())
                .where(ChannelBinding.user_id == user.id)
                .group_by(ChannelBinding.channel)
            )
        ).all()
    )
    return [
        ChannelOut(
            channel=channel,
            display_name=display_name,
            available=True,
            configured=False,
            scopes_schema=DEFAULT_SCOPES,
            binding_count=int(counts.get(channel, 0)),
        )
        for channel, display_name in SUPPORTED_CHANNELS.items()
    ]


@router.get("/channels/{channel}/bindings", response_model=list[ChannelBindingOut])
async def list_bindings(
    channel: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChannelBindingOut]:
    if channel not in SUPPORTED_CHANNELS:
        raise NotFound("渠道不存在", code="channel_not_found")
    rows = (
        await db.scalars(
            select(ChannelBinding).where(
                ChannelBinding.user_id == user.id, ChannelBinding.channel == channel
            )
        )
    ).all()
    return [ChannelBindingOut.model_validate(row) for row in rows]


@router.post(
    "/channels/{channel}/bindings",
    response_model=ChannelBindingOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_binding(
    channel: str,
    payload: ChannelBindingCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChannelBindingOut:
    if channel not in SUPPORTED_CHANNELS:
        raise NotFound("渠道不存在", code="channel_not_found")
    if payload.default_workspace_id is not None:
        await require_workspace(db, user, payload.default_workspace_id)

    binding = ChannelBinding(
        user_id=user.id,
        channel=channel,
        external_user_id=payload.external_user_id,
        external_chat_id=payload.external_chat_id,
        default_workspace_id=payload.default_workspace_id,
        scopes=payload.scopes.model_dump(),
        credentials_ref=payload.credentials_ref,
    )
    db.add(binding)
    await db.commit()
    return ChannelBindingOut.model_validate(binding)
