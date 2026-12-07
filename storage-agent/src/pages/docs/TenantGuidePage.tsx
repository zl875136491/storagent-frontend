import { useCallback, useEffect, useMemo, useState } from "react"
import { HardDrive, KeyRound, ShieldAlert } from "lucide-react"
import { fetchConsoleSession, type ConsoleAccount } from "@/api/virtualStorage"
import { useAuth, useReloadOnBackendChange } from "@/auth/AuthContext"
import { DocCodeBlock } from "@/components/docs/code"
import { useGoDoc } from "@/components/docs/nav-context"
import { DocHeading, DocNote, DocSteps, useRegisterToc } from "@/components/docs/primitives"
import {
  VsEndpointModules,
  VsEnvironmentTable,
  VsErrorTable,
  VsGuideHeader,
} from "@/components/docs/virtual-guide-view"
import {
  buildTenantGuideDownloadFilename,
  buildTenantGuideDownloadPath,
  BUILTIN_TENANT_GUIDE_ACCOUNTS,
  DEFAULT_TENANT_GUIDE_ACCOUNT,
  normalizeTenantGuideAccountSlug,
  TENANT_CHECKLIST,
  TENANT_ERROR_ROWS,
  TENANT_GUIDE_ENDPOINTS,
  TENANT_GUIDE_MODULES,
  TENANT_PYTHON_DEMO,
} from "@/pages/docs/tenant-guide-content"
import type { VsGuideAccountOption } from "@/pages/docs/virtual-guide-shared"

function formatAccountOptionLabel(displayName: string, slug: string): string {
  const cleanName = displayName.trim()
  if (!cleanName || cleanName.toLowerCase() === slug.toLowerCase()) {
    return cleanName || slug
  }
  return `${cleanName} (${slug})`
}

