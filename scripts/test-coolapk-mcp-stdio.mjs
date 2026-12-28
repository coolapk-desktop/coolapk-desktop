import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveConfigPath } from './coolapk-mcp-stdio.mjs';

const BRIDGE_PATH = fileURLToPath(new URL('./coolapk-mcp-stdio.mjs', import.meta.url));

function runBridge(lines, envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BRIDGE_PATH], {
      env: { ...process.env, NO_PROXY: '127.0.0.1,localhost,::1', ...envOverrides },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('bridge timed out'));
    }, 8000);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const messages = stdout.trim() ? stdout.trim().split('\n').map((line) => JSON.parse(line)) : [];
      resolve({ code, stderr, messages });
    });
    child.stdin.end(`${lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')}\n`);
  });
}

function byId(messages, id) {
  return messages.find((message) => message.id === id);
}

async function getUnusedLocalPort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('resolveConfigPath 按平台与环境变量解析 agent-bridge.json 路径', () => {
  assert.equal(
    resolveConfigPath({ COOLAPK_AGENT_BRIDGE_CONFIG: ' /custom/agent-bridge.json ' }, 'linux', '/home/u'),
    '/custom/agent-bridge.json',
  );
  assert.equal(
    resolveConfigPath({ APPDATA: 'C:\\Users\\demo\\AppData\\Roaming' }, 'win32', 'C:\\Users\\demo'),
    'C:\\Users\\demo\\AppData\\Roaming\\com.coolapk.desktop\\agent-bridge.json',
  );
  assert.equal(resolveConfigPath({}, 'win32', 'C:\\Users\\demo'), '');
  assert.equal(
    resolveConfigPath({}, 'darwin', '/Users/demo'),
    '/Users/demo/Library/Application Support/com.coolapk.desktop/agent-bridge.json',
  );
  assert.equal(
    resolveConfigPath({ XDG_DATA_HOME: '/xdg/data' }, 'linux', '/home/demo'),
    '/xdg/data/com.coolapk.desktop/agent-bridge.json',
  );
  assert.equal(
    resolveConfigPath({}, 'linux', '/home/demo'),
    '/home/demo/.local/share/com.coolapk.desktop/agent-bridge.json',
  );
});

test('配置文件缺失或未开启 MCP 时正常握手并返回空工具列表', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coolapk-mcp-stdio-'));
  const cfgPath = path.join(dir, 'agent-bridge.json');
  try {
    const missing = await runBridge(
      [
        { jsonrpc: '2.0', id: 1, method: 'server/discover', params: {} },
        { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
        { jsonrpc: '2.0', id: 4, method: 'ping', params: {} },
        { jsonrpc: '2.0', id: 5, method: 'resources/list', params: {} },
        { jsonrpc: '2.0', id: 6, method: 'prompts/list', params: {} },
        { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'coolapk_health', arguments: {} } },
        '{bad json',
        '[]',
      ],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(missing.code, 0);
    assert.equal(missing.stderr, '');
    assert.equal(missing.messages.length, 9);
    assert.equal(byId(missing.messages, 1).error.code, -32601);
    assert.equal(byId(missing.messages, 2).result.protocolVersion, '2024-11-05');
    assert.equal(byId(missing.messages, 2).result.serverInfo.name, 'coolapk-desktop');
    assert.deepEqual(byId(missing.messages, 2).result.capabilities, { tools: { listChanged: false } });
    assert.deepEqual(byId(missing.messages, 3).result, { tools: [] });
    assert.deepEqual(byId(missing.messages, 4).result, {});
    assert.deepEqual(byId(missing.messages, 5).result, { resources: [] });
    assert.deepEqual(byId(missing.messages, 6).result, { prompts: [] });
    assert.equal(byId(missing.messages, 7).error.code, -32001);
    assert.ok(missing.messages.some((message) => message.error?.code === -32700));
    assert.ok(missing.messages.some((message) => message.error?.code === -32600));

    fs.writeFileSync(cfgPath, JSON.stringify({ mcp_enabled: false, mcp_port: 47654, token: 'tok' }));
    const disabled = await runBridge(
      [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2099-01-01' } }],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(disabled.messages[0].result.protocolVersion, '2025-06-18');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('桌面端端口未监听时优雅降级为离线握手', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coolapk-mcp-stdio-'));
  const cfgPath = path.join(dir, 'agent-bridge.json');
  try {
    const unusedPort = await getUnusedLocalPort();
    fs.writeFileSync(cfgPath, JSON.stringify({ mcp_enabled: true, mcp_port: unusedPort, token: 'tok' }));
    const res = await runBridge(
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      ],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(res.code, 0);
    assert.equal(byId(res.messages, 1).result.protocolVersion, '2025-06-18');
    assert.deepEqual(byId(res.messages, 2).result, { tools: [] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('鉴权失败或配置非法时仍返回 -32001 且不泄露 token', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coolapk-mcp-stdio-'));
  const cfgPath = path.join(dir, 'agent-bridge.json');
  const server = http.createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unauthorized' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    fs.writeFileSync(cfgPath, JSON.stringify({ mcp_enabled: true, mcp_port: port, token: 'secret-tok-123' }));
    const authRes = await runBridge(
      [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(authRes.messages[0].error.code, -32001);
    assert.ok(!JSON.stringify(authRes.messages[0]).includes('secret-tok-123'));

    fs.writeFileSync(cfgPath, JSON.stringify({ mcp_enabled: true, mcp_port: 99999, token: 'secret-tok-123' }));
    const badCfg = await runBridge(
      [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(badCfg.messages[0].error.code, -32001);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('桌面端在线时带 Bearer token 原样透传请求与响应', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coolapk-mcp-stdio-'));
  const cfgPath = path.join(dir, 'agent-bridge.json');
  let seenAuth = '';
  const server = http.createServer((req, res) => {
    seenAuth = req.headers.authorization || '';
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const request = JSON.parse(body);
      if (request.id === undefined) {
        res.writeHead(202);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (request.method === 'initialize') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: request.id,
          result: {
            protocolVersion: '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'coolapk-desktop', version: 'live-test' },
          },
        }));
        return;
      }
      res.end(JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        result: { tools: [{ name: 'coolapk_health', description: 'ok', inputSchema: { type: 'object' } }] },
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    fs.writeFileSync(cfgPath, JSON.stringify({ mcp_enabled: true, mcp_port: port, token: 'live-tok' }));
    const res = await runBridge(
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      ],
      { COOLAPK_AGENT_BRIDGE_CONFIG: cfgPath },
    );
    assert.equal(res.code, 0);
    assert.equal(seenAuth, 'Bearer live-tok');
    assert.equal(res.messages.length, 2);
    assert.equal(byId(res.messages, 1).result.serverInfo.version, 'live-test');
    assert.equal(byId(res.messages, 2).result.tools[0].name, 'coolapk_health');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
