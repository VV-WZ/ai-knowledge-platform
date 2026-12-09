from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.errors import CapabilityUnavailable, NotFound
from app.deps import get_current_user, require_workspace
from app.models import Job, SimulationEngineCapability, SimulationRun, User
from app.schemas import (
    FeasibilityIn,
    FeasibilityOut,
    SimulationCapabilityOut,
    SimulationCreateIn,
    SimulationRunOut,
)

router = APIRouter(tags=["simulations"])


async def _capability(db: AsyncSession, engine: str) -> SimulationEngineCapability:
    capability = await db.scalar(
        select(SimulationEngineCapability).where(SimulationEngineCapability.engine == engine)
    )
    if capability is None:
        raise NotFound("仿真引擎不存在", code="engine_not_found")
    return capability


@router.get("/simulation-engine-capabilities", response_model=list[SimulationCapabilityOut])
async def list_engine_capabilities(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[SimulationCapabilityOut]:
    rows = (
        await db.scalars(
            select(SimulationEngineCapability).order_by(SimulationEngineCapability.engine)
        )
    ).all()
    return [SimulationCapabilityOut.model_validate(row) for row in rows]


@router.post(
    "/workspaces/{workspace_id}/simulations/feasibility",
    response_model=FeasibilityOut,
)
async def feasibility(
    workspace_id: uuid.UUID,
    payload: FeasibilityIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FeasibilityOut:
    await require_workspace(db, user, workspace_id)
    capability = await _capability(db, payload.engine)
    reasons: list[str] = []
    if not capability.available:
        reasons.append(capability.notes or "engine_unavailable")
    if not settings.sandbox_enabled:
        reasons.append("sandbox_disabled")
    return FeasibilityOut(
        engine=capability.engine,
        feasible=capability.available and settings.sandbox_enabled,
        available=capability.available,
        reasons=reasons,
        requirements=capability.requirements,
        limits=payload.limits,
    )


@router.post(
    "/workspaces/{workspace_id}/simulations",
    response_model=SimulationRunOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_simulation(
    workspace_id: uuid.UUID,
    payload: SimulationCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SimulationRunOut:
    await require_workspace(db, user, workspace_id)
    capability = await _capability(db, payload.engine)
    if not capability.available or not settings.sandbox_enabled:
        reasons = [capability.notes or "engine_unavailable"]
        if not settings.sandbox_enabled:
            reasons.append("sandbox_disabled")
        raise CapabilityUnavailable(
            "sandbox",
            "当前环境未就绪，不能执行仿真；请安装并验证 Docker/WSL 后重试",
            details={"engine": capability.engine, "reasons": reasons},
        )

    run = SimulationRun(
        workspace_id=workspace_id,
        source_id=payload.source_id,
        title=payload.title,
        engine=payload.engine,
        status="queued",
        config=payload.config,
        limits=payload.limits,
    )
    db.add(run)
    await db.flush()
    job = Job(
        user_id=user.id,
        workspace_id=workspace_id,
        type="run_simulation",
        status="queued",
        payload={"run_id": str(run.id)},
        scheduled_at=datetime.now(UTC),
    )
    db.add(job)
    run.job_id = job.id
    await db.commit()
    return SimulationRunOut.model_validate(run)
