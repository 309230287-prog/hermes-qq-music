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
import subprocess
import sys
import time
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Request

router = APIRouter()

PLUGIN_DIR = Path(__file__).resolve().parent.parent
API_PY = PLUGIN_DIR / "runner" / "api.py"

# 选 runner 解释器：**实测**哪个能 import qqmusic_api 就用哪个。
#  · 独立 venv（手动部署/开发机）自包含，优先
#  · 否则用 Hermes 自己的 python（依赖由 plugin.yaml 的 python_dependencies 装进它的环境）
# 懒探测 + 缓存：不要在模块导入时跑子进程（会被插件加载超时影响）。
_venv_py = PLUGIN_DIR / "runner" / ".venv" / "Scripts" / "python.exe"
_runner_py: Path | None = None


def _can_import_qm(py: Path) -> bool:
    try:
        r = subprocess.run(
            [str(py), "-c", "import qqmusic_api"],
            capture_output=True, timeout=20, env=dict(os.environ),
        )
        return r.returncode == 0
    except Exception:
        return False


def runner_python() -> Path:
    """返回能 import qqmusic_api 的解释器（懒探测，只探一次）。"""
    global _runner_py
    if _runner_py is not None:
        return _runner_py
    cands: list[Path] = []
    if _venv_py.exists():
        cands.append(_venv_py)
    if sys.executable:
        cands.append(Path(sys.executable))
    for c in cands:
        if c.exists() and _can_import_qm(c):
            _runner_py = c
            break
    if _runner_py is None:
        _runner_py = cands[0] if cands else _venv_py
        logger.warning("qq-music: 没找到能 import qqmusic_api 的解释器，回退 %s", _runner_py)
    return _runner_py
DATA_DIR = PLUGIN_DIR / "data"
CRED_PATH = DATA_DIR / "credential.json"

# 简单内存缓存：搜索/歌词短期复用，减少子进程启动
_cache: dict[str, tuple[float, dict]] = {}
CACHE_TTL = {"search": 120, "lyric": 600, "playlists": 30, "recommend": 300}


def _min_env() -> dict:
    """子进程环境。

    · 用 Hermes 自己的 python（正常安装）→ 直接继承环境变量：它的 site-packages
      要靠 PYTHONPATH/PYTHONHOME 才找得到，剥掉会 ModuleNotFoundError。
    · 回退到独立 venv（手动部署）→ 必须剥掉 PYTHONPATH，否则 gateway 的包会顶掉 venv 的。
    """
    env = dict(os.environ)
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    if runner_python() != Path(sys.executable):
        # 用独立 venv 时必须隔离 gateway 注入的路径
        env.pop("PYTHONPATH", None)
        env.pop("PYTHONHOME", None)
    return env


async def call_runner(cmd: str, *args, timeout: float = 25.0) -> dict:
    """调用独立 venv 里的 runner，返回 {"ok":..., "data"/"error":...}。"""
    # 探测子进程是同步的（可能耗时数秒），放到线程里，别卡住整个 API 事件循环
    py = await asyncio.to_thread(runner_python)
    if not py.exists():
        return {"ok": False, "error": f"runner 环境缺失：{py}"}

    key = None
    ttl = CACHE_TTL.get(cmd)
    if ttl:
        key = cmd + "\x00" + "\x00".join(str(a) for a in args)
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]

    try:
        proc = await asyncio.create_subprocess_exec(
            str(py), "-X", "utf8", str(API_PY), cmd, *[str(a) for a in args],
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=_min_env(),
        )
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        # 只取消等待不会杀进程，必须显式终止，否则反复超时会堆积僵尸 python
        try:
            proc.kill()
            await asyncio.wait_for(proc.wait(), timeout=5)
        except Exception:
            pass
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


def _as_int(value, default: int) -> int:
    """把任意输入安全转 int —— 前端传 "abc"/None/[] 时不要 500。"""
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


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
    py = await asyncio.to_thread(runner_python)
    return {
        "ok": True,
        "data": {
            "runner": py.exists(),
            "python": str(py),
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
        _as_int(body.get("page"), 1),
        _as_int(body.get("num"), 20),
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
    sid_i = _as_int(sid, -1)
    if sid_i < 0:
        return {"ok": False, "error": f"id 不合法：{sid!r}"}
    return await call_runner("like", sid_i, _as_int(body.get("type"), 1))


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
    sid_i = _as_int(sid, -1)
    if sid_i < 0:
        return {"ok": False, "error": f"id 不合法：{sid!r}"}
    return await call_runner("unlike", sid_i, _as_int(body.get("type"), 1))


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
