#!/usr/bin/env python
"""QQ 音乐命令行 JSON 接口 —— 供 Hermes 插件后端（plugin_api.py）子进程调用。

用法：
    python api.py <command> [args...]

所有命令输出单行 JSON：
    {"ok": true, "data": ...}   或   {"ok": false, "error": "..."}
"""
from __future__ import annotations

import os

# 关键：Hermes gateway 会注入 PYTHONPATH 指向它自己的 site-packages，
# 那套 pydantic/依赖与本 runner 的独立 venv 冲突，必须先清掉。
os.environ.pop("PYTHONPATH", None)
os.environ.pop("PYTHONHOME", None)

import asyncio
import json
import sys
from pathlib import Path

# stdout 强制 UTF-8（Windows 默认 GBK 会把中文打成问号）
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

PLUGIN_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = PLUGIN_DIR / "data"
CRED_PATH = DATA_DIR / "credential.json"


# ---------------------------------------------------------------- credential --
def load_cred():
    from qqmusic_api import Credential
    if CRED_PATH.exists():
        try:
            return Credential(**json.loads(CRED_PATH.read_text(encoding="utf-8")))
        except Exception:
            return None
    return None


RECENT_PATH = DATA_DIR / "recent.json"


def _load_recent() -> list:
    if RECENT_PATH.exists():
        try:
            return json.loads(RECENT_PATH.read_text(encoding="utf-8"))
        except Exception:
            return []
    return []


