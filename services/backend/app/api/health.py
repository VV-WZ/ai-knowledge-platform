from __future__ import annotations

from fastapi import APIRouter

from app.core.config import settings
from app.core.readiness import collect_components, summarize
from app.schemas import HealthOut, ReadyOut

router = APIRouter(tags=["health"])


@router.get("/healthz", response_model=HealthOut)
async def healthz() -> HealthOut:
    return HealthOut(status="ok", version=settings.app_version)


@router.get("/readyz", response_model=ReadyOut)
async def readyz() -> ReadyOut:
    components = await collect_components()
    return ReadyOut(
        status=summarize(components),
        components=components,
        version=settings.app_version,
    )
