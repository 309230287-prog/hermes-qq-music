"""独立运行 qq-music 的 API（不经 gateway）。

用途：
  * gateway 未重启、dashboard 路由还没挂载时，先让前端能用
  * 调试后端接口

启动：runner/.venv/Scripts/python.exe server.py --port 8899
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from dashboard.plugin_api import router  # noqa: E402

app = FastAPI(title="qq-music standalone")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router, prefix="/api/plugins/qq-music")


@app.get("/health")
async def root_health():
    return {"ok": True, "service": "qq-music-standalone"}


if __name__ == "__main__":
    import uvicorn

    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8899)
    ap.add_argument("--host", default="127.0.0.1")
    args = ap.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
