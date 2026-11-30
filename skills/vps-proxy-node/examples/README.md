# 示例文件使用说明

本目录全部是**占位符模板**：任何真实值都不在这里。

## 文件

| 文件 | 用途 |
|---|---|
| `secrets-shared.env.example` | 与机器无关的凭据（SSH 指纹、客户端密码、DNS token） |
| `secrets-node.env.example` | 每台机器一份的凭据（多机时复制改名成 `<前缀>.env`） |
| `server-minimal-vless-reality.json` | 单机最小可用服务端配置（无域名） |
| `client-singbox.json.tmpl` | sing-box 客户端配置模板（多机时改 env 前缀即可复用） |
| `links.txt.example` | 分享链接格式模板（v4 / v6、各协议） |

## 用法

```bash
mkdir -p ~/vps-secrets
cp examples/secrets-shared.env.example ~/vps-secrets/shared.env
cp examples/secrets-node.env.example   ~/vps-secrets/node.env
chmod 600 ~/vps-secrets/*.env
$EDITOR ~/vps-secrets/node.env    # 填真实值

# 只在本机查看还原后的文档（不落盘）
set -a; . ~/vps-secrets/shared.env; . ~/vps-secrets/node.env; set +a
envsubst '${SERVER_HOST} ${VLESS_UUID}' < <被分享的文档文件> | less
```

- 占位符命名与「哪些该占位」见 `../references/credential-hygiene.md`。
- `server-minimal-*.json` 里的 `${...}` **不是** sing-box 语法，是给 `envsubst` 用的；实际部署时：

```bash
set -a; . ~/vps-secrets/shared.env; . ~/vps-secrets/node.env; set +a
envsubst < examples/server-minimal-vless-reality.json > /tmp/config.json
# 再把 <...> 里那两个值（私钥）手工填入 /tmp/config.json —— 私钥永远不出服务器
sing-box check -c /tmp/config.json
install -m 600 /tmp/config.json /etc/sing-box/config.json
systemctl restart sing-box
```

- 分享任何东西前先跑：`../scripts/leak-scan.sh`
