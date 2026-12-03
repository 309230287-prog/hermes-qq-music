# QQ 音乐 · Hermes Desktop 插件

在 **Hermes Desktop 状态栏**里放一个 QQ 音乐播放器：搜歌、听歌（支持臻品母带）、看歌词、收藏、歌单、歌手页，全程不用离开 Hermes。

> 微信扫码登录，凭证只存本地。VIP 歌曲需要账号本身有会员。

## 功能

| | 功能 | 说明 |
|---|---|---|
| 🔍 | 搜索 | 歌曲 / 歌单 / 歌手，输入即搜（400ms 防抖） |
| 🎵 | 音质五档 | 标准 → 高品质 → 无损 → **臻品母带** → 全景声；无版权自动降级 |
| 📃 | 滚动歌词 | LRC，随播放高亮当前行 |
| ❤️ | 收藏 | 读/写账号「我喜欢」（实测 1656 首无压力） |
| 🕘 | 最近播放 | 本地记录最近 60 首（不联网） |
| 💿 | 我的歌单 | 自建 + 收藏歌单，点开即可全部播放 |
| 🎤 | 歌手页 | 搜歌手 → 看作品 → 全部播放 |
| 📋 | 播放列表 | 队列管理：下一首播放 / 移除单曲 / 清空 |
| 🔁 | 播放模式 | 顺序 / 列表循环 / 单曲循环 / 随机，记忆选择 |
| 🔊 | 音量 | 滑块 + 静音，记忆上次音量 |
| 📊 | 实时频谱 | 按节奏跳动的波形（真 FFT 数据，不是假动画） |
| 💾 | 状态记忆 | 退出 Hermes 再打开，仍停在上次[人物1] |
| 📱 | 微信扫码登录 | 也支持 QQ 扫码 |

## 安装

### 方式一：图形界面（推荐，一步到位）

Hermes Desktop → **设置 → 插件 → 安装插件**，粘贴仓库地址：

```
309230287-prog/hermes-qq-music
```

安装器会自动装好 Python 依赖**并同步桌面 UI**（`reconcileDesktopPlugins`）。

### 方式二：命令行

```bash
hermes plugins install 309230287-prog/hermes-qq-music
```

然后重启一次 Hermes Desktop（启动时会把 `desktop/` 同步到 `desktop-plugins/`），再按 `Ctrl+K` → **Reload desktop plugins**。

### 安装完之后

1. 状态栏出现 **QQ 音乐** → 点开 → 账号 → 微信扫码登录
2. 开听

依赖 `qqmusic-api-python` 由 `plugin.yaml` 的 `python_dependencies` 声明，Hermes 自动装好。
**实测零冲突**：只新增 10 个包，不升级/降级 Hermes 已有的任何包（pydantic / cryptography 均保持原版本）。

### 手动安装（开发用）

```bash
# Windows
git clone <repo> "$LOCALAPPDATA/hermes/plugins/qq-music"
# Linux / macOS
git clone <repo> ~/.hermes/plugins/qq-music

hermes plugins enable qq-music
```

桌面 UI 还需把 `desktop/` 放到对应的 `desktop-plugins/qq-music/`（或用 junction 链接）。

## 使用

- **状态栏**：波形 + [人物1] + 上一首 / 播放 / 下一首 / 播放模式 / 静音
- **点[人物1]**：展开面板，8 个页签 —— 正在播放 · 播放列表 · 搜索 · 推荐 · 收藏 · 最近 · 歌单 · 账号
- **每首歌右侧**：❤️ 收藏 · ➕ 下一首播放
- **播放列表里**：🗑 移除 · 清空
- **面板顶部常驻**：封面 + [人物1] + 进度条（任何页签都能拖进度）

## 架构

```
qq-music-plugin/
├── __init__.py              # 插件加载入口（缺了会 "No __init__.py" 加载失败）
├── plugin.yaml              # 清单 + python_dependencies
├── dashboard/
│   ├── manifest.json        # 必需：声明 api: plugin_api.py
│   └── plugin_api.py        # FastAPI 路由 → 调 runner 子进程
├── desktop/
│   └── plugin.js            # 桌面 UI（ESM + jsx()，无构建步骤）
├── runner/
│   └── api.py               # QQ 音乐调用（命令行 JSON 接口）
├── server.py                # 独立运行（gateway 未重启时调试用）
└── data/                    # credential.json（登录）/ recent.json（最近播放）
```

