import { useRef, useState, type ReactNode } from "react"
import { Check, ChevronDown, Copy, Download } from "lucide-react"
import { copyTextToClipboard } from "@/lib/copy-to-clipboard"
import { cn } from "@/lib/utils"
import { ApiEndpoint, ApiParamTable } from "@/components/docs/api"
import { DocCodeBlock, DocCodeTabs } from "@/components/docs/code"
import { DocHeading, DocLead, DocNote, DocTitle } from "@/components/docs/primitives"
import {
  groupVsEndpoints,
  VS_ENV_ROWS,
  VS_EXAMPLE_META,
  type VsErrorRow,
  type VsGuideAccountOption,
  type VsGuideEndpoint,
  type VsGuideExampleVariant,
  type VsGuideModule,
} from "@/pages/docs/virtual-guide-shared"

const VARIANT_ORDER: VsGuideExampleVariant[] = ["http", "curl", "python"]

export function VsGuideHeader({
  title,
  badge = "v1",
  lead,
  publicDownloadPath,
  downloadFilename,
  downloadLabel = "下载 Markdown 接入文档",
  accountSelector,
}: {
  title: string
  badge?: string
  lead: ReactNode
  publicDownloadPath: string
  downloadFilename: string
  downloadLabel?: string
  accountSelector?: {
    value: string
    options: readonly VsGuideAccountOption[]
    onChange: (value: string) => void
    ariaLabel?: string
  }
}) {
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const copied = copiedPath === publicDownloadPath

  const handleCopyLink = async () => {
    const targetPath = publicDownloadPath
    const absoluteUrl = `${window.location.origin}${targetPath}`
    const ok = await copyTextToClipboard(absoluteUrl)
    if (!ok) return
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    setCopiedPath(targetPath)
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedPath((current) => (current === targetPath ? null : current))
      copyTimerRef.current = null
    }, 1600)
  }

  return (
    <div className="flex flex-col gap-5 border-b border-border/70 pb-6 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <DocTitle>{title}</DocTitle>
          <span className="inline-flex h-6 items-center rounded-full bg-primary/10 px-2.5 text-xs font-semibold text-primary">
            {badge}
          </span>
        </div>
        <DocLead>{lead}</DocLead>
      </div>
      <div className="inline-flex h-9 shrink-0 self-start items-stretch divide-x divide-border overflow-hidden rounded-md border border-border bg-background">
        {accountSelector ? (
          <div className="relative flex items-center">
            <select
              aria-label={accountSelector.ariaLabel ?? "选择文档版本"}
              data-testid="vs-guide-account-select"
              value={accountSelector.value}
              onChange={(event) => accountSelector.onChange(event.target.value)}
              className="h-full max-w-[11rem] cursor-pointer appearance-none bg-transparent pl-3 pr-7 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            >
              {accountSelector.options.map((option) => (
                <option
                  key={option.value}
                  value={option.value}
                  className="bg-background text-foreground"
                >
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden
            />
          </div>
        ) : null}
        <button
          type="button"
          data-testid="vs-guide-copy-link"
          onClick={() => void handleCopyLink()}
          className="group/copy inline-flex h-full cursor-pointer items-center justify-center px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
          aria-label="复制直链"
          title={`复制免登录下载直链：${publicDownloadPath}`}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />
          ) : (
            <Copy
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover/copy:text-foreground"
              aria-hidden
            />
          )}
          <span
            data-testid="vs-guide-copy-text"
            className={cn(
              "overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-200 ease-out",
              copied
                ? "ml-1.5 max-w-14 opacity-100"
                : "ml-0 max-w-0 opacity-0 group-hover/copy:ml-1.5 group-hover/copy:max-w-12 group-hover/copy:opacity-100 group-focus-visible/copy:ml-1.5 group-focus-visible/copy:max-w-12 group-focus-visible/copy:opacity-100",
            )}
          >
            {copied ? "已复制" : "直链"}
          </span>
        </button>
        <a
          href={publicDownloadPath}
          download={downloadFilename}
          data-testid="vs-guide-download-link"
          className="group/dl inline-flex h-full items-center justify-center px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
          aria-label={downloadLabel}
          title={downloadLabel}
        >
          <Download
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover/dl:text-foreground"
            aria-hidden
          />
          <span
            data-testid="vs-guide-download-text"
            className="ml-0 max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-[max-width,opacity,margin] duration-200 ease-out group-hover/dl:ml-1.5 group-hover/dl:max-w-12 group-hover/dl:opacity-100 group-focus-visible/dl:ml-1.5 group-focus-visible/dl:max-w-12 group-focus-visible/dl:opacity-100"
          >
            下载
          </span>
        </a>
      </div>
    </div>
  )
}

