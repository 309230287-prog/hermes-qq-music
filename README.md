# qq-music-plugin

Hermes Desktop 状态栏的 **QQ 音乐迷你播放器**。结构对齐已装的 `netease-cloud` 插件：
Python 后端提供接口，桌面插件负责 UI，两边通过 `/api/plugins/qq-music/*` 通信。

## 功能

| 功能 | 说明 |
|---|---|
| 搜索 | 歌曲 / 歌单，输入即搜（400ms 防抖） |
| 播放 | 支持标准(128) / 高品质(320) / 无损(FLAC) / **臻品母带(MASTER)** / 全景声(ATMOS) |
| 音质降级 | 母带无版权时自动降级 master→flac→320→128，不会直接放不了 |
| 歌词 | LRC 滚动歌词，随播放高亮当前行 |
| 收藏 | 读 QQ 音乐账号「我喜欢的音乐」（分页，可显示全部） |
| 最近播放 | 本地记录最近 60 首（`data/recent.json`，不联网） |
| 我的歌单 | 自建 + 收藏歌单 |
| 每日推荐 | `recommend.get_recommend_songlist` |
| 播放模式 | 顺序 / 列表循环 / 单曲循环 / 随机（状态栏按钮循环切换，记忆选择） |
| 登录 | **微信扫码**（默认）/ QQ 扫码，凭证存本地 |

## 架构（为什么值得这么设计）

```
qq-music-plugin/
├── __init__.py               # 插件加载入口（必须有，否则 "No __init__.py" 加载失败）
├── plugin.yaml               # 插件清单
├── dashboard/
│   ├── manifest.json         # 必需！声明 api: plugin_api.py
│   └── plugin_api.py         # FastAPI 路由 → 转发给 runner
├── desktop/
│   └── plugin.js             # Hermes 桌面插件（状态栏 UI，ESM + jsx()）
├── runner/
│   ├── api.py                # 真正的 QQ 音乐调用（命令行 JSON 接口）
│   └── .venv/                # 独立 Python 3.12 环境（qqmusic-api-python）
├── server.py                 # 独立运行模式（gateway 未重启时用）
└── data/
    ├── credential.json       # 登录凭证（musicid + musickey）
    └── recent.json           # 最近播放
```

**为什么 runner 用独立 venv + 子进程？**

`qqmusic-api-python` 依赖 `niquests`、`pydantic>=2.13` 等，直接装进 Hermes gateway 的环境
会与 `hermes-agent` 要求的版本冲突（实测：`--target` 装进来的 pydantic 2.14.4 顶掉了
gateway 要的 2.14.1，导致 gateway 起不来）。所以：

1. 独立 venv（`runner/.venv`，uv 建）
2. `plugin_api.py` 用 `asyncio.create_subprocess_exec` 调它
3. 启动参数 **`-E -X utf8`**：
   - `-E` 忽略 `PYTHON*` 环境变量 → 隔离 gateway 注入的 `PYTHONPATH`
   - `-X utf8` 强制 UTF-8 → 否则 Windows 下 stdout 走 GBK，中文全变问号

## 安装

插件目录用 **junction** 链接到 Hermes 加载点（改本仓库即生效）：

```powershell
# Python 后端（gateway 扫描）
New-Item -ItemType Junction `
  -Path "$env:LOCALAPPDATA\hermes\plugins\qq-music" `
  -Target "D:\Users\weis\Desktop\项目\qq-music-plugin"

# 桌面 UI
New-Item -ItemType Junction `
  -Path "$env:LOCALAPPDATA\hermes\desktop-plugins\qq-music" `
  -Target "D:\Users\weis\Desktop\项目\qq-music-plugin\desktop"
```

然后在 Hermes 里：
```bash
hermes plugins enable qq-music
```
再按 `Ctrl+K` → **Reload desktop plugins**。

首次使用需要初始化 runner 环境：
```bash
uv venv runner/.venv --python 3.12
uv pip install --python runner/.venv/Scripts/python.exe qqmusic-api-python fastapi uvicorn
```

## 两种运行模式

**A. 走 gateway（正式）**
`dashboard/plugin_api.py` 的路由挂在 `http://127.0.0.1:8642/api/plugins/qq-music/*`。
⚠️ **只有 gateway 启动时才会挂载 dashboard 路由**，`hermes plugins enable` 的热重载挂不上，
必须 `hermes gateway restart`。

**B. 独立服务（调试 / gateway 未重启）**
```bash
runner/.venv/Scripts/python.exe -E server.py --port 8899
```
前端 `rest()` 会自动回退到 8899。

## 接口清单

| 路由 | 说明 |
|---|---|
| GET `/health` | 健康检查 + 登录状态 |
| GET `/search?q=&type=&page=&num=` | type: song / songlist |
| GET `/url?mid=&quality=` | quality: 128/320/flac/master/atmos |
| GET `/lyric?mid=` | LRC |
| GET `/fav?page=&num=` | 我喜欢的歌 |
| GET `/recent` | 最近播放（本地） |
| POST `/recent/add` | 记录播放 |
| GET `/playlists` | 自建 + 收藏歌单 |
| GET `/playlist?dissid=` | 歌单详情 |
| GET `/recommend` | 每日推荐 |
| POST `/qr/create` `{type:"wx"}` | 登录二维码（base64） |
| GET `/qr/poll?id=&type=wx` | 扫码状态轮询 |
| POST `/logout` | 退出登录 |

## 已知坑（踩过的）

| 坑 | 现象 | 解法 |
|---|---|---|
| 缺 `__init__.py` | `Failed to load plugin: No __init__.py` | 必须放一个（内容可以只有空 `register(ctx)`） |
| 缺 `dashboard/manifest.json` | 路由 404，插件"启用"但没接口 | 必须有，声明 `"api": "plugin_api.py"` |
| 桌面插件放错目录 | 状态栏不出按钮 | 是 `AppData\Local\hermes\desktop-plugins\`，不是 `~\.hermes\` |
| `-E` 忽略编码变量 | 中文全变 `����` | 加 `-X utf8`，并在 runner 里 `sys.stdout.reconfigure(encoding="utf-8")` |
| gateway 热重载 | `enable` 后路由仍 404 | `hermes gateway restart`（会断开会话） |
| URL 缺域名 | `M800...mp3?` 无法播放 | 补 `https://ws.stream.qqmusic.qq.com/` |
| `purl` 不是 `url` | 取不到播放地址 | 返回字段是 `purl` + `vkey` |
| `get_fav_song` 需要 euin | 报参数错误 | 传 `credential.encrypt_uin` |

## 边界

- 不做任何上传/遥测；凭证只存本地 `data/credential.json`
- VIP 歌曲需要该账号有会员（当前账号已验证可拿臻品母带）
- QQ 音乐风控会限制高频请求；搜索做了 120s 缓存、歌词 600s 缓存
