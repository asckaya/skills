# 凭据与文档：让分享变安全

> **一句话**：真值只住一份、文档全占位符，分享前跑泄漏自检。 ｜ **何时读**：准备把文档 / 截图 / 二维码发给别人之前。

核心就一句话：**真值只住在一个地方，其他全是占位符。**

## 1. 两块边界：可分享层 / 真值层

- **可分享层**：教程、说明、示例模板 —— 只写 `${VAR}` 占位符，可以整个发给别人；
- **真值层**：本机一个专门目录（示例 `~/vps-secrets/`，600 权限；名字随意、全文保持一致），绝不进文档、不进 git、不进聊天。单机就平铺，多机每台加一份带前缀的：

```
~/vps-secrets/
├── shared.env   与机器无关：SSH_KEY_FINGERPRINT、PROXY_PASSWORD、CF_DNS_API_TOKEN
└── node.env     每台机器一份：<PREFIX>_HOST / _IPV6 / _DOMAIN / _HOSTNAME / _SSH / _VLESS_UUID / _REALITY_* 等
```

**这条边界就是「能不能把东西直接发给别人」的判据。**

## 2. 占位符命名约定

| 类别 | 变量 |
|---|---|
| 地址 | `SERVER_HOST` / `SERVER_IPV6`（多机时 `<PREFIX>_HOST` / `<PREFIX>_IPV6`，PREFIX 用 LA / SG / A / B 这类代号） |
| 身份 | `SERVER_DOMAIN` / `SERVER_HOSTNAME` / `ADMIN_USER` |
| 凭据 | `VLESS_UUID` / `REALITY_SHORT_ID` / `REALITY_PUBKEY_443` / `REALITY_PUBKEY_8443` / `PROXY_PASSWORD` / `CF_DNS_API_TOKEN` / `SSH_KEY_FINGERPRINT` |
| 伪装 | `REALITY_SNI` |
| 网络细节 | `LA_MAC` / `LA_GATEWAY` / `LA_GW_MAC` / `LA_V6_GATEWAY` 这类带机器前缀的（每台一套） |

**多机前缀规则**：所有「每台机器不同」的值都带机器前缀（`LA_*` / `SG_*`），所有「两台共用」的值不带（`PROXY_PASSWORD` / `SSH_KEY_FINGERPRINT` / `CF_DNS_API_TOKEN`）。这样 `shared.env` 与 `<node>.env` 的分界天然清楚。

## 3. 文档里什么要占位

IP、IPv6、域名、主机名、用户名、UUID、short_id、REALITY 公钥、密码、SSH 指纹、内网地址、网关、MAC、WARP 地址、安装脚本的随机路径 —— **凡是能从「知道它」推导出访问能力或强关联身份的都占位**。

其中一部分属于「可分享凭据」（UUID、公钥、short_id、客户端密码）：它们要被使用者拿到，但仍然按凭据管理 —— 因为一旦文档泄漏，这些值能让陌生人直接接入。

**私钥类（REALITY 私钥、WARP 私钥、证书私钥、SSH 私钥、DNS token）永远不出服务器/本机**，文档里连占位符都不需要出现具体值，只写「在服务器上的哪个路径」。

## 4. 还原真值（只打印、不落盘）

```bash
set -a; . ~/vps-secrets/shared.env; . ~/vps-secrets/node.env; set +a
envsubst '${SERVER_HOST} ${VLESS_UUID}' < <被分享的文档文件> > /dev/stdout | head
unset SERVER_HOST VLESS_UUID   # 或者直接关掉这个 shell
```

- **别让值进 shell history**：带凭据的命令用变量展开执行，不要手打明文；需要交互输入时用 `read -s`。
- 不要把还原结果写进任何 `.filled` 之类的文件 —— 落盘就是第二份真值。
- 从 `key = value` 里取 base64 用 `awk -F' = '`，别用 `cut -d=`（会吃掉末尾 `=`）。

## 5. 分享前自检

```bash
scripts/leak-scan.sh            # 用法见脚本内 --help
```

原理：把真值目录里 `*.env` 的**真实值**逐个拿去 grep 待分享的文件，只报「哪个文件哪一行命中了哪个变量名」，**不打印值本身**（避免扫描输出又变成泄漏源）。输出为空才发。

手工版（无脚本时）：

```bash
while IFS='=' read -r k v; do [ -n "$v" ] && grep -rn -- "$v" <要发出去的目录或文件> 2>/dev/null && echo "命中 $k"; done < ~/vps-secrets/node.env
```

## 6. 分享什么、不分享什么

| 分享 | 不分享 |
|---|---|
| 教程 / 文档 / 示例（全占位符） | 真值目录 `~/vps-secrets/*.env`、任何真实链接或二维码图片 |
| 生成好的**客户端链接/二维码**（给具体的人） | 服务端 `config.json`（含私钥、含真实地址） |
| 排障日志（**先剪掉客户端 IP / 访问域名**） | 证书私钥、WARP 私钥、REALITY 私钥 |
| 教程 HTML / Markdown | 屏幕截图（容易带上域名、IP、二维码、账单页） |

## 7. 轮换凭据时

- 只改真值目录里的 `*.env` 和服务器上的 `config.json`，**文档一个字都不用动** —— 这正是占位符化的好处。
- 改完：`check` → `restart` → 重新出链接（链接里内嵌凭据，必须重出）→ 通知所有拿到旧链接的人。
- 泄漏一个值时的最小轮换范围：
  - SSH 指纹暴露 → 不致命，但确认私钥没泄漏；私钥泄漏 = 换钥匙对 + 清 authorized_keys。
  - UUID / 密码泄漏 → 换 UUID/密码、重出链接、重分发。
  - DNS token 泄漏 → Cloudflare 后台吊销重发、更新服务器上的 ini。
  - REALITY 私钥泄漏 → 重新 `reality-keypair`、换 short_id、重出链接。

## 8. 给同事的「可分享教程包」长什么样

- **单文件优先**：一份自包含 HTML 或 Markdown（内嵌样式、零外部依赖），比几十个小文件更容易发、更容易读。
- 内容按「为什么 → 怎么做 → 坑」组织，每段都能独立看懂（对方可能只关心其中一节）。
- **不假设对方的环境**：不写死某家云商、不假设有域名、不假设有几台机器；把「只有一台、没有域名」当默认起点。
- 附一个小节讲「怎么把自己的值填进来」（`examples/` 或占位符对照表）。
- 最后的交付前动作：`scripts/leak-scan.sh` 输出为空。
