import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { getSessionUser } from '../storage/authEngine.ts';

interface AuthedSocket extends WebSocket {
  userId?: number;
  username?: string;
  displayName?: string;
  spaceId?: number;
  isAlive?: boolean;
}

class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clientsByUser = new Map<number, Set<AuthedSocket>>();

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (req, socket, head) => {
      try {
        const pathname = new URL(req.url || '/', 'http://localhost').pathname;
        if (pathname !== '/ws') {
          return;
        }
        this.wss?.handleUpgrade(req, socket, head, (ws) => {
          this.wss?.emit('connection', ws, req);
        });
      } catch {
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws: AuthedSocket) => {
      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', async (raw) => {
        try {
          const payload = JSON.parse(raw.toString());
          if (payload.type === 'auth' && typeof payload.token === 'string') {
            const dbUser = await getSessionUser(payload.token);
            if (!dbUser || dbUser.isSuspended) {
              ws.close(4003, 'Suspended');
              return;
            }
            ws.userId = dbUser.id;
            ws.username = dbUser.username;
            ws.displayName = dbUser.displayName;
            if (!this.clientsByUser.has(dbUser.id)) {
              this.clientsByUser.set(dbUser.id, new Set());
            }
            this.clientsByUser.get(dbUser.id)!.add(ws);
            ws.send(JSON.stringify({ type: 'auth:ok', userId: dbUser.id }));
            this.broadcastAll({
              type: 'presence:online',
              userId: dbUser.id,
            });
            return;
          }

          if (!ws.userId) {
            return;
          }

          if (payload.type === 'typing' && Array.isArray(payload.recipientIds)) {
            this.sendToUsers(payload.recipientIds, {
              type: 'typing',
              conversationId: payload.conversationId,
              userId: ws.userId,
              displayName: ws.displayName,
              isTyping: Boolean(payload.isTyping),
            });
          } else if (payload.type === 'space:join' && typeof payload.spaceId === 'number') {
            const prevSpace = ws.spaceId;
            if (prevSpace && prevSpace !== payload.spaceId) {
              ws.spaceId = undefined;
              const prevCount = this.getSpaceViewerCount(prevSpace);
              this.broadcastSpace(prevSpace, {
                type: 'space:participant',
                spaceId: prevSpace,
                userId: ws.userId,
                displayName: ws.displayName,
                action: 'left',
                viewerCount: prevCount,
              });
              this.broadcastAll({ type: 'space:viewers', spaceId: prevSpace, viewerCount: prevCount });
            }
            ws.spaceId = payload.spaceId;
            const viewerCount = this.getSpaceViewerCount(payload.spaceId);
            this.broadcastSpace(payload.spaceId, {
              type: 'space:participant',
              spaceId: payload.spaceId,
              userId: ws.userId,
              displayName: ws.displayName,
              action: 'joined',
              viewerCount,
            });
            this.broadcastAll({
              type: 'space:viewers',
              spaceId: payload.spaceId,
              viewerCount,
            });
          } else if (payload.type === 'space:leave' && ws.spaceId) {
            const leftId = ws.spaceId;
            ws.spaceId = undefined;
            const viewerCount = this.getSpaceViewerCount(leftId);
            this.broadcastSpace(leftId, {
              type: 'space:participant',
              spaceId: leftId,
              userId: ws.userId,
              displayName: ws.displayName,
              action: 'left',
              viewerCount,
            });
            this.broadcastAll({
              type: 'space:viewers',
              spaceId: leftId,
              viewerCount,
            });
          } else if (
            payload.type === 'call:signal' &&
            typeof payload.targetUserId === 'number'
          ) {
            this.sendToUsers([payload.targetUserId], {
              type: 'call:signal',
              fromUserId: ws.userId,
              fromName: ws.displayName,
              callType: payload.callType || 'voice',
              signal: payload.signal,
            });
          }
        } catch {
          // Ignore malformed frames
        }
      });

      ws.on('close', () => {
        if (ws.userId) {
          const set = this.clientsByUser.get(ws.userId);
          if (set) {
            set.delete(ws);
            if (set.size === 0) {
              this.clientsByUser.delete(ws.userId);
            }
          }
        }
        if (ws.spaceId && ws.userId) {
          const leftId = ws.spaceId;
          ws.spaceId = undefined;
          const viewerCount = this.getSpaceViewerCount(leftId);
          this.broadcastSpace(leftId, {
            type: 'space:participant',
            spaceId: leftId,
            userId: ws.userId,
            displayName: ws.displayName,
            action: 'left',
            viewerCount,
          });
          this.broadcastAll({
            type: 'space:viewers',
            spaceId: leftId,
            viewerCount,
          });
        }
      });
    });

    const interval = setInterval(() => {
      if (!this.wss) return;
      this.wss.clients.forEach((client) => {
        const ws = client as AuthedSocket;
        if (ws.isAlive === false) {
          ws.terminate();
          return;
        }
        ws.isAlive = false;
        ws.ping();
      });
    }, 30000);

    this.wss.on('close', () => clearInterval(interval));
  }

  getSpaceViewerCount(spaceId: number): number {
    if (!this.wss) return 0;
    const uniqueUsers = new Set<number>();
    this.wss.clients.forEach((client) => {
      const ws = client as AuthedSocket;
      if (ws.readyState === WebSocket.OPEN && ws.spaceId === spaceId && ws.userId) {
        uniqueUsers.add(ws.userId);
      }
    });
    return uniqueUsers.size;
  }

  sendToUsers(userIds: number[], event: Record<string, unknown>) {
    const serialized = JSON.stringify(event);
    for (const uid of userIds) {
      const sockets = this.clientsByUser.get(uid);
      if (!sockets) continue;
      for (const sock of sockets) {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(serialized);
        }
      }
    }
  }

  broadcastSpace(spaceId: number, event: Record<string, unknown>) {
    if (!this.wss) return;
    const serialized = JSON.stringify(event);
    this.wss.clients.forEach((client) => {
      const ws = client as AuthedSocket;
      if (ws.readyState === WebSocket.OPEN && ws.spaceId === spaceId) {
        ws.send(serialized);
      }
    });
  }

  broadcastAll(event: Record<string, unknown>) {
    if (!this.wss) return;
    const serialized = JSON.stringify(event);
    this.wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    });
  }

  isUserOnline(userId: number): boolean {
    const set = this.clientsByUser.get(userId);
    return Boolean(set && set.size > 0);
  }
}

export const realtimeHub = new RealtimeHub();
