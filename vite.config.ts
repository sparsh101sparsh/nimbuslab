import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

function localVercelApiPlugin(): Plugin {
  return {
    name: 'nimbuslab-local-vercel-api',
    configureServer(server) {
      const env = loadEnv('development', process.cwd(), '');
      for (const [k, v] of Object.entries(env)) {
        if (!process.env[k]) {
          process.env[k] = v;
        }
      }

      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const rawUrl = req.url || '/';
        const parsed = new URL(rawUrl, 'http://localhost:5173');
        const pathname = parsed.pathname;

        if (pathname !== '/health' && !pathname.startsWith('/api/')) {
          next();
          return;
        }

        let modulePath: string | null = null;
        const query: Record<string, string> = {};
        parsed.searchParams.forEach((v, k) => {
          query[k] = v;
        });

        if (pathname === '/health' || pathname === '/api/health') {
          modulePath = '/api/health.ts';
        } else if (pathname === '/api/me') {
          modulePath = '/api/me.ts';
        } else if (pathname === '/api/hosts') {
          modulePath = '/api/hosts/index.ts';
        } else if (pathname === '/api/hosts/consolidate') {
          modulePath = '/api/hosts/consolidate.ts';
        } else if (pathname === '/api/hosts/power') {
          modulePath = '/api/hosts/power.ts';
        } else if (pathname === '/api/hosts/snapshots') {
          modulePath = '/api/hosts/snapshots.ts';
        } else if (pathname === '/api/vms') {
          modulePath = '/api/vms/index.ts';
        } else if (pathname.startsWith('/api/vms/')) {
          modulePath = '/api/vms/[id].ts';
          query.id = pathname.slice('/api/vms/'.length);
        } else if (pathname === '/api/tenants') {
          modulePath = '/api/tenants/index.ts';
        } else if (/^\/api\/tenants\/[^/]+\/bill$/.test(pathname)) {
          modulePath = '/api/tenants/[id]/bill.ts';
          query.id = pathname.split('/')[3];
        } else if (pathname === '/api/events') {
          modulePath = '/api/events/index.ts';
        } else if (pathname === '/api/settings') {
          modulePath = '/api/settings/index.ts';
        }

        if (!modulePath) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `Route not found: ${pathname}` }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(chunks).toString('utf8');
          let parsedBody: unknown = undefined;
          if (rawBody) {
            try {
              parsedBody = JSON.parse(rawBody);
            } catch {
              parsedBody = rawBody;
            }
          }

          const mod = await server.ssrLoadModule(modulePath);
          const handler = mod.default;

          const origSetHeader = res.setHeader.bind(res);
          const mockReq = Object.assign(req, { query, body: parsedBody });
          const mockRes = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return mockRes;
            },
            setHeader(name: string, value: string | number | readonly string[]) {
              origSetHeader(name, value);
              return mockRes;
            },
            json(payload: unknown) {
              if (!res.headersSent) {
                origSetHeader('Content-Type', 'application/json');
              }
              res.end(JSON.stringify(payload));
              return mockRes;
            },
            send(payload: unknown) {
              res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
              return mockRes;
            },
          });

          await handler(mockReq, mockRes);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Internal server error',
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localVercelApiPlugin()],
  resolve: {
    alias: {
      '@lib': path.resolve(__dirname, 'lib'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ['recharts'],
          supabase: ['@supabase/supabase-js'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
