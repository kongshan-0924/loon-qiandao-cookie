/**
 * 聚合签到 Cookie 一键提取脚本（Loon 专用）
 *
 * 支持站点（一插件四用）：
 *   1. 京东移动端（home.m / me-api / api.m / wq / wqs 等）-> pt_key=...; pt_pin=...; （填 JD_APP_COOKIE）
 *      自动区分「M 端网页长效」与「App 短效 app_open」
 *   2. 京东续期密钥（api.m / im-x / msg.m / ms.jr / wq 等请求与响应 Set-Cookie）-> pin=...; wskey=...; （填 JD_WSCK）
 *   3. 京东 PC 态（bean / club / home / order.jd.com）-> thor=...; pin=...; （填 JD_COOKIE）
 *   4. 小黑盒（api.xiaoheihe.cn）-> 自动组装标准 4 字段 JSON（填 HEYBOX_COOKIE）
 *
 * 可选参数（通过插件 [Argument] 传入）：
 *   panelUrl：点击通知后自动跳转的网址（留空则点击通知仅写入剪贴板）
 */

const COOLDOWN_MS = 15000;
const DIAG_COOLDOWN_MS = 60000;
const STORE_KEYS = {
  jd: "qiandao_last_jd_cookie",
  jdTs: "qiandao_last_jd_ts",
  jdShort: "qiandao_last_jd_short_cookie",
  jdShortTs: "qiandao_last_jd_short_ts",
  jdWsck: "qiandao_last_jd_wsck",
  jdWsckTs: "qiandao_last_jd_wsck_ts",
  jdPc: "qiandao_last_jd_pc_cookie",
  jdPcTs: "qiandao_last_jd_pc_ts",
  heybox: "qiandao_last_heybox_cookie",
  heyboxTs: "qiandao_last_heybox_ts",
  diagPrefix: "qiandao_diag_ts_",
};

function readPanelUrl() {
  if (typeof $argument === "undefined" || $argument == null) return "";
  let raw = "";
  if (typeof $argument === "object") {
    raw = String($argument.panelUrl || "");
  } else {
    const str = String($argument).trim();
    const m = str.match(/(?:^|[&,;\s])panelUrl=([^&,;\s]+)/);
    raw = m ? m[1] : (/^https?:\/\//i.test(str) ? str : "");
  }
  raw = raw.trim();
  if (!raw || raw === "{panelUrl}" || !/^https?:\/\//i.test(raw)) return "";
  return raw;
}

function getHeader(headers, key) {
  if (!headers) return "";
  const target = key.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target) {
      const val = headers[k];
      if (Array.isArray(val)) return val.join("\n");
      return String(val || "");
    }
  }
  return "";
}

function extractSetCookiePairs(rawSetCookie) {
  if (!rawSetCookie) return "";
  // 兼容数组合并后的换行，或逗号拼接的多个 Set-Cookie（忽略 Expires=Wed, 30 Dec ... 中的日期逗号）
  const chunks = String(rawSetCookie)
    .split(/\r?\n|,(?=\s*[A-Za-z0-9_.-]+=)/)
    .map(function (seg) {
      return seg.split(";")[0].trim();
    })
    .filter(function (pair) {
      return pair.indexOf("=") > 0;
    });
  return chunks.join("; ");
}

function matchCookie(cookieStr, name) {
  if (!cookieStr) return "";
  const m = String(cookieStr).match(new RegExp("(?:^|[;\\s])" + name + "=([^;\\s]+)", "i"));
  return m ? m[1] : "";
}

function matchQuery(url, name) {
  if (!url) return "";
  const m = String(url).match(new RegExp("[?&]" + name + "=([^&#]+)", "i"));
  return m ? decodeURIComponent(m[1]) : "";
}

function extractHost(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  return m ? m[1].toLowerCase() : "";
}

