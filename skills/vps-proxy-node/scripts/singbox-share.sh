#!/usr/bin/env bash
# singbox-share.sh —— 从 sing-box 服务端配置反推客户端分享链接 + 二维码
# 用法: singbox-share.sh [-c 配置文件] [-o 输出目录] [-h 公网地址] [--no-qr] [--ansi] [--v6]
set -euo pipefail

CONF=/etc/sing-box/config.json
OUT=/root/singbox-share
HOST=""
QR=1
ANSI=0
V6HOST=""
NAMEPREFIX=""

while [ $# -gt 0 ]; do
  case "$1" in
    -c|--config) CONF="$2"; shift 2 ;;
    -o|--out)    OUT="$2";  shift 2 ;;
    -h|--host)   HOST="$2"; shift 2 ;;
    -6|--v6)     V6HOST="$2"; shift 2 ;;
    -n|--name)   NAMEPREFIX="$2"; shift 2 ;;
    --no-qr)     QR=0; shift ;;
    --ansi)      ANSI=1; shift ;;
    --help)      sed -n '2,3p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 1 ;;
  esac
done

command -v jq >/dev/null || { echo "需要 jq" >&2; exit 1; }
[ -r "$CONF" ] || { echo "读不到 $CONF" >&2; exit 1; }

is_private() {
  case "$1" in
    10.*|192.168.*|127.*|169.254.*|0.*) return 0 ;;
    172.1[6-9].*|172.2[0-9].*|172.3[01].*) return 0 ;;
    fc*|fd*|fe80*|::1) return 0 ;;
    *) return 1 ;;
  esac
}

if [ -z "$HOST" ]; then
  HOST=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')
  # 1:1 NAT 机器（网关地址 ≠ 本机地址）默认路由源地址是内网，必须换成公网出口
  if is_private "$HOST"; then
    pub=$(curl -4 -s --max-time 6 https://api.ipify.org || true)
    [ -n "$pub" ] && ! is_private "$pub" && HOST="$pub"
  fi
fi
[ -n "$HOST" ] || { echo "探测不到公网地址，用 -h 指定" >&2; exit 1; }

# 没指定 v6 就自动拿第一个全局地址
if [ -z "$V6HOST" ]; then
  V6HOST=$(ip -6 addr show scope global 2>/dev/null | awk '/inet6/{print $2}' | cut -d/ -f1 | grep -vE '^(fc|fd|fe80)' | head -1 || true)
fi

# 公钥脚本优先用持久位置
PUBTOOL=/usr/local/bin/reality-pub.sh
[ -x "$PUBTOOL" ] || PUBTOOL=/tmp/pub.sh

reality_pub() {
  if [ -x "$PUBTOOL" ]; then "$PUBTOOL" "$1"; return; fi
  # 内联兜底（注意：base64 -w0 在 macOS 会被忽略；且必须直接编码二进制，不要再经 xxd 文本）
  local raw tmp
  raw=$(printf '%s' "$1" | tr '_-' '/+' | awk '{l=length($0)%4; print $0 (l==2?"==":(l==3?"=":""))}' | openssl base64 -d -A | xxd -p -c 64)
  tmp=$(mktemp)
  printf '302e020100300506032b656e04220420%s' "$raw" | xxd -r -p > "$tmp"
  openssl pkey -inform DER -in "$tmp" -pubout -outform DER 2>/dev/null | tail -c 32 | openssl base64 -A | tr '/+' '_-' | tr -d '='
  rm -f "$tmp"
}

enc() { jq -rn --arg v "$1" '$v|@uri'; }

# tag -> 友好名（小火箭/mihomo 列表里好看）
pretty_name() {
  case "$1" in
    vless-reality-in-2053) echo "VLESS+REALITY" ;;
    vless-warp-8443)       echo "VLESS+REALITY (WARP)" ;;
    hy2-in-443-udp)        echo "Hysteria2" ;;
    *)                     echo "$1" ;;
  esac
}

# 组装显示名：前缀 + 美化名 + v6 标记
disp_name() {  # $1=tag $2=是否v6
  local n; n=$(pretty_name "$1")
  printf '%s%s%s' "${NAMEPREFIX:+$NAMEPREFIX }" "$n" "$([ "$2" = "1" ] && echo " · v6")"
}

