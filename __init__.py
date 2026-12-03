"""QQ Music — Hermes dashboard plugin.

功能全部在 dashboard 扩展里（``dashboard/plugin_api.py`` 提供
``/api/plugins/qq-music/*`` 路由，真正的 QQ 音乐调用在 ``runner/api.py``，
跑在插件自带的独立 venv 中）。``register()`` 的存在只是为了让引擎有标准的
加载入口，能被 ``hermes plugins`` 列出 / 启用；它不注册任何工具或钩子。
"""

from __future__ import annotations


def register(ctx) -> None:  # noqa: ARG001 — dashboard-only plugin
    return None
