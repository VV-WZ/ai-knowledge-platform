from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import (
    auth,
    capabilities,
    channels,
    datasets,
    deck_templates,
    decks,
    jobs,
    knowledge,
    memory,
    mindmaps,
    notebooks,
    pages,
    research,
    simulations,
    sources,
    uploads,
    users,
    workspaces,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(workspaces.router)
api_router.include_router(uploads.router)
api_router.include_router(sources.router)
api_router.include_router(jobs.router)
api_router.include_router(decks.router)
api_router.include_router(pages.router)
api_router.include_router(mindmaps.router)
api_router.include_router(notebooks.router)
api_router.include_router(memory.router)
api_router.include_router(knowledge.router)
api_router.include_router(research.router)
api_router.include_router(datasets.router)
api_router.include_router(datasets.admin_router)
api_router.include_router(channels.router)
api_router.include_router(simulations.router)
api_router.include_router(deck_templates.router)
api_router.include_router(capabilities.router)

__all__ = ["api_router"]