mkdir -p "$OUT"
rm -f "$OUT"/*.png "$OUT/nodes.tsv" "$OUT/nodes-v6.tsv" 2>/dev/null || true
: > "$OUT/nodes.tsv"

echo "配置: $CONF"
echo "地址: $HOST${V6HOST:+   (v6: $V6HOST)}"
echo "输出: $OUT"
echo
printf '%-26s %-11s %-6s %s\n' "节点" "协议" "端口" "伪装/说明"
printf '%-26s %-11s %-6s %s\n' "--------------------------" "-----------" "------" "----------"

emit() {  # $1=tag $2=type $3=port $4=note $5=host $6=link $7=suffix
  local fname="$1$7"
  printf '%s\t%s\t%s\t%s\t%s\n' "$fname" "$2" "$3" "$4" "$6" >> "$OUT/nodes.tsv"
  printf '%-26s %-11s %-6s %s\n' "$fname" "$2" "$3" "$4"
  if [ "$QR" = "1" ] && command -v qrencode >/dev/null; then
    # 长链接用 EC=L 压低二维码版本，更好扫
    local lvl="M"; [ ${#6} -gt 180 ] && lvl="L"
    qrencode -o "$OUT/${fname}.png" -s 10 -m 2 -l "$lvl" "$6"
  fi
}

while IFS= read -r b64; do
  [ -n "$b64" ] || continue
  j=$(printf '%s' "$b64" | base64 -d)

  type=$(jq -r '.type' <<<"$j")
  tag=$(jq -r '.tag // .type' <<<"$j")
  port=$(jq -r '.listen_port // empty' <<<"$j")
  [ -n "$port" ] && [ "$port" != "null" ] || continue

  tls_on=$(jq -r '.tls.enabled // false' <<<"$j")
  reality_on=$(jq -r '.tls.reality.enabled // false' <<<"$j")
  sni=$(jq -r '.tls.server_name // empty' <<<"$j")

  parts=()
  if [ "$reality_on" = "true" ]; then
    pbk=$(reality_pub "$(jq -r '.tls.reality.private_key' <<<"$j")")
    if [ -z "$pbk" ]; then
      echo "警告: 无法从 $tag 的私钥导出公钥（该链接的 pbk 会为空）" >&2
      echo "      检查本机 openssl 是否支持 X25519；有 /usr/local/bin/reality-pub.sh 时会优先用它。" >&2
    fi
    parts+=("security=reality" "pbk=$(enc "$pbk")" "fp=chrome")
    sid=$(jq -r '.tls.reality.short_id[0] // empty' <<<"$j")
    [ -n "$sid" ] && parts+=("sid=$(enc "$sid")")
    [ -n "$sni" ] && parts+=("sni=$(enc "$sni")")
    note="REALITY → ${sni:-未设}"
  elif [ "$tls_on" = "true" ]; then
    [ "$type" = "vless" ] && parts+=("security=tls")
    [ -n "$sni" ] && parts+=("sni=$(enc "$sni")")
    note="TLS → ${sni:-未设}"
  else
    note="明文"
  fi

  case "$type" in
    vless)
      uuid=$(jq -r '.users[0].uuid' <<<"$j")
      flow=$(jq -r '.users[0].flow // empty' <<<"$j")
      [ -n "$flow" ] && parts+=("flow=$(enc "$flow")")
      parts+=("encryption=none" "type=tcp" "headerType=none")
      q=$(IFS='&'; echo "${parts[*]}")
      L4="vless://${uuid}@${HOST}:${port}?${q}#$(enc "$(disp_name "$tag" 0)")"
      L6="vless://${uuid}@[${V6HOST}]:${port}?${q}#$(enc "$(disp_name "$tag" 1)")"
      ;;
    anytls|trojan)
      pw=$(jq -r '.users[0].password' <<<"$j")
      q=$(IFS='&'; echo "${parts[*]:-}")
      L4="${type}://$(enc "$pw")@${HOST}:${port}$([ -n "$q" ] && printf '?%s' "$q")#$(enc "$(disp_name "$tag" 0)")"
      L6="${type}://$(enc "$pw")@[${V6HOST}]:${port}$([ -n "$q" ] && printf '?%s' "$q")#$(enc "$(disp_name "$tag" 1)")"
      ;;
    hysteria2|tuic)
      pw=$(jq -r '.users[0].password' <<<"$j")
      [ "$type" = "hysteria2" ] && parts+=("insecure=0")
      obfs=$(jq -r '.obfs.type // empty' <<<"$j")
      if [ -n "$obfs" ] && [ "$obfs" != "null" ]; then
        parts+=("obfs=$(enc "$obfs")" "obfs-password=$(enc "$(jq -r '.obfs.password' <<<"$j")")")
      fi
      alpn=$(jq -r '.tls.alpn[0] // empty' <<<"$j")
      [ -n "$alpn" ] && parts+=("alpn=$(enc "$alpn")")
      q=$(IFS='&'; echo "${parts[*]}")
      L4="${type}://$(enc "$pw")@${HOST}:${port}?${q}#$(enc "$(disp_name "$tag" 0)")"
      L6="${type}://$(enc "$pw")@[${V6HOST}]:${port}?${q}#$(enc "$(disp_name "$tag" 1)")"
      ;;
    shadowsocks)
      method=$(jq -r '.method' <<<"$j")
      pw=$(jq -r '.password // .users[0].password' <<<"$j")
      ui=$(printf '%s:%s' "$method" "$pw" | openssl base64 -A | tr '+/' '-_' | tr -d '=')
      L4="ss://${ui}@${HOST}:${port}#$(enc "$(disp_name "$tag" 0)")"
      L6="ss://${ui}@[${V6HOST}]:${port}#$(enc "$(disp_name "$tag" 1)")"
      ;;
    *)
      printf '%-26s %-11s %-6s %s\n' "$tag" "$type" "$port" "跳过（未支持的类型）"
      continue
      ;;
  esac

  emit "$tag" "$type" "$port" "$note" "$HOST" "$L4" ""
  [ -n "$V6HOST" ] && emit "$tag" "$type" "$port" "$note" "$V6HOST" "$L6" "-v6"
done < <(jq -r '.inbounds[] | @base64' "$CONF")

cut -f5 "$OUT/nodes.tsv" > "$OUT/links.txt"

{
  echo '<!doctype html><meta charset="utf-8"><title>sing-box 节点</title>'
  echo '<style>body{font-family:-apple-system,system-ui,sans-serif;margin:24px;background:#101114;color:#e6e6e6}'
  echo 'section{margin-bottom:22px;padding:16px 18px;background:#1a1c20;border-radius:12px}'
  echo 'code{word-break:break-all;font-size:12px;color:#7fb3ff;line-height:1.5}'
  echo 'h2{margin:0 0 10px;font-size:16px;font-weight:600}span{color:#888;font-weight:400;font-size:13px}'
  echo '.v6{opacity:.75}img{background:#fff;padding:8px;border-radius:8px;display:block;margin:10px 0}</style>'
  echo "<h1>sing-box 节点 · ${HOST}</h1>"
  while IFS=$'\t' read -r tag type port note link; do
    cls=""; case "$tag" in *-v6) cls=' class="v6"' ;; esac
    echo "<section${cls}><h2>${tag} <span>${type} · ${port} · ${note}</span></h2>"
    [ -f "$OUT/${tag}.png" ] && echo "<img src=\"${tag}.png\" width=\"260\" alt=\"${tag}\">"
    echo "<p><code>${link}</code></p></section>"
  done < "$OUT/nodes.tsv"
} > "$OUT/index.html"

echo
echo "已生成:"
echo "  $OUT/links.txt     $([ -n "$V6HOST" ] && echo "全部分享链接（v4 + v6）" || echo "全部分享链接")"
echo "  $OUT/nodes.tsv     节点/协议/端口/说明/链接"
[ "$QR" = "1" ] && echo "  $OUT/*.png         每个节点一张二维码"
echo "  $OUT/index.html    浏览器打开看图点链接"

if [ "$ANSI" = "1" ] && command -v qrencode >/dev/null; then
  echo
  while IFS=$'\t' read -r tag type port note link; do
    echo "== $tag ($type:$port) =="
    qrencode -t ANSIUTF8 "$link"
  done < "$OUT/nodes.tsv"
fi
