from __future__ import annotations

from fastapi import APIRouter

from app.core.readiness import collect_components, summarize
from app.schemas import CapabilitiesOut, CapabilityOut

router = APIRouter(prefix="/capabilities", tags=["capabilities"])

DETAILS = {
    "database": "PostgreSQL 16 + RLS",
    "vector": "pgvector 向量检索",
    "redis": "队列、缓存与限流",
    "storage": "对象存储适配层",
    "llm": "OpenAI 兼容模型网关",
    "embedding": "文本嵌入",
    "search": "学术/网页/专利检索",
    "sandbox": "仿真沙箱（依赖 Docker/WSL）",
}


@router.get("", response_model=CapabilitiesOut)
async def capabilities() -> CapabilitiesOut:
    components = await collect_components()
    return CapabilitiesOut(
        items=[
            CapabilityOut(name=name, status=status, detail=DETAILS.get(name, ""))
            for name, status in components.items()
        ]
    )


@router.get("/status")
async def capabilities_status() -> dict[str, str]:
    components = await collect_components()
    return {"status": summarize(components), **components}