function maskText(str) {
  if (!str) return "";
  let s = str;
  try { s = decodeURIComponent(str); } catch (_) {}
  if (s.length <= 4) return s.slice(0, 1) + "***";
  return s.slice(0, 2) + "***" + s.slice(-2);
}

function isShortAppOpen(ptKey) {
  return /^app_open/i.test(String(ptKey || ""));
}

function inCooldown(tsKey, windowMs) {
  const prev = Number($persistentStore.read(tsKey) || "0");
  return prev > 0 && Date.now() - prev < (windowMs || COOLDOWN_MS);
}

function markNotified(tsKey) {
  $persistentStore.write(String(Date.now()), tsKey);
}

function notifyCopy(title, subtitle, body, payload) {
  const attach = { clipboard: payload };
  const url = readPanelUrl();
  if (url) attach.openUrl = url;
  $notification.post(title, subtitle, body, attach);
}

function shouldSkipNotify(valKey, tsKey, formatted) {
  const prev = $persistentStore.read(valKey) || "";
  // 同一凭据 15 秒内防抖；若凭据值变化（例如刚重新登录拿到新 thor/pt_key/wskey），立即放行通知
  return formatted === prev && inCooldown(tsKey, COOLDOWN_MS);
}

function logHostDiag(phase, url, cookieStr) {
  const host = extractHost(url);
  if (!host) return;
  const key = STORE_KEYS.diagPrefix + phase + "_" + host;
  if (inCooldown(key, DIAG_COOLDOWN_MS)) return;
  markNotified(key);
  const found = ["wskey", "pin", "pt_key", "pt_pin", "thor"].filter(function (k) {
    return !!matchCookie(cookieStr, k);
  });
  // 仅打印脱敏后的域名与存在的键名，绝不输出任何凭据值
  console.log(
    "[聚合签到][诊断] " + phase + " " + host +
    " 命中（检测到键名：" + (found.length ? found.join(",") : "无目标键") + "）"
  );
}

function handleJdWsck(cookie, url) {
  const wskey = matchCookie(cookie, "wskey") || matchQuery(url, "wskey");
  const pin = matchCookie(cookie, "pin") || matchCookie(cookie, "pt_pin") || matchQuery(url, "pin") || matchQuery(url, "pt_pin");
  if (!wskey || wskey.length < 16 || !pin) return false;

  const formatted = "pin=" + pin + "; wskey=" + wskey + ";";
  const skip = shouldSkipNotify(STORE_KEYS.jdWsck, STORE_KEYS.jdWsckTs, formatted);
  $persistentStore.write(formatted, STORE_KEYS.jdWsck);
  if (skip) return true;
  markNotified(STORE_KEYS.jdWsckTs);

  const hasUrl = !!readPanelUrl();
  notifyCopy(
    "京东【wskey 续期密钥】已提取",
    "账号：" + maskText(pin) + " → 贴到 JD_WSCK",
    hasUrl
      ? "点击通知复制到剪贴板并打开看板（移动端自动换票续期用，切勿外泄）。"
      : "点击通知复制到剪贴板，贴到看板 JD_WSCK 保存即可（切勿外泄）。",
    formatted
  );
  console.log("[聚合签到] 已提取京东 wskey（来源 " + extractHost(url) + "，账号 " + maskText(pin) + "，长度 " + formatted.length + "）");
  return true;
}