def _push_recent(row: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    lst = [x for x in _load_recent() if x.get("mid") != row.get("mid")]
    keep = ("id", "mid", "name", "singer", "album", "interval", "cover", "type")
    item = {k: row.get(k) for k in keep}
    if item.get("type") is None:
        item["type"] = 1
    lst.insert(0, item)
    RECENT_PATH.write_text(json.dumps(lst[:60], ensure_ascii=False, indent=1), encoding="utf-8")


def save_cred(cred) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    fields = getattr(cred, "model_fields", {}) or {}
    payload = {}
    for k in fields:
        v = getattr(cred, k, None)
        payload[k] = v
    CRED_PATH.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    try:
        os.chmod(CRED_PATH, 0o600)
    except Exception:
        pass


def dump_cred(cred) -> dict:
    """凭证的安全表示（不含敏感值）。"""
    if cred is None:
        return {"logged_in": False}
    return {
        "logged_in": bool(getattr(cred, "musicid", None) or getattr(cred, "musickey", None)),
        "musicid": getattr(cred, "musicid", None),
        "login_type": getattr(cred, "login_type", None),
        "expired_at": getattr(cred, "expired_at", None),
    }


# --------------------------------------------------------------------- 格式化 --
def _singer(singers) -> str:
    try:
        return " / ".join(s.name for s in singers if getattr(s, "name", None))
    except Exception:
        return ""


def _cover(obj) -> str:
    for attr in ("cover_url", "cover", "pic"):
        v = getattr(obj, attr, None)
        if isinstance(v, str) and v:
            return v
    try:
        album = getattr(obj, "album", None)
        for attr in ("cover_url", "cover", "pic"):
            v = getattr(album, attr, None)
            if isinstance(v, str) and v:
                return v
        # QQ 音乐封面规则：T002R300x300M000{album_mid}.jpg
        amid = getattr(album, "mid", None) or getattr(obj, "album_mid", None)
        if amid:
            return f"https://y.qq.com/music/photo_new/T002R300x300M000{amid}.jpg"
    except Exception:
        pass
    return ""


def song_row(it) -> dict:
    return {
        "mid": getattr(it, "mid", None),
        "id": getattr(it, "id", None),
        "type": getattr(it, "type", 0) or 0,
        "name": getattr(it, "name", None) or getattr(it, "title", None),
        "title": getattr(it, "title", None),
        "singer": _singer(getattr(it, "singer", []) or []),
        "album": getattr(getattr(it, "album", None), "name", None),
        "album_mid": getattr(getattr(it, "album", None), "mid", None),
        "interval": getattr(it, "interval", None),
        "cover": _cover(it),
    }


def songlist_row(it) -> dict:
    return {
        "dissid": getattr(it, "dissid", None) or getattr(it, "id", None),
        "dirid": getattr(it, "dirid", None),
        "name": getattr(it, "dissname", None) or getattr(it, "name", None) or getattr(it, "title", None),
        "cover": _cover(it),
        "song_count": getattr(it, "song_count", None) or getattr(it, "songnum", None),
        "creator": getattr(getattr(it, "creator", None), "name", None) or getattr(it, "nick", None),
        "listen_count": getattr(it, "listen_count", None) or getattr(it, "listennum", None),
    }


def qr_png_data_url(qr) -> str | None:
    """把 QR.data 转成 data:image/png;base64,... """
    import base64
    raw = getattr(qr, "data", None)
    if raw is None:
        return None
    if isinstance(raw, str):
        # 库可能已给出 data URL
        if raw.startswith("data:"):
            return raw
        try:
            raw = base64.b64decode(raw)
        except Exception:
            return None
    mime = getattr(qr, "mimetype", None) or "image/png"
    return f"data:{mime};base64," + base64.b64encode(raw).decode()


# ------------------------------------------------------------------- 主逻辑 --
async def run(cmd: str, args: list[str]):
    from qqmusic_api import Client
    from qqmusic_api.modules.song import SongFileInfo, SongFileType

    cred = load_cred()
    async with Client(credential=cred) as c:
        # ---------- 搜索 ----------
        if cmd == "search":
            kw = args[0]
            typ = args[1] if len(args) > 1 else "song"      # song | songlist | singer
            page = int(args[2]) if len(args) > 2 else 1
            num = int(args[3]) if len(args) > 3 else 20
            if typ == "songlist":
                r = await c.search.search_by_type(kw, search_type=2, num=num, page=page)
            elif typ == "singer":
                r = await c.search.search_by_type(kw, search_type=1, num=num, page=page)
            else:
                r = await c.search.general_search(kw, page=page, num=num)

            out = {"type": typ, "page": page}
            body = getattr(r, "song", None) or getattr(r, "songlist", None) or getattr(r, "singer", None)
            if typ == "songlist":
                items = getattr(body, "items", None) or getattr(getattr(r, "songlist", None), "items", [])
                out["songlists"] = [songlist_row(x) for x in (items or [])]
                out["total"] = getattr(body, "total_num", None)
            elif typ == "singer":
                items = getattr(getattr(r, "singer", None), "items", [])
                out["singers"] = [{
                    "mid": getattr(x, "mid", None), "name": getattr(x, "name", None),
                    "cover": _cover(x),
                } for x in (items or [])]
                out["total"] = getattr(getattr(r, "singer", None), "total_num", None)
            else:
                items = getattr(body, "items", [])
                out["songs"] = [song_row(x) for x in (items or [])]
                out["total"] = getattr(body, "total_num", None)
            return out

        # ---------- 播放地址 ----------
        if cmd == "url":
            mid = args[0]
            quality = (args[1] if len(args) > 1 else "master").lower()
            # 与 QQ 音乐客户端的音质档位对齐
            qmap = {
                "128": SongFileType.MP3_128,        # 标准
                "320": SongFileType.MP3_320,        # 高品质
                "ogg": SongFileType.OGG_320,
                "flac": SongFileType.FLAC,          # 无损 / Hi-Res
                "master": SongFileType.MASTER,      # 臻品母带
                "atmos": SongFileType.ATMOS_2,      # 臻品全景声
                "atmos51": SongFileType.ATMOS_51,   # 杜比全景声 5.1
                "atmos71": SongFileType.ATMOS_71,   # 杜比全景声 7.1
                "m4a": SongFileType.ACC_192,
            }
            # 降级链：某档位没有版权/会员时不至于直接放不了
            chain_map = {
                "master": ["master", "flac", "320", "128"],
                "atmos": ["atmos", "atmos51", "atmos71", "master", "flac", "320", "128"],
                "atmos51": ["atmos51", "atmos71", "atmos", "master", "flac", "320", "128"],
                "atmos71": ["atmos71", "atmos51", "atmos", "master", "flac", "320", "128"],
                "flac": ["flac", "320", "128"],
                "ogg": ["ogg", "320", "128"],
                "320": ["320", "128"],
                "128": ["128"],
            }
            chain = chain_map.get(quality, [quality, "320", "128"])
            tried = []
            final = None
            for q in chain:
                ftype = qmap.get(q)
                if ftype is None:
                    continue
                r = await c.song.get_song_urls([SongFileInfo(mid=mid, file_type=ftype)])
                rows = []
                data = getattr(r, "data", None) or getattr(r, "urls", None) or r
                CDN = "https://ws.stream.qqmusic.qq.com/"
                for x in (data if isinstance(data, list) else []):
                    purl = getattr(x, "purl", None) or getattr(x, "url", None) or ""
                    vkey = getattr(x, "vkey", None) or ""
                    full = ""
                    if purl:
                        if purl.startswith("http"):
                            full = purl + vkey
                        else:
                            full = CDN + purl.lstrip("/") + vkey
                    rows.append({
                        "mid": getattr(x, "mid", None),
                        "filename": getattr(x, "filename", None),
                        "url": full or None,
                        "result": getattr(x, "result", None),
                    })
                ok_row = next((x for x in rows if x["url"]), None)
                tried.append({"quality": q, "code": (rows[0]["result"] if rows else None), "ok": bool(ok_row)})
                if ok_row:
                    final = {"quality": q, "url": ok_row["url"], "filename": ok_row["filename"]}
                    break
            if not final:
                return {"quality": quality, "playable": False, "tried": tried,
                        "code": tried[-1]["code"] if tried else None, "url": None}
            return {"requested": quality, "quality": final["quality"], "playable": True,
                    "url": final["url"], "filename": final["filename"], "tried": tried}

        # ---------- 收藏 / 取消收藏 ----------
        if cmd in ("like", "unlike"):
            if cred is None:
                return {"ok": False, "error": "需要先登录"}
            try:
                sid = int(args[0])
                stype = int(args[1]) if len(args) > 1 else 1
            except (IndexError, ValueError):
                return {"ok": False, "error": "参数应为 song_id [song_type]"}
            fn = c.songlist.like_song if cmd == "like" else c.songlist.unlike_song
            ok = await fn([(sid, stype)], credential=cred)
            return {"ok": bool(ok), "id": sid, "liked": cmd == "like"}

        # ---------- 歌手信息 ----------
        if cmd == "singer":
            if not args:
                return {"ok": False, "error": "缺 mid"}
            r = await c.singer.get_info(args[0])
            sg = getattr(r, "singer", None) or getattr(getattr(r, "base_info", None), "singer", None)
            if sg is None and getattr(r, "base_info", None) is not None:
                sg = getattr(r.base_info, "singer", None)
            return {
                "mid": args[0],
                "id": getattr(sg, "id", None),
                "name": getattr(sg, "name", None),
                "pic": getattr(sg, "singer_pic", None) or f"https://y.qq.com/music/photo_new/T001R300x300M000{args[0]}.jpg",
            }

        # ---------- 我喜欢的歌（收藏） ----------
        if cmd == "fav":
            page = int(args[0]) if args else 1
            num = int(args[1]) if len(args) > 1 else 50
            if cred is None or not getattr(cred, "encrypt_uin", None):
                return {"songs": [], "total": 0, "need_login": True}
            r = await c.user.get_fav_song(cred.encrypt_uin, page=page, num=num, credential=cred)
            songs = getattr(r, "songs", None) or []
            return {"songs": [song_row(x) for x in songs], "total": getattr(r, "total", None), "page": page}

        # ---------- 最近播放（本地记录） ----------
        if cmd == "recent":
            return {"songs": _load_recent()}

        if cmd == "recent_add":
            row = json.loads(args[0])
            _push_recent(row)
            return {"ok": True, "count": len(_load_recent())}

        # ---------- 歌词 ----------
        if cmd == "lyric":
            mid = args[0]
            r = await c.lyric.get_lyric(mid, qrc=False, trans=True)
            lyric = getattr(r, "lyric", None)
            trans = getattr(r, "trans", None)
            return {
                "lyric": getattr(lyric, "content", None) or getattr(lyric, "text", None) or str(lyric or ""),
                "trans": getattr(trans, "content", None) or getattr(trans, "text", None) or "",
            }

        # ---------- 歌曲详情 ----------
        if cmd == "detail":
            mid = args[0]
            r = await c.song.get_detail(mid)
            tracks = getattr(r, "tracks", None) or getattr(r, "songs", None) or []
            return {"songs": [song_row(x) for x in (tracks or [])]}

        # ---------- 我的歌单 ----------
        if cmd == "playlists":
            out = {"created": [], "fav": []}
            try:
                r = await c.user.get_created_songlist(int(cred.musicid), credential=cred)
                items = getattr(r, "playlists", None) or []
                out["created"] = [songlist_row(x) for x in items]
            except Exception as e:
                out["created_error"] = f"{type(e).__name__}: {e}"
            try:
                r2 = await c.user.get_fav_songlist(cred.encrypt_uin, page=1, num=50, credential=cred)
                items2 = getattr(r2, "items", None) or []
                out["fav"] = [songlist_row(x) for x in items2]
            except Exception as e:
                out["fav_error"] = f"{type(e).__name__}: {e}"
            return out

        # ---------- 歌单详情 ----------
        if cmd == "playlist":
            dissid = int(args[0])
            dirid = int(args[1]) if len(args) > 1 else 0
            num = int(args[2]) if len(args) > 2 else 500
            r = await c.songlist.get_detail(dissid, dirid=dirid, num=num, page=1)
            songs = getattr(r, "songs", None) or []
            return {
                "dissid": dissid,
                "dirid": dirid,
                "songs": [song_row(x) for x in songs],
                "total": getattr(r, "total", None),
            }

        # ---------- 每日推荐 ----------
        if cmd == "recommend":
            r = await c.recommend.get_recommend_songlist(page=1, num=20)
            items = getattr(r, "items", None) or []
            return {"songlists": [songlist_row(x) for x in items]}

        # ---------- 账号 ----------
        if cmd == "account":
            return dump_cred(cred)

        # ---------- 扫码登录 ----------
        if cmd == "qr_create":
            from qqmusic_api.models.login import QRLoginType
            lt = args[0].lower() if args else "wx"
            ltype = {"qq": QRLoginType.QQ, "wx": QRLoginType.WX, "mobile": QRLoginType.MOBILE}.get(lt, QRLoginType.QQ)
            qr = await c.login.get_qrcode(ltype)
            return {
                "identifier": getattr(qr, "identifier", None),
                "qr_type": getattr(qr, "qr_type", None),
                "image": qr_png_data_url(qr),
            }

        if cmd == "qr_poll":
            from qqmusic_api.models.login import QR, QRLoginType
            identifier = args[0]
            ltype_raw = args[1] if len(args) > 1 else "qq"
            from qqmusic_api.models.login import QRLoginType as T
            ltype = {"qq": T.QQ, "wx": T.WX, "mobile": T.MOBILE}.get(ltype_raw.lower(), T.QQ)
            qr = QR(data=b"", qr_type=ltype, mimetype="image/png", identifier=identifier)
            res = await c.login.check_qrcode(qr)
            event = getattr(res, "event", None)
            cred2 = getattr(res, "credential", None)
            if cred2 is not None:
                save_cred(cred2)
            return {"event": str(event) if event is not None else None, "logged_in": cred2 is not None}

        # ---------- 粘贴凭证登录 ----------
        if cmd == "login_cred":
            from qqmusic_api import Credential
            payload = json.loads(args[0])
            cred2 = Credential(**payload)
            # 校验：拿一次账号信息
            async with Client(credential=cred2) as c2:
                try:
                    r = await c2.user.get_vip_info(cred2)
                    vip = True
                except Exception:
                    vip = False
            save_cred(cred2)
            return {"logged_in": True, "vip_check": vip}

        if cmd == "logout":
            try:
                await c.login.logout()
            except Exception:
                pass
            if CRED_PATH.exists():
                CRED_PATH.unlink()
            return {"logged_in": False}

        # ---------- 会员信息 ----------
        if cmd == "vip":
            try:
                r = await c.user.get_vip_info(cred)
                return {"vip": str(r)[:400]}
            except Exception as e:
                return {"vip": None, "error": f"{type(e).__name__}: {e}"}

        raise ValueError(f"未知命令: {cmd}")


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "缺少命令"}))
        return
    cmd = sys.argv[1]
    args = sys.argv[2:]
    try:
        data = asyncio.run(run(cmd, args))
        print(json.dumps({"ok": True, "data": data}, ensure_ascii=False, default=str))
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