export default function TenantGuidePage() {
  const goDoc = useGoDoc()
  const { accessToken } = useAuth()
  const [remoteAccounts, setRemoteAccounts] = useState<ConsoleAccount[]>([])
  const [selectedAccount, setSelectedAccount] = useState(DEFAULT_TENANT_GUIDE_ACCOUNT)

  const loadAccounts = useCallback(async () => {
    if (!accessToken) return
    try {
      const session = await fetchConsoleSession(accessToken)
      setRemoteAccounts(session.accounts ?? [])
    } catch {
      setRemoteAccounts([])
    }
  }, [accessToken])

  useEffect(() => {
    if (!accessToken) return
    let active = true
    fetchConsoleSession(accessToken)
      .then((session) => {
        if (active) setRemoteAccounts(session.accounts ?? [])
      })
      .catch(() => {
        if (active) setRemoteAccounts([])
      })
    return () => {
      active = false
    }
  }, [accessToken])
  useReloadOnBackendChange(loadAccounts)

  const accountOptions = useMemo<VsGuideAccountOption[]>(() => {
    const accountMap = new Map<string, string>()
    for (const builtin of BUILTIN_TENANT_GUIDE_ACCOUNTS) {
      const slug = normalizeTenantGuideAccountSlug(builtin.slug)
      if (slug) accountMap.set(slug, builtin.label)
    }
    const visibleRemoteAccounts = accessToken ? remoteAccounts : []
    for (const account of visibleRemoteAccounts) {
      const slug = normalizeTenantGuideAccountSlug(account.public_account_id || account.app_name)
      if (!slug) continue
      accountMap.set(slug, formatAccountOptionLabel(account.display_name || slug, slug))
    }
    return [
      { value: DEFAULT_TENANT_GUIDE_ACCOUNT, label: "通用" },
      ...Array.from(accountMap, ([value, label]) => ({ value, label })),
    ]
  }, [accessToken, remoteAccounts])

  const activeAccount = accountOptions.some((option) => option.value === selectedAccount)
    ? selectedAccount
    : DEFAULT_TENANT_GUIDE_ACCOUNT

  const publicDownloadPath = buildTenantGuideDownloadPath(activeAccount)
  const downloadFilename = buildTenantGuideDownloadFilename(activeAccount)

  const toc = useMemo(
    () => [
      { id: "tenant-overview", title: "租户身份与鉴权约定", level: 2 as const },
      { id: "tenant-entrypoints", title: "服务入口与环境说明", level: 2 as const },
      { id: "tenant-rules", title: "上传与配额核心规则", level: 2 as const },
      ...TENANT_GUIDE_MODULES.flatMap((module) => [
        { id: `module-${module.id}`, title: module.title, level: 2 as const },
        ...TENANT_GUIDE_ENDPOINTS.filter((ep) => ep.module === module.id).map((ep) => ({
          id: ep.id,
          title: ep.summary,
          level: 3 as const,
        })),
      ]),
      { id: "tenant-python-demo", title: "完整 Python 客户端示例", level: 2 as const },
      { id: "tenant-errors", title: "错误码与验收清单", level: 2 as const },
    ],
    [],
  )
  useRegisterToc(toc)

  return (
    <div className="pb-10">
      <VsGuideHeader
        title="租户功能引导"
        lead={
          <>
            面向虚拟账号下游「租户使用者」的数据面接入文档，仅使用{" "}
            <code className="rounded bg-muted px-1 font-mono text-[11px]">X-API-Key</code> 完成对象上传、断点续传、
            列表、整对象/Range 下载与软删除恢复。若你是创建和管理租户的虚拟账号持有方，请查看
            <button
              type="button"
              onClick={() => goDoc("virtual-account-guide")}
              className="mx-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              虚拟账号功能引导
            </button>
            。
          </>
        }
        publicDownloadPath={publicDownloadPath}
        downloadFilename={downloadFilename}
        accountSelector={{
          value: activeAccount,
          options: accountOptions,
          onChange: setSelectedAccount,
          ariaLabel: "选择导出文档对应的虚拟账号",
        }}
      />

      <section id="tenant-overview" className="mt-8 scroll-m-24">
        <DocHeading id="tenant-overview-heading" level={2} className="mt-0">
          租户身份与鉴权约定
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          租户程序无需、也不能登录 Storagent 控制台。向所属虚拟账号业务方领取专属{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">TENANT_ID</code>（形如{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">tn_...</code>）与{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">TENANT_API_KEY</code>（形如{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">vst_...</code>）后即可对接文件数据面。
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border/70 p-3">
            <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">单一请求头鉴权</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              除健康检查外，全部数据面接口在 Header 携带 X-API-Key；不依赖 Authorization: Bearer。
            </p>
          </div>
          <div className="rounded-lg border border-border/70 p-3">
            <HardDrive className="h-4 w-4 text-sky-600 dark:text-sky-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">强命名空间隔离</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              object_key 与 object_id 按 tenant_id 隔离，密钥与路径中的 tenant_id 不匹配时立即返回 401。
            </p>
          </div>
          <div className="rounded-lg border border-border/70 p-3">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">密钥安全边界</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              明文 api_key 仅在创建或签发窗口显示一次，请注入服务端环境变量；虚拟账号 OAuth2 Token 不能充当租户 Key。
            </p>
          </div>
        </div>
      </section>

      <section id="tenant-entrypoints" className="mt-10 scroll-m-24">
        <DocHeading id="tenant-entrypoints-heading" level={2} className="mt-0">
          服务入口与环境说明
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          所有租户数据面接口统一位于{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">/api/virtual-storage/v1/tenants/{"{tenant_id}"}/...</code>
          。不要将控制台页面端口（18443 / 18088）当成 API 地址。
        </p>
        <VsEnvironmentTable />
      </section>

      <section id="tenant-rules" className="mt-10 scroll-m-24">
        <DocHeading id="tenant-rules-heading" level={2} className="mt-0">
          上传与配额核心规则
        </DocHeading>
        <DocSteps
          items={[
            {
              title: "初始化上传（POST .../uploads）",
              body: "传入 object_key、size_bytes 与可选 content_type。非空文件进入 uploading 并预留配额；size_bytes=0 时直接返回 state=completed，无需传分片或调用 complete。",
            },
            {
              title: "上传原始分片字节（PUT .../parts/{part_number}）",
              body: "part_number 从 1 开始，请求体直接放原始二进制字节（不是 multipart/form-data）。建议传入小写十六进制 X-Content-SHA256，校验失败会返回 409 CHECKSUM_MISMATCH。",
            },
            {
              title: "提交完成并轮询（POST .../complete → GET .../uploads/{upload_id}）",
              body: "complete 返回 HTTP 202 并进入 completing，由后台 Worker 基于对象存储已确认分片合并对象。请每隔约 1 秒轮询 GET 会话接口直至 state 变为 completed 后再下载。",
            },
            {
              title: "列举、Range 下载与软删除恢复",
              body: "GET .../objects 仅返回 active 对象（无回收站列表参数，请业务侧自行保留 object_id）。软删除后对象隐藏但默认 7 天物理清除前仍计入配额占用，未清除前可通过 restore 恢复。",
            },
          ]}
        />
        <DocNote>
          <strong className="text-foreground">重试与冻结提醒：</strong>
          网络失败或 <code className="font-mono text-[11px]">complete</code> 返回 202 后仍在{" "}
          <code className="font-mono text-[11px]">completing</code> 时，请沿用原{" "}
          <code className="font-mono text-[11px]">upload_id</code> 查询或补传，不要重复初始化同名会话（文件面不使用管理面的{" "}
          <code className="font-mono text-[11px]">Idempotency-Key</code>）。若租户被所属虚拟账号冻结，数据面写请求会返回{" "}
          <code className="font-mono text-[11px]">403 TENANT_FROZEN</code>。
        </DocNote>
      </section>

      <VsEndpointModules modules={TENANT_GUIDE_MODULES} endpoints={TENANT_GUIDE_ENDPOINTS} />

      <section id="tenant-python-demo" className="mt-12 scroll-m-24">
        <DocHeading id="tenant-python-demo-heading" level={2} className="mt-0">
          完整 Python 客户端示例
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          仅依赖 Python 3 标准库，覆盖健康检查、初始化上传、带 SHA-256 校验的分片上传、202 轮询完成、
          整对象下载、Range 206 下载、前缀列表以及软删除与恢复。
        </p>
        <DocCodeBlock
          className="mt-4"
          language="python"
          title="tenant_demo.py"
          code={TENANT_PYTHON_DEMO}
        />
      </section>

      <section id="tenant-errors" className="mt-12 scroll-m-24">
        <DocHeading id="tenant-errors-heading" level={2} className="mt-0">
          错误码与验收清单
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          数据面错误统一返回{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">{"{\"error_code\", \"message\"}"}</code>。
        </p>
        <VsErrorTable rows={TENANT_ERROR_ROWS} />

        <div className="mt-6 rounded-lg border border-border/70 bg-muted/20 p-4">
          <h3 className="text-sm font-semibold text-foreground">联调验收清单</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            {TENANT_CHECKLIST.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}
