from fastapi import APIRouter

router = APIRouter(prefix="/api/v1", tags=["root"])


@router.get("")
async def api_root() -> dict[str, str]:
    return {"name": "knowledge-platform", "version": "v1", "docs": "/api/v1/docs"}
