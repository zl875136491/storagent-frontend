import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Connect, type Plugin } from "vite"
import {
  buildTenantGuideDownloadFilename,
  generateAppsTenantGuideMarkdown,
  generateTenantGuideAccountTemplateMarkdown,
  generateTenantGuideMarkdown,
  generateTenantGuideMarkdownForAccount,
} from "./src/pages/docs/tenant-guide-content.ts"
import { generateVirtualAccountGuideMarkdown } from "./src/pages/docs/virtual-account-guide-content.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const STATIC_PUBLIC_DOCS = [
  {
    fileName: "_public-docs/virtual-account-guide.md",
    render: generateVirtualAccountGuideMarkdown,
  },
  {
    fileName: "_public-docs/tenant-guide.md",
    render: generateTenantGuideMarkdown,
  },
  {
    fileName: "_public-docs/tenant-guide-apps.md",
    render: generateAppsTenantGuideMarkdown,
  },
  {
    fileName: "_public-docs/tenant-guide-account-template.md",
    render: generateTenantGuideAccountTemplateMarkdown,
  },
] as const

const TENANT_GUIDE_PATH_RE =
  /^\/docs\/tenant-guide\/(?:([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/)?get-markdown-latest(?:\.md)?$/

function resolvePublicDocResponse(
  rawUrl: string,
): { downloadName: string; content: string } | null {
  const url = new URL(rawUrl, "http://localhost")
  const pathname = url.pathname

  if (
    pathname === "/docs/virtual-account-guide/get-markdown-latest" ||
    pathname === "/docs/virtual-account-guide/get-markdown-latest.md"
  ) {
    return {
      downloadName: "storagent-virtual-account-guide-v1.md",
      content: generateVirtualAccountGuideMarkdown(),
    }
  }

  const tenantMatch = pathname.match(TENANT_GUIDE_PATH_RE)
  if (!tenantMatch) return null

  const accountParam =
    tenantMatch[1] ??
    url.searchParams.get("account") ??
    url.searchParams.get("virtual_account")
  return {
    downloadName: buildTenantGuideDownloadFilename(accountParam),
    content: generateTenantGuideMarkdownForAccount(accountParam),
  }
}

function registerPublicDocsMiddleware(middlewares: Connect.Server): void {
  middlewares.use((req, res, next) => {
    const doc = req.url ? resolvePublicDocResponse(req.url) : null
    if (!doc) {
      next()
      return
    }
    res.statusCode = 200
    res.setHeader("Content-Type", "text/markdown; charset=utf-8")
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0")
    res.setHeader("Content-Disposition", `attachment; filename="${doc.downloadName}"`)
    res.end(doc.content, "utf-8")
  })
}

function emitPublicDocsMarkdownPlugin(): Plugin {
  return {
    name: "emit-public-docs-markdown",
    configureServer(server) {
      registerPublicDocsMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      registerPublicDocsMiddleware(server.middlewares)
    },
    generateBundle() {
      for (const entry of STATIC_PUBLIC_DOCS) {
        this.emitFile({
          type: "asset",
          fileName: entry.fileName,
          source: entry.render(),
        })
      }
    },
  }
}

function parseServerListFromApiConfig(raw: string): string[] {
  const block = raw.match(/server_list\s*=\s*\[([\s\S]*?)\]/)
  if (!block) return []
  const inner = block[1]
  const urls: string[] = []
  for (const m of inner.matchAll(/"([^"]+)"/g)) {
    urls.push(m[1])
  }
  return urls
}

function normalizeEnvironmentServerList(values: unknown[]): string[] {
  if (values.length === 0) {
    throw new Error("STORAGENT_API_SERVERS must contain at least one URL")
  }

  const urls = values.map((value) => {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error("STORAGENT_API_SERVERS entries must be non-empty strings")
    }

    const url = value.trim()
    if (!/^https?:\/\//i.test(url) && !/^\/server\/[a-z0-9-]+$/i.test(url)) {
      throw new Error(`STORAGENT_API_SERVERS entry must use http(s) or a /server/{region} gateway path: ${url}`)
    }
    return url
  })

  return [...new Set(urls)]
}

function parseServerListFromEnvironment(raw: string | undefined): string[] | null {
  const value = raw?.trim()
  if (!value) return null

  if (value.startsWith("[")) {
    let parsed: unknown
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new Error("STORAGENT_API_SERVERS is not a valid JSON array")
    }

    if (!Array.isArray(parsed)) {
      throw new Error("STORAGENT_API_SERVERS JSON value must be an array")
    }
    return normalizeEnvironmentServerList(parsed)
  }

  return normalizeEnvironmentServerList(value.split(","))
}

function loadServerList(): string[] {
  const environmentServers = parseServerListFromEnvironment(
    process.env.STORAGENT_API_SERVERS,
  )
  if (environmentServers) return environmentServers

  const configPath = path.resolve(__dirname, "../api.config")
  try {
    const raw = fs.readFileSync(configPath, "utf-8")
    return parseServerListFromApiConfig(raw)
  } catch {
    return []
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), emitPublicDocsMarkdownPlugin()],
  define: {
    __SERVER_LIST__: JSON.stringify(loadServerList()),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // 将仅被懒加载页面引用的重库拆为独立 chunk，便于长期缓存与按需加载。
        // 这些包没有被首屏/登录页引用，因此不会被迫提前加载。
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return
          if (id.includes("echarts") || id.includes("zrender")) return "vendor-echarts"
          if (
            id.includes("highlight.js") ||
            id.includes("rehype-highlight") ||
            id.includes("lowlight")
          ) {
            return "vendor-highlight"
          }
          if (id.includes("@visx")) return "vendor-visx"
        },
      },
    },
  },
})