function handleJdApp(cookie) {
  const ptKey = matchCookie(cookie, "pt_key");
  const ptPin = matchCookie(cookie, "pt_pin");
  if (!ptKey || ptKey.length < 10 || !ptPin) return false;

  const formatted = "pt_key=" + ptKey + "; pt_pin=" + ptPin + ";";
  const shortToken = isShortAppOpen(ptKey);
  const valKey = shortToken ? STORE_KEYS.jdShort : STORE_KEYS.jd;
  const tsKey = shortToken ? STORE_KEYS.jdShortTs : STORE_KEYS.jdTs;

  const skip = shouldSkipNotify(valKey, tsKey, formatted);
  $persistentStore.write(formatted, valKey);
  if (shortToken) {
    const existingMain = $persistentStore.read(STORE_KEYS.jd) || "";
    if (!existingMain || isShortAppOpen(matchCookie(existingMain, "pt_key"))) {
      $persistentStore.write(formatted, STORE_KEYS.jd);
    }
  }
  if (skip) return true;
  markNotified(tsKey);

  const hasUrl = !!readPanelUrl();
  if (shortToken) {
    notifyCopy(
      "京东【移动端·短效】Cookie 已提取",
      "账号：" + maskText(ptPin) + "（App短效 1-2天）→ 贴 JD_APP_COOKIE",
      "此为 App 短效 app_open；建议切至「我的/消息」触发 wskey 或点通知直接复制。",
      formatted
    );
  } else {
    notifyCopy(
      "京东【移动端·长效】Cookie 已提取",
      "账号：" + maskText(ptPin) + "（M端长效 15-30天）→ 贴 JD_APP_COOKIE",
      hasUrl
        ? "点击通知复制到剪贴板并打开看板（移动 7 入口签到 + 一键价保）。"
        : "点击通知复制到剪贴板，贴到看板 JD_APP_COOKIE 保存即可。",
      formatted
    );
  }
  console.log(
    "[聚合签到] 已提取京东移动端" + (shortToken ? "短效(app_open)" : "长效(M端)") +
    " Cookie（账号 " + maskText(ptPin) + "，长度 " + formatted.length + "）"
  );
  return true;
}

function handleJdPc(cookie) {
  const thor = matchCookie(cookie, "thor");
  const pin = matchCookie(cookie, "pin");
  if (!thor || thor.length < 20 || !pin) return false;

  const formatted = "thor=" + thor + "; pin=" + pin + ";";
  const skip = shouldSkipNotify(STORE_KEYS.jdPc, STORE_KEYS.jdPcTs, formatted);
  $persistentStore.write(formatted, STORE_KEYS.jdPc);
  if (skip) return true;
  markNotified(STORE_KEYS.jdPcTs);

  const hasUrl = !!readPanelUrl();
  notifyCopy(
    "京东【PC 态】Cookie 已提取",
    "账号：" + maskText(pin) + " → 贴到 JD_COOKIE",
    hasUrl
      ? "点击通知复制到剪贴板并打开看板（PC 签到 + AI 自动评价）。"
      : "点击通知复制到剪贴板，贴到看板 JD_COOKIE 保存即可。",
    formatted
  );
  console.log("[聚合签到] 已提取京东 PC 态 Cookie（账号 " + maskText(pin) + "，长度 " + formatted.length + "）");
  return true;
}

function handleHeybox(url, headers) {
  const cookie = getHeader(headers, "cookie");
  const heyboxId = matchQuery(url, "heybox_id");
  const deviceId = matchQuery(url, "device_id") || matchQuery(url, "imei");
  const pkey = matchCookie(cookie, "pkey");
  const tokenId = matchCookie(cookie, "x_xhh_tokenid");
  if (!heyboxId || !deviceId || !pkey || !tokenId) return;

  const formatted = JSON.stringify({
    heybox_id: heyboxId,
    pkey: pkey,
    device_id: deviceId,
    x_xhh_tokenid: tokenId,
  });
  const skip = shouldSkipNotify(STORE_KEYS.heybox, STORE_KEYS.heyboxTs, formatted);
  $persistentStore.write(formatted, STORE_KEYS.heybox);
  if (skip) return;
  markNotified(STORE_KEYS.heyboxTs);

  const hasUrl = !!readPanelUrl();
  notifyCopy(
    "小黑盒凭据已提取",
    "账号 ID：" + maskText(heyboxId) + " → 贴到 HEYBOX_COOKIE",
    hasUrl ? "点击本通知自动复制 JSON 并打开看板。" : "点击本通知自动复制标准 JSON 到剪贴板，去看板粘贴保存即可。",
    formatted
  );
  console.log("[聚合签到] 已提取小黑盒凭据 JSON（ID " + maskText(heyboxId) + "，长度 " + formatted.length + "）");
}

