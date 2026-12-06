# ABOUTME: Direct ConnectRPC adapter for Grok Bot.app (Cursor Sand) live bots.
# ABOUTME: Decrypts the local Electron safe-storage token from sand-secrets.json.
# ABOUTME: Sends user messages via SendGrokBotUserMessage and polls transcript entries.
# ABOUTME: Avoids spawning a headless CLI subprocess for grokbot/* bot-bus aliases.
# ABOUTME: Uses stdlib urllib/hashlib/subprocess plus cryptography AES-128-CBC.

import base64
import binascii
import hashlib
import json
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request
import uuid

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

SECRETS_PATH = Path.home() / "Library" / "Application Support" / "Grok Bot" / "sand-secrets.json"
KEYCHAIN_SERVICE = "Grok Bot Safe Storage"
GROKBOT_API_BASE = "https://api2.cursor.sh/aiserver.v1.GrokBotService"
POLL_INTERVAL_SEC = 2.0


def get_grokbot_token() -> str:
    """Read and decrypt the active Grok Bot access token from local Electron storage.

    Purpose: Retrieves the Bearer token needed to call GrokBotService RPCs.
    Usage: token = get_grokbot_token()
    Gotchas: Prompts macOS Keychain via `security` and requires `cryptography`.
    """
    secrets = json.loads(SECRETS_PATH.read_text(encoding="utf-8"))
    cursor_accounts = json.loads(secrets["cursor-accounts"])
    accounts = cursor_accounts.get("accounts") or {}
    active_key = cursor_accounts.get("active")

    account = None
    if isinstance(accounts, dict):
        account = accounts.get(active_key) if active_key in accounts else next(iter(accounts.values()), None)
    elif isinstance(accounts, list) and accounts:
        account = accounts[0]
    if not isinstance(account, dict) or not account.get("cursor-access-token"):
        raise RuntimeError("No cursor-access-token found in Grok Bot sand-secrets.json")

    raw = base64.b64decode(account["cursor-access-token"])
    if raw.startswith(b"v10"):
        raw = raw[3:]

    pw_proc = subprocess.run(
        ["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
        capture_output=True,
        text=True,
        check=True,
    )
    pw = pw_proc.stdout.rstrip("\r\n").encode("utf-8")
    key = hashlib.pbkdf2_hmac("sha1", pw, b"saltysalt", 1003, 16)

    cipher = Cipher(algorithms.AES(key), modes.CBC(b" " * 16))
    decryptor = cipher.decryptor()
    padded = decryptor.update(raw) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    plaintext = unpadder.update(padded) + unpadder.finalize()
    return plaintext.decode("utf-8").strip()


def _rpc(method: str, payload: dict, token: str, timeout: float = 15.0) -> dict:
    """Invoke a GrokBotService ConnectRPC JSON endpoint and return the parsed response.

    Purpose: Centralizes auth headers, Connect protocol headers, and HTTP error handling.
    Usage: data = _rpc("ListGrokBotTranscriptEntries", {"agentId": aid, "limit": 1}, token)
    Gotchas: Raises urllib.error.HTTPError or RuntimeError on non-200 or invalid JSON.
    """
    url = f"{GROKBOT_API_BASE}/{method}"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "Authorization": f"Bearer {token}",
            "x-cursor-client-type": "sand",
            "x-cursor-client-os": "darwin",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw) if raw else {}


def _decode_entry_body(raw_body: str) -> str:
    """Decode base64-encoded JSON transcript bodies to message.content when present.

    Purpose: Extracts plain text from GrokBot transcript entries that wrap message.content in base64 JSON.
    Usage: text = _decode_entry_body(entry["body"])
    Gotchas: Returns raw_body unchanged if it is not valid base64 JSON containing message.content.
    """
    try:
        decoded_bytes = base64.b64decode(raw_body.strip(), validate=True)
        parsed = json.loads(decoded_bytes.decode("utf-8"))
    except (binascii.Error, ValueError, UnicodeDecodeError, json.JSONDecodeError):
        return raw_body
    if isinstance(parsed, dict):
        message = parsed.get("message")
        if isinstance(message, dict) and isinstance(message.get("content"), str):
            return message["content"]
    return raw_body


def send_grokbot_message(agent_id: str, text: str, timeout: float = 120.0) -> str:
    """Send a message to a live Grok Bot agent and wait for its transcript reply.

    Purpose: Bridges bot-send --to grokbot/<alias> to GrokBotService without a CLI binary.
    Usage: reply = send_grokbot_message(agent_id, tagged_msg, timeout=120.0)
    Gotchas: Polls every 2.0s for a new send-message entry; raises TimeoutError on expiry.
    """
    token = get_grokbot_token()
    rpc_timeout = min(15.0, max(1.0, timeout))

    before_resp = _rpc("ListGrokBotTranscriptEntries", {"agentId": agent_id, "limit": 1}, token, timeout=rpc_timeout)
    before_entries = before_resp.get("entries") or []
    before_seq = max((int(e.get("seq", 0)) for e in before_entries), default=0)

    _rpc(
        "SendGrokBotUserMessage",
        {
            "agentId": agent_id,
            "messageId": str(uuid.uuid4()),
            "text": text,
            "sentAtMs": int(time.time() * 1000),
        },
        token,
        timeout=rpc_timeout,
    )

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        sleep_for = min(POLL_INTERVAL_SEC, max(0.0, deadline - time.monotonic()))
        if sleep_for > 0:
            time.sleep(sleep_for)
        remaining = max(1.0, deadline - time.monotonic())
        poll_resp = _rpc(
            "ListGrokBotTranscriptEntries",
            {"agentId": agent_id, "limit": 10},
            token,
            timeout=min(15.0, remaining),
        )
        entries = poll_resp.get("entries") or []
        outgoing_text = text.strip()
        matches: list[tuple[int, str]] = []
        for entry in entries:
            seq = int(entry.get("seq", 0))
            if seq <= before_seq or entry.get("entryKind") != "send-message":
                continue
            raw_body = entry.get("body")
            if not isinstance(raw_body, str):
                continue
            decoded_body = _decode_entry_body(raw_body).strip()
            if not decoded_body or decoded_body == outgoing_text:
                continue
            matches.append((seq, decoded_body))
        if matches:
            _, newest_body = max(matches, key=lambda item: item[0])
            return newest_body

    raise TimeoutError(f"grokbot adapter timed out after {timeout}s")
