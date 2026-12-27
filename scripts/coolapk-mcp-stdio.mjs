#!/usr/bin/env node
// Coolapk Desktop 的本地 MCP 端点是无状态的 Streamable HTTP 服务，随桌面端进程启停。
// 本脚本在每次调用时动态读取 agent-bridge.json（重启换端口或轮换 token 无需改客户端配置）；
// 桌面端未运行或未开启 MCP 时正常完成握手并返回空工具列表，避免 AI 客户端启动报错，
// 而鉴权失败、HTTP 异常或非法配置仍会返回 -32001。
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const APP_IDENTIFIER = 'com.coolapk.desktop';
const CONFIG_FILE_NAME = 'agent-bridge.json';
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const META_METHODS = new Set(['initialize', 'ping', 'tools/list', 'resources/list', 'prompts/list']);
const OFFLINE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT']);
const UNAVAILABLE_MESSAGE =
  '请确认酷安桌面版正在运行，设置中的本地 Agent 接口与 MCP 服务已开启。写入超时请先核对结果。';

export function resolveConfigPath(
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
) {
  const override = env.COOLAPK_AGENT_BRIDGE_CONFIG?.trim();
  if (override) return override;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') {
    if (!env.APPDATA) return '';
    return pathMod.join(env.APPDATA, APP_IDENTIFIER, CONFIG_FILE_NAME);
  }
  if (platform === 'darwin') {
    return pathMod.join(home, 'Library', 'Application Support', APP_IDENTIFIER, CONFIG_FILE_NAME);
  }
  const dataHome = env.XDG_DATA_HOME?.trim() || pathMod.join(home, '.local', 'share');
  return pathMod.join(dataHome, APP_IDENTIFIER, CONFIG_FILE_NAME);
}

export function isOfflineError(error) {
  const code = error?.cause?.code ?? error?.code;
  if (OFFLINE_CODES.has(code)) return true;
  const errors = error?.cause?.errors;
  return Array.isArray(errors) && errors.length > 0 && errors.every((e) => OFFLINE_CODES.has(e?.code));
}

export function offlineReply(request) {
  switch (request.method) {
    case 'initialize': {
      const requested = request.params?.protocolVersion;
      const protocolVersion = PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
      return {
        jsonrpc: '2.0',
        id: request.id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'coolapk-desktop', title: '酷安桌面端本地接口', version: 'offline-bridge' },
          instructions:
            '酷安桌面版当前未运行或本地 MCP 服务未开启，暂不暴露工具。请先启动酷安桌面版并在设置中开启本地 Agent 接口与 MCP 服务，然后新开会话或重连该 MCP。',
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id: request.id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id: request.id, result: { tools: [] } };
    case 'resources/list':
      return { jsonrpc: '2.0', id: request.id, result: { resources: [] } };
    case 'prompts/list':
      return { jsonrpc: '2.0', id: request.id, result: { prompts: [] } };
    case 'tools/call':
      return { jsonrpc: '2.0', id: request.id, error: { code: -32001, message: UNAVAILABLE_MESSAGE } };
    default:
      return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: '不支持的方法' } };
  }
}

export async function sendLine(line, configPath = resolveConfigPath()) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } };
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const notify = request.id === undefined;
  let offline = false;
  try {
    if (!configPath) throw new Error('Missing config path');
    let rawConfig;
    try {
      rawConfig = await fs.readFile(configPath, 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') {
        offline = true;
        throw error;
      }
      throw error;
    }
    const { mcp_enabled: mcpEnabled, mcp_port: mcpPort, token } = JSON.parse(rawConfig);
    if (mcpEnabled === false || mcpEnabled === undefined) {
      offline = true;
      throw new Error('Disabled');
    }
    if (
      mcpEnabled !== true ||
      !Number.isInteger(mcpPort) ||
      mcpPort < 1 ||
      mcpPort > 65535 ||
      typeof token !== 'string' ||
      !token
    ) {
      throw new Error('Unavailable');
    }
    const timeoutMs = META_METHODS.has(request.method) ? 3000 : 120000;
    let response;
    try {
      response = await fetch(`http://127.0.0.1:${mcpPort}/mcp`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: line,
      });
    } catch (error) {
      if (isOfflineError(error)) offline = true;
      throw error;
    }
    if (notify) {
      await response.body?.cancel();
      return;
    }
    if (!response.ok) throw new Error('HTTP error');
    const result = await response.json();
    if (
      result.jsonrpc !== '2.0' ||
      result.id !== request.id ||
      (!('result' in result) && !result.error)
    ) {
      throw new Error('Invalid response');
    }
    return result;
  } catch {
    if (notify) return;
    if (offline) return offlineReply(request);
    // 错误消息绝不携带 token、原始 HTTP 诊断或请求内容。
    return { jsonrpc: '2.0', id: request.id, error: { code: -32001, message: UNAVAILABLE_MESSAGE } };
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on('line', async (line) => {
    if (!line.trim()) return;
    const reply = await sendLine(line);
    if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
  });
}
