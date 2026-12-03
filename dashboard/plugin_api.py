"""QQ 音乐后端 —— Hermes 桌面插件的本地 API。

所有路由挂在 /api/plugins/qq-music/ 下。真正的 QQ 音乐调用委托给
runner/api.py（跑在插件自带的独立 venv 里），这样：
  * 不污染 gateway 的 Python 环境（pydantic 版本冲突已知坑）
  * 子进程用 -E 启动，隔离 PYTHONPATH

契约：任何路由都不抛异常，失败一律折叠成 {"ok": false, "error": "..."}。
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path

from fastapi import APIRouter, Request

router = APIRouter()

PLUGIN_DIR = Path(__file__).resolve().parent.parent
RUNNER_PY = PLUGIN_DIR / "runner" / ".venv" / "Scripts" / "python.exe"
API_PY = PLUGIN_DIR / "runner" / "api.py"
DATA_DIR = PLUGIN_DIR / "data"
CRED_PATH = DATA_DIR / "credential.json"

# 简单内存缓存：搜索/歌词短期复用，减少子进程启动
_cache: dict[str, tuple[float, dict]] = {}
CACHE_TTL = {"search": 120, "lyric": 600, "playlists": 30, "recommend": 300}


def _min_env() -> dict:
    """子进程最小环境：绝不带 PYTHONPATH，避免污染独立 venv。"""
    keep = ("PATH", "SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "WINDIR")
    env = {k: os.environ[k] for k in keep if k in os.environ}
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    return env


async def call_runner(cmd: str, *args, timeout: float = 25.0) -> dict:
    """调用独立 venv 里的 runner，返回 {"ok":..., "data"/"error":...}。"""
    if not RUNNER_PY.exists():
        return {"ok": False, "error": f"runner 环境缺失：{RUNNER_PY}"}

    key = None
    ttl = CACHE_TTL.get(cmd)
    if ttl:
        key = cmd + "\x00" + "\x00".join(str(a) for a in args)
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]

    try:
        proc = await asyncio.create_subprocess_exec(
            str(RUNNER_PY), "-E", "-X", "utf8", str(API_PY), cmd, *[str(a) for a in args],
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=_min_env(),
        )
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        return {"ok": False, "error": f"调用超时（{timeout}s）"}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}

    text = (out or b"").decode("utf-8", errors="replace").strip()
    if not text:
        detail = (err or b"").decode("utf-8", errors="replace").strip()[:400]
        return {"ok": False, "error": f"runner 无输出：{detail}"}

    # 取最后一行合法 JSON（防御 runner 打印了日志）
    payload = None
    for line in reversed(text.splitlines()):
        line = line.strip()
        if line.startswith("{"):
            try:
                payload = json.loads(line)
                break
            except Exception:
                continue
    if payload is None:
        return {"ok": False, "error": f"无法解析输出：{text[:300]}"}

    if key and payload.get("ok"):
        _cache[key] = (time.time(), payload)
    return payload


# ---------------------------------------------------------------- 路由 ------
@router.get("/health")
async def health():
    cred = {"logged_in": False}
    if CRED_PATH.exists():
        try:
            d = json.loads(CRED_PATH.read_text(encoding="utf-8"))
            cred = {"logged_in": bool(d.get("musicid") or d.get("musickey")), "musicid": d.get("musicid")}
        except Exception:
            pass
    return {
        "ok": True,
        "data": {
            "runner": RUNNER_PY.exists(),
            "credential": cred,
            "plugin_dir": str(PLUGIN_DIR),
        },
    }


@router.get("/search")
async def search_get(q: str = "", type: str = "song", page: int = 1, num: int = 20):
    if not q.strip():
        return {"ok": False, "error": "q 不能为空"}
    return await call_runner("search", q.strip(), type, page, num)


@router.post("/search")
async def search_post(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    q = str(body.get("q") or body.get("keyword") or "").strip()
    if not q:
        return {"ok": False, "error": "q 不能为空"}
    return await call_runner(
        "search", q,
        str(body.get("type") or "song"),
        int(body.get("page") or 1),
        int(body.get("num") or 20),
    )


@router.get("/url")
async def get_url(mid: str = "", quality: str = "320"):
    if not mid:
        return {"ok": False, "error": "mid 不能为空"}
    return await call_runner("url", mid, quality)


@router.get("/lyric")
async def get_lyric(mid: str = ""):
    if not mid:
        return {"ok": False, "error": "mid 不能为空"}
    return await call_runner("lyric", mid)


@router.get("/detail")
async def get_detail(mid: str = ""):
    if not mid:
        return {"ok": False, "error": "mid 不能为空"}
    return await call_runner("detail", mid)


@router.get("/playlists")
async def playlists():
    return await call_runner("playlists")


@router.post("/like")
async def like(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    sid = body.get("id")
    if sid is None:
        return {"ok": False, "error": "id 不能为空"}
    return await call_runner("like", int(sid), int(body.get("type") or 1))


@router.post("/unlike")
async def unlike(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    sid = body.get("id")
    if sid is None:
        return {"ok": False, "error": "id 不能为空"}
    return await call_runner("unlike", int(sid), int(body.get("type") or 1))


@router.get("/singer")
async def singer(mid: str = ""):
    if not mid:
        return {"ok": False, "error": "mid 不能为空"}
    return await call_runner("singer", mid)


@router.get("/fav")
async def fav(page: int = 1, num: int = 50):
    return await call_runner("fav", page, num)


@router.get("/recent")
async def recent():
    return await call_runner("recent")


@router.post("/recent/add")
async def recent_add(request: Request):
    try:
        body = await request.json()
    except Exception:
        return {"ok": False, "error": "bad json"}
    return await call_runner("recent_add", json.dumps(body, ensure_ascii=False))


@router.get("/playlist")
async def playlist(dissid: str = "", dirid: int = 0, num: int = 500):
    if not dissid:
        return {"ok": False, "error": "dissid 不能为空"}
    return await call_runner("playlist", dissid, dirid, num)


@router.get("/recommend")
async def recommend():
    return await call_runner("recommend")


@router.get("/account")
async def account():
    if not CRED_PATH.exists():
        return {"ok": True, "data": {"logged_in": False}}
    try:
        d = json.loads(CRED_PATH.read_text(encoding="utf-8"))
        return {"ok": True, "data": {
            "logged_in": bool(d.get("musicid") or d.get("musickey")),
            "musicid": d.get("musicid"),
            "login_type": d.get("login_type"),
        }}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}


@router.post("/qr/create")
async def qr_create(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    lt = str(body.get("type") or "wx")
    return await call_runner("qr_create", lt, timeout=30)


@router.get("/qr/poll")
async def qr_poll(id: str = "", type: str = "wx"):
    if not id:
        return {"ok": False, "error": "id 不能为空"}
    return await call_runner("qr_poll", id, type, timeout=30)


@router.post("/logout")
async def logout():
    r = await call_runner("logout")
    _cache.clear()
    return r


@router.get("/vip")
async def vip():
    return await call_runner("vip")
