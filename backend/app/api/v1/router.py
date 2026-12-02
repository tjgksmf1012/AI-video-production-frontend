from fastapi import APIRouter

from app.api.v1 import admin, auth, dashboard, jobs, publications, requests, triggers, uploads

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(uploads.router)
api_router.include_router(requests.router)
api_router.include_router(triggers.router)
api_router.include_router(jobs.router)
api_router.include_router(publications.router)
api_router.include_router(admin.router)
