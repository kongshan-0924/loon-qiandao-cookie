# Loon Cookie Helper (`loon-qiandao-cookie`)

按需开启的轻量 Loon Cookie 提取插件（纯本地剪贴板复制，无任何第三方上传）。

## 支持站点

- **京东移动端**（`home.m / me-api / api.m.jd.com`）：提取 `pt_key=...; pt_pin=...;`，自动区分「M 端网页长效（约 15–30 天）」与「App 短效 `app_open`（约 1–2 天）」
- **京东 PC 态**（`bean / club / home / order.jd.com`）：提取 `thor=...; pin=...;`
- **小黑盒**（`api.xiaoheihe.cn`）：组装标准 4 字段 JSON

## 插件地址（jsDelivr CDN）

- `https://cdn.jsdelivr.net/gh/kongshan-0924/loon-qiandao-cookie@main/qiandao_cookie.plugin`

安装后可在插件参数 `panelUrl` 填入自己的看板网址（留空则仅写入剪贴板）。
