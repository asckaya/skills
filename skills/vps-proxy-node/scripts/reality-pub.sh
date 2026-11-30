#!/bin/bash
# reality-pub.sh —— 从 REALITY 私钥现算公钥（REALITY 用的是 X25519 密钥）
#
# 用法: reality-pub.sh <PrivateKey>
#
# 说明:
#   - sing-box generate reality-keypair 产出的 PrivateKey 是 32 字节原始种子，
#     标准 base64（44 字符，含 = padding）或 base64url（43 字符，无 padding）都能吃；
#   - 输出公钥为 43 字符 base64url（链接里的 pbk 就是这个）；
#   - 公钥永远从私钥现算，不手工抄、不两处维护（换私钥后公钥自动跟着变）。
#
# 兼容性:
#   需要支持 X25519 的 OpenSSL（1.1.1+）。macOS 自带的 LibreSSL 不支持 X25519，
#   会报 "unsupported private key algorithm: TYPE=X25519" —— 本脚本会明确报错退出，
#   请在目标服务器（Linux + OpenSSL 3.x）上运行。
set -uo pipefail

b64_to_hex() { tr '_-' '/+' | awk '{l=length($0)%4; print $0 (l==2?"==":(l==3?"=":""))}' | openssl base64 -d -A | xxd -p -c 64; }
hex_to_b64url() { xxd -r -p | openssl base64 -A | tr '/+' '_-' | tr -d '='; }

[ -n "${1:-}" ] || { echo "用法: $0 <PrivateKey>" >&2; exit 2; }

raw=$(printf '%s' "$1" | b64_to_hex)
if [ -z "$raw" ] || [ "${#raw}" -ne 64 ]; then
  echo "错误: 私钥解析失败（期望 32 字节 = 64 个 hex 字符，实际得到 ${#raw} 个字符）。" >&2
  echo "      检查输入是不是完整的一大段 base64（常见坑: 用 cut 取值会吃掉末尾的 '='）。" >&2
  exit 1
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
# PKCS#8 头（X25519 = OID 1.3.101.110）+ 32 字节原始私钥
printf '302e020100300506032b656e04220420%s' "$raw" | xxd -r -p > "$tmp"

pub=$(openssl pkey -inform DER -in "$tmp" -pubout -outform DER 2>/dev/null | tail -c 32 | xxd -p -c 64 | hex_to_b64url || true)
if [ -z "$pub" ]; then
  echo "错误: 无法从私钥导出公钥。" >&2
  echo "      最常见原因: 本机 openssl 不支持 X25519（macOS 自带 LibreSSL 即如此）。" >&2
  echo "      请在目标服务器（Linux + OpenSSL 1.1.1+）上运行本脚本。" >&2
  exit 1
fi
printf '%s\n' "$pub"
