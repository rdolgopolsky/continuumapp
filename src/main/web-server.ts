import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCore } from './core';

const types: Record<string,string> = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',ttf:'font/ttf',woff2:'font/woff2'};

function reply(response:ServerResponse,status:number,data?:unknown) {
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  response.end(data === undefined ? '' : JSON.stringify(data));
}

async function body(request:IncomingMessage) {
  const chunks:Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    const chunk = Buffer.from(part as Uint8Array);
    size += chunk.length;
    if (size > 8*1024*1024) throw new Error('Запит завеликий.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

function equal(provided:string,expected:string) {
  const value = Buffer.from(provided);
  const key = Buffer.from(expected);
  return value.length === key.length && timingSafeEqual(value,key);
}

export async function startWeb(directory:string,renderer:string,port=32147) {
  const launchKey = randomBytes(32).toString('hex');
  const sessions = new Map<string,number>();
  const clients = new Set<ServerResponse>();
  let keyUsed = false;
  const keyExpires = Date.now()+15*60000;
  let origin = '';
  const core = createCore({
    directory,directPaths:true,
    publish(channel,value) {
      const event = 'event: '+channel+'\ndata: '+JSON.stringify(value)+'\n\n';
      for (const client of clients) if (client.writableLength < 1024*1024) client.write(event); else client.destroy();
    },
    notify() {},
    clearNotifications() {},
    async confirm() { return false; },
    async pick() { return []; },
    async exportFile(filename,content) { return {filename,content}; },
    async exportBinaryFile(filename,base64) { return {filename,base64}; },
  });
  const server = createServer((request,response) => {
    void handle(request,response).catch(error => {
      if (response.headersSent) response.destroy();
      else reply(response,400,{error:error instanceof Error ? error.message : 'Помилка запиту.'});
    });
  });

  async function handle(request:IncomingMessage,response:ServerResponse) {
    response.setHeader('Cache-Control','no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('X-Frame-Options','DENY');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if (request.socket.remoteAddress !== '127.0.0.1' || request.headers.host !== new URL(origin).host) return reply(response,403);
    const url = new URL(request.url ?? '/',origin);
    if (url.origin !== origin) return reply(response,403);
    const pathname = url.pathname;
    if (request.method === 'GET' && (pathname === '/' || /^\/assets\/[\w.-]+$/u.test(pathname))) {
      const file = pathname === '/' ? 'index.html' : pathname.slice(1);
      const type = types[file.split('.').at(-1) ?? ''];
      if (!type) return reply(response,404);
      const content = await readFile(join(renderer,file)).catch(() => null);
      if (!content) return reply(response,404);
      response.writeHead(200,{'Content-Type':type}).end(content);
      return;
    }
    if (!pathname.startsWith('/api/')) return reply(response,404);
    const cookie = request.headers.cookie?.match(/(?:^|;\s*)continuum_session=([a-f0-9]{64})(?:;|$)/u)?.[1] ?? '';
    const authorized = (sessions.get(cookie) ?? 0) > Date.now();
    if (pathname === '/api/events' && request.method === 'GET') {
      if (!authorized || request.headers['sec-fetch-site'] !== 'same-origin' || clients.size >= 8) return reply(response,403);
      request.socket.setNoDelay(true);
      response.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive','X-Accel-Buffering':'no'});
      response.write(': connected\n\n');
      clients.add(response);
      const pulse = setInterval(() => {
        if ((sessions.get(cookie) ?? 0) <= Date.now()) response.end();
        else response.write(': pulse\n\n');
      },20000);
      response.on('close',() => {clearInterval(pulse);clients.delete(response);});
      return;
    }
    if (request.method !== 'POST' || request.headers.origin !== origin || request.headers['x-continuum-request'] !== '1' || request.headers['content-type'] !== 'application/json') return reply(response,403);
    if (pathname === '/api/session') {
      if (authorized) return reply(response,200);
      if (keyUsed || Date.now() > keyExpires) return reply(response,403);
      const data = await body(request);
      if (keyUsed || typeof data !== 'string' || !equal(data,launchKey)) return reply(response,403);
      keyUsed = true;
      const token = randomBytes(32).toString('hex');
      sessions.set(token,Date.now()+12*3600000);
      response.setHeader('Set-Cookie','continuum_session='+token+'; HttpOnly; SameSite=Strict; Secure; Path=/api; Max-Age=43200');
      return reply(response,200);
    }
    if (!authorized) return reply(response,401,{error:'Потрібне посилання запуску Continuum.'});
    const method = pathname.slice('/api/'.length);
    if (!core.channels.includes(method)) return reply(response,404);
    const data = await body(request);
    const result = await core.invoke(method,data === null ? undefined : data);
    reply(response,200,result);
  }

  try {
    await new Promise<void>((resolve,reject) => {
      server.once('error',reject);
      server.listen(port,'127.0.0.1',() => {server.off('error',reject);resolve();});
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Локальна адреса недоступна.');
    origin = 'http://127.0.0.1:'+address.port;
    core.start();
  } catch (error) {
    server.close();
    await core.close();
    throw error;
  }

  let closing:Promise<void>|undefined;
  return {origin,url:origin+'/#'+launchKey,close() {
    closing ??= (async () => {
      sessions.clear();
      for (const client of clients) client.end();
      server.close();
      await core.close();
      server.closeAllConnections();
    })();
    return closing;
  }};
}