function handleManualRun() {
  const jdWsck = $persistentStore.read(STORE_KEYS.jdWsck) || "";
  const jdPc = $persistentStore.read(STORE_KEYS.jdPc) || "";
  const jd = $persistentStore.read(STORE_KEYS.jd) || "";
  const hb = $persistentStore.read(STORE_KEYS.heybox) || "";
  if (!jdWsck && !jdPc && !jd && !hb) {
    $notification.post(
      "聚合签到 Cookie 提取",
      "暂无已缓存的凭据",
      "请先开启本插件开关，彻底杀掉京东 App 后重新打开「我的 / 消息」，或打开小黑盒 App 触发抓取。"
    );
    return;
  }
  if (jdWsck) {
    const pin = matchCookie(jdWsck, "pin");
    notifyCopy("重发：京东【wskey 续期密钥】", "账号：" + maskText(pin) + " → 贴到 JD_WSCK", "点击本通知复制到剪贴板。", jdWsck);
  }
  if (jdPc) {
    const pin = matchCookie(jdPc, "pin");
    notifyCopy("重发：京东【PC 态】Cookie", "账号：" + maskText(pin) + " → 贴到 JD_COOKIE", "点击本通知复制到剪贴板。", jdPc);
  }
  if (jd) {
    const pin = matchCookie(jd, "pt_pin");
    const tag = isShortAppOpen(matchCookie(jd, "pt_key")) ? "短效" : "长效";
    notifyCopy("重发：京东【移动端·" + tag + "】Cookie", "账号：" + maskText(pin) + " → 贴到 JD_APP_COOKIE", "点击本通知复制到剪贴板。", jd);
  }
  if (hb) {
    let hid = "";
    try { hid = JSON.parse(hb).heybox_id || ""; } catch (_) {}
    notifyCopy("重发：小黑盒凭据 JSON", "账号 ID：" + maskText(hid) + " → 贴到 HEYBOX_COOKIE", "点击本通知复制到剪贴板。", hb);
  }
}

try {
  const isResponse = typeof $response !== "undefined" && $response && $response.headers;
  const url = (typeof $request !== "undefined" && $request && $request.url) ? String($request.url) : "";
  if (isResponse && url) {
    const reqCookie = getHeader($request && $request.headers, "cookie");
    const respCookie = extractSetCookiePairs(getHeader($response.headers, "set-cookie"));
    const merged = [respCookie, reqCookie].filter(Boolean).join("; ");
    if (/^https?:\/\/(api\.m|beta-api\.m|ms\.jr|im-x|msg\.m|wq|wqs)\.jd\.com\//i.test(url)) {
      const gotWsck = handleJdWsck(merged, url);
      if (!gotWsck) logHostDiag("resp", url, respCookie || merged);
      handleJdApp(respCookie || merged);
    }
  } else if (url) {
    const headers = ($request && $request.headers) || {};
    const cookie = getHeader(headers, "cookie");
    if (/^https?:\/\/(bean|club|home|order)\.jd\.com\//i.test(url)) {
      handleJdPc(cookie);
    } else if (/^https?:\/\/(home\.m|me-api|api\.m|beta-api\.m|color\.m|ms\.jr|im-x|msg\.m|wq|wqs)\.jd\.com\//i.test(url)) {
      const gotWsck = handleJdWsck(cookie, url);
      if (!gotWsck) logHostDiag("req", url, cookie);
      if (!handleJdApp(cookie)) {
        handleJdPc(cookie);
      }
    } else if (/^https?:\/\/api\.xiaoheihe\.cn\//i.test(url)) {
      handleHeybox(url, headers);
    }
  } else {
    handleManualRun();
  }
} catch (err) {
  console.log("[聚合签到] 提取脚本异常：" + (err && err.message ? err.message : String(err)));
}

$done({});