export function VsEnvironmentTable() {
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-lg border border-border/70">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border/70 bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">环境</th>
              <th className="px-3 py-2 font-medium">VS_BASE_URL</th>
              <th className="px-3 py-2 font-medium">健康检查</th>
              <th className="px-3 py-2 font-medium">说明</th>
            </tr>
          </thead>
          <tbody>
            {VS_ENV_ROWS.map((row) => (
              <tr key={row.env} className="border-b border-border/50 last:border-b-0">
                <td className="px-3 py-2 font-medium text-foreground">{row.env}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-foreground break-all">{row.baseUrl}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-foreground break-all">{row.healthPath}</td>
                <td className="px-3 py-2 leading-relaxed text-muted-foreground">{row.tlsNote}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DocNote>
        <strong className="text-foreground">端口与 TLS 约定：</strong>
        测试环境 8443 端口仅接受 TLS（明文 HTTP 会被断开）；自签证书仅允许在 <code className="font-mono text-[11px]">10.32.12.110</code> /{" "}
        <code className="font-mono text-[11px]">10.32.12.111</code> 联调时跳过校验证书（<code className="font-mono text-[11px]">curl -k</code>），
        <strong className="text-foreground">生产环境严禁关闭证书校验</strong>。
      </DocNote>
    </>
  )
}

export function VsEndpointModules({
  modules,
  endpoints,
}: {
  modules: readonly VsGuideModule[]
  endpoints: readonly VsGuideEndpoint[]
}) {
  const groups = groupVsEndpoints(modules, endpoints)

  return (
    <>
      {groups.map((module) => (
        <section key={module.id} id={`module-${module.id}`} className="mt-12 scroll-m-24">
          <DocHeading id={`module-${module.id}-heading`} level={2} className="mt-0">
            {module.title}
          </DocHeading>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{module.description}</p>
          {module.endpoints.map((endpoint) => {
            const tabs = VARIANT_ORDER
              .filter((variant) => endpoint.examples[variant])
              .map((variant) => ({
                id: variant,
                label: VS_EXAMPLE_META[variant].label,
                language: VS_EXAMPLE_META[variant].language,
                code: endpoint.examples[variant]!,
              }))

            return (
              <ApiEndpoint
                key={endpoint.id}
                id={endpoint.id}
                method={endpoint.method}
                path={endpoint.path}
                summary={endpoint.summary}
                headingLevel={3}
              >
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{endpoint.description}</p>
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">鉴权</span>
                  {endpoint.authBadge}
                </div>

                {endpoint.params.map((section) => (
                  <ApiParamTable
                    key={section.title}
                    title={section.title}
                    rows={section.rows}
                    headingLevel={4}
                  />
                ))}

                {endpoint.notes?.length ? (
                  <div className="mt-4 border-l-2 border-amber-500/70 pl-3 text-xs leading-relaxed text-muted-foreground">
                    {endpoint.notes.map((note) => (
                      <p key={note} className="mt-1 first:mt-0">
                        {note}
                      </p>
                    ))}
                  </div>
                ) : null}

                <div className="mt-4 space-y-3">
                  {tabs.length > 0 ? <DocCodeTabs tabs={tabs} /> : null}
                  {endpoint.response ? (
                    <DocCodeBlock
                      language="json"
                      title={endpoint.responseTitle || "Response 200"}
                      code={endpoint.response}
                    />
                  ) : null}
                </div>
              </ApiEndpoint>
            )
          })}
        </section>
      ))}
    </>
  )
}

export function VsErrorTable({ rows }: { rows: readonly VsErrorRow[] }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-border/70 bg-muted/40 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">错误码 / 状态</th>
            <th className="whitespace-nowrap px-3 py-2 font-medium">HTTP</th>
            <th className="px-3 py-2 font-medium">含义</th>
            <th className="px-3 py-2 font-medium">建议处理</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([code, status, meaning, action]) => (
            <tr key={`${code}-${status}`} className="border-b border-border/50 last:border-b-0">
              <td className="px-3 py-2 font-mono text-[11px] text-foreground break-all">{code}</td>
              <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-foreground">{status}</td>
              <td className="px-3 py-2 leading-relaxed text-foreground">{meaning}</td>
              <td className="px-3 py-2 leading-relaxed text-muted-foreground">{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