**为什么 runner 是子进程？** 把 QQ 音乐库的调用与 Hermes 运行时解耦：子进程用 `-X utf8`
保证 Windows 下中文不乱码，失败也不影响 gateway 本身。官方安装路径下直接用 Hermes 自己的
python（依赖已装进它的环境），无需自建 venv；也保留了 `runner/.venv` 回退，方便手动部署。

## 接口清单

| 路由 | 说明 |
|---|---|
| GET `/health` | 健康检查 + 登录状态 + 用哪个 python |
| GET `/search?q=&type=&page=&num=` | type: song / songlist / singer |
| GET `/url?mid=&quality=` | quality: 128 / 320 / flac / master / atmos（带降级链） |
| GET `/lyric?mid=` | LRC |
| GET `/fav?page=&num=` | 我喜欢的歌 |
| POST `/like` `/unlike` `{id,type}` | 收藏 / 取消收藏 |
| GET `/recent` · POST `/recent/add` | 最近播放 |
| GET `/playlists` · GET `/playlist?dissid=&dirid=&num=` | 歌单 |
| GET `/recommend` | 每日推荐 |
| GET `/singer?mid=` | 歌手信息 |
| POST `/qr/create` `{type:"wx"}` · GET `/qr/poll?id=&type=wx` | 扫码登录 |
| POST `/logout` | 退出登录 |

## 已知坑（都踩过）

| 坑 | 现象 | 解法 |
|---|---|---|
| 缺 `__init__.py` | `Failed to load plugin: No __init__.py` | 放一个（内容可为空 `register(ctx)`） |
| 缺 `dashboard/manifest.json` | 插件"启用"但路由 404 | 必须有，声明 `"api": "plugin_api.py"` |
| 桌面插件放错目录 | 状态栏不出按钮 | 是 `AppData\Local\hermes\desktop-plugins\`，不是 `~\.hermes\` |
| `-E` 吞掉编码变量 | 中文全变问号方块 | 用 `-X utf8` + `sys.stdout.reconfigure(encoding="utf-8")` |
| `-E` 吞掉 PYTHONPATH | `ModuleNotFoundError: typing_extensions` | 用 Hermes python 时不要加 `-E` |
| gateway 热重载 | `enable` 后路由仍 404 | `hermes gateway restart` |
| 播放 URL 缺域名 | `M800...mp3?` 放不了 | 补 `https://ws.stream.qqmusic.qq.com/` |
| 返回字段是 `purl` | 取不到播放地址 | 用 `purl` + `vkey`，不是 `url` |
| `get_fav_song` 要 `euin` | 参数错误 | 传 `credential.encrypt_uin` |
| 歌单详情要 `dirid` | `code=10004` | `get_detail(dissid, dirid=201)`，"我喜欢"的 dirid=201 |
| SDK `icons` 缺图标 | 按钮变看不见的小点 | `SkipBack/SkipForward/Repeat/Shuffle` 要自绘 SVG |
| emoji 不跟主题 | 按钮是彩色方块 | 用 SVG 图标（`stroke="currentColor"`） |

## 常见问题

**Q: 中文显示成乱码？**
Windows 默认 GBK。项目已用 `-X utf8` + `stdout.reconfigure` 处理，别去掉。

**Q: VIP 歌提示「需要会员或未登录」？**
未登录，或账号没会员。臻品母带/无损需要会员。

**Q: 安装后状态栏没出现？**
① `Ctrl+K` → Reload desktop plugins ② `hermes plugins list` 确认 qq-music 是 enabled
③ 看 `~/AppData/Local/hermes/logs/desktop.log` 的报错。

**Q: 为什么不能自动播放？**
Electron 要求用户手势才能出声，恢复上次播放后点一下 ▶ 就继续（会重新取播放链接，因为 vkey 有时效）。

## 边界

- 不做上传/遥测；凭证只存本地 `data/credential.json`（已在 `.gitignore`）
- 播放链接是 QQ 音乐 CDN 的临时 vkey，每次播放重新获取
- 高频请求可能触发风控；已内置搜索 120s / 歌词 600s 缓存

## License

MIT
