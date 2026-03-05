from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from api.routes import ingestion, routing
import uvicorn
import os

app = FastAPI(
    title="Road Comfort API",
    description="Backend for collecting road sensor data and calculating comfort scores.",
    version="1.0.0"
)

# Configure CORS for mobile/web apps
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files
static_dir = os.path.join(os.path.dirname(__file__), "static")
if not os.path.exists(static_dir):
    os.makedirs(static_dir)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

# Include routes
app.include_router(ingestion.router, prefix="/api/v1", tags=["ingestion"])
app.include_router(routing.router, prefix="/api/v1", tags=["routing"])

@app.get("/health")
@app.get("/api/v1/health")
async def health_check():
    return {
        "status": "online",
        "service": "Road Comfort API",
        "version": "1.0.0",
        "db_status": ingestion.get_db_health()
    }

@app.get("/")
async def root():
    return {"message": "Road Comfort API is running", "dashboard": "/static/index.html"}

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8080)
