import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Database, Eye, File, KeyRound, Loader2, Plus, Search, ShieldAlert, SlidersHorizontal, Snowflake, Trash2 } from "lucide-react"
import {
  consoleTenantAction,
  createConsoleTenant,
  fetchConsoleKeys,
  fetchConsoleOperation,
  fetchConsoleSession,
  fetchConsoleTenants,
  issueConsoleKey,
  listTenantObjects,
  revokeConsoleKey,
  updateConsoleAccountQuota,
  updateConsoleQuota,
  type ConsoleAccount,
  type ConsoleSession,
  type TenantCreateResult,
  type TenantKeyMeta,
  VirtualStorageApiError,
  type VirtualTenant,
} from "../../api/virtualStorage"
import { showSuccessToast } from "../../api/toast"
import { useAuth } from "../../auth/AuthContext"
import { Modal } from "../../components/Modal"
import { AccountQuotaModal, DualQuotaInputs } from "../../components/virtual/VirtualQuotaComponents"
import { Button } from "../../components/ui/button"
import { Input } from "../../components/ui/input"
import { Label } from "../../components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../components/ui/table"
import { formatDateTime } from "../../lib/format"
import { useDocumentTitle } from "../../lib/useDocumentTitle"
import {
  accountOccupiedObjects,
  composeBytes,
  decomposeBytes,
  formatObjectCount,
  formatQuotaBytes,
  parseQuotaObjects,
  QUOTA_UNIT_BYTES,
  quotaPercent,
  suggestQuotaObjects,
  type QuotaUnit,
} from "../../lib/virtualQuota"

const PAGE_SIZES = [25, 50, 100] as const
const STATE_LABEL: Record<string, string> = {
  active: "活跃",
  frozen: "冻结",
  retiring: "注销中",
  purge_pending: "清除中",
  retired: "已注销",
}

function occupiedBytes(tenant: VirtualTenant): number {
  return tenant.quota_bytes_used + tenant.quota_bytes_reserved + tenant.quota_bytes_trashed
}

function occupiedObjects(tenant: VirtualTenant): number {
  return tenant.quota_objects_used + tenant.quota_objects_reserved + tenant.quota_objects_trashed
}

function messageOf(error: unknown): string {
  if (error instanceof VirtualStorageApiError) return `HTTP ${error.status} ${error.message}`
  if (error instanceof Error) return error.message
  return "请求失败"
}

export default function TenantManagePage() {
  useDocumentTitle("虚拟存储租户管理")
  const { accessToken } = useAuth()
  const [session, setSession] = useState<ConsoleSession | null>(null)
  const [accountId, setAccountId] = useState("")
  const [tenants, setTenants] = useState<VirtualTenant[]>([])
  const [loadingSession, setLoadingSession] = useState(true)
  const [loadingTenants, setLoadingTenants] = useState(false)
  const [error, setError] = useState("")
  const [progress, setProgress] = useState("")
  const [filter, setFilter] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(50)
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [issuedKey, setIssuedKey] = useState<TenantCreateResult | null>(null)
  const [heldKey, setHeldKey] = useState("")
  const [detail, setDetail] = useState<VirtualTenant | null>(null)
  const [detailTab, setDetailTab] = useState<"quota" | "access">("quota")
  const [keys, setKeys] = useState<TenantKeyMeta[]>([])
  const [quotaAmount, setQuotaAmount] = useState("")
  const [quotaUnit, setQuotaUnit] = useState<QuotaUnit>("GB")
  const [quotaObjects, setQuotaObjects] = useState("")
  const [quotaAutoObjects, setQuotaAutoObjects] = useState(false)
  const [savingQuota, setSavingQuota] = useState(false)
  const [accountQuotaOpen, setAccountQuotaOpen] = useState(false)
  const [adjustingAccountQuota, setAdjustingAccountQuota] = useState(false)
  const [confirmAction, setConfirmAction] = useState<"freeze" | "retire" | null>(null)
  const [acting, setActing] = useState(false)
  const requestSeq = useRef(0)

  const loadSession = useCallback(async () => {
    if (!accessToken) return
    setLoadingSession(true)
    setError("")
    try {
      const next = await fetchConsoleSession(accessToken)
      setSession(next)
      setAccountId((current) => current && next.accounts.some((item) => item.account_id === current)
        ? current
        : next.accounts[0]?.account_id ?? "")
    } catch (caught) {
      setSession({ role: "none", accounts: [] })
      setError(messageOf(caught))
    } finally {
      setLoadingSession(false)
    }
  }, [accessToken])

  const loadTenants = useCallback(async (nextAccountId: string) => {
    if (!accessToken || !nextAccountId) {
      setTenants([])
      return
    }
    const seq = ++requestSeq.current
    setLoadingTenants(true)
    setTenants([])
    setError("")
    try {
      const rows = await fetchConsoleTenants(accessToken, nextAccountId)
      if (seq !== requestSeq.current) return
      setTenants(rows)
      setDetail((current) => current ? rows.find((item) => item.tenant_id === current.tenant_id) ?? current : current)
    } catch (caught) {
      if (seq !== requestSeq.current) return
      setTenants([])
      setError(messageOf(caught))
    } finally {
      if (seq === requestSeq.current) setLoadingTenants(false)
    }
  }, [accessToken])

  useEffect(() => { void loadSession() }, [loadSession])
  useEffect(() => {
    setPage(1)
    setDetail(null)
    void loadTenants(accountId)
  }, [accountId, loadTenants])

  const selectedAccount = session?.accounts.find((item) => item.account_id === accountId) ?? null
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query) return tenants
    return tenants.filter((tenant) => [tenant.logical_name, tenant.external_tenant_id, tenant.state, tenant.tenant_id].join(" ").toLowerCase().includes(query))
  }, [filter, tenants])
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const pageRows = visible.slice((safePage - 1) * pageSize, safePage * pageSize)
  const firstRow = visible.length === 0 ? 0 : (safePage - 1) * pageSize + 1
  const lastRow = Math.min(safePage * pageSize, visible.length)
  const roleLabel = session?.role === "admin" ? "管理员" : session?.role === "virtual" ? "虚拟账号" : "普通账号"
  const canCreate = session?.role === "admin" || session?.role === "virtual"
  const isAdmin = session?.role === "admin"

  function syncQuotaFormFromTenant(tenant: VirtualTenant) {
    const space = decomposeBytes(tenant.quota_bytes_total, "GB")
    setQuotaAmount(space.amount)
    setQuotaUnit(space.unit)
    setQuotaObjects(String(tenant.quota_objects_total))
    setQuotaAutoObjects(tenant.quota_objects_total === suggestQuotaObjects(tenant.quota_bytes_total))
  }

  async function openDetail(tenant: VirtualTenant) {
    setDetail(tenant)
    setDetailTab("quota")
    syncQuotaFormFromTenant(tenant)
    setKeys([])
    if (!accessToken || !accountId) return
    try {
      setKeys(await fetchConsoleKeys(accessToken, accountId, tenant.tenant_id))
    } catch (caught) {
      setError(messageOf(caught))
    }
  }

  async function submitCreate(form: {
    logical_name: string
    tenant_credential: string
    quota_bytes: number
    quota_objects: number
  }) {
    if (!accessToken || !accountId) return
    setCreating(true)
    setError("")
    try {
      const created = await createConsoleTenant(accessToken, accountId, {
        logical_name: form.logical_name.trim(),
        tenant_credential: form.tenant_credential.trim() || undefined,
        quota_bytes: form.quota_bytes,
        quota_objects: form.quota_objects,
        idempotency_key: crypto.randomUUID(),
      })
      setIssuedKey(created)
      if (created.api_key) setHeldKey(created.api_key)
      setCreateOpen(false)
      await loadTenants(accountId)
      await loadSession()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setCreating(false)
    }
  }

  async function saveQuota() {
    if (!accessToken || !accountId || !detail || savingQuota) return
    const nextBytes = composeBytes(quotaAmount, quotaUnit)
    const nextObjects = parseQuotaObjects(quotaObjects)
    if (nextBytes === null || nextObjects === null) {
      setError("请输入有效的空间配额和非负整数对象数配额")
      return
    }
    setSavingQuota(true)
    setError("")
    try {
      await updateConsoleQuota(accessToken, accountId, detail, nextBytes, nextObjects)
      setDetail(null)
      showSuccessToast("租户配额已更新")
      await loadTenants(accountId)
      await loadSession()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setSavingQuota(false)
    }
  }

  async function submitAccountQuota(payload: {
    quota_bytes: number
    quota_objects: number
    revision: number
    reason: string
  }) {
    if (!accessToken || !selectedAccount) return
    setAdjustingAccountQuota(true)
    setError("")
    try {
      await updateConsoleAccountQuota(accessToken, selectedAccount.account_id, payload)
      setAccountQuotaOpen(false)
      showSuccessToast("虚拟账号配额已更新")
      await loadSession()
      await loadTenants(selectedAccount.account_id)
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setAdjustingAccountQuota(false)
    }
  }

  async function runAction(action: "freeze" | "unfreeze" | "retire" | "cancel-retire") {
    if (!accessToken || !accountId || !detail) return
    setActing(true)
    setError("")
    setProgress("")
    try {
      const result = await consoleTenantAction(accessToken, accountId, detail.tenant_id, action)
      setConfirmAction(null)
      if (action === "retire" && result.operation_id) {
        setProgress(`注销已提交，操作 ${result.operation_id}`)
        await loadTenants(accountId)
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const operation = await fetchConsoleOperation(accessToken, accountId, result.operation_id)
          setProgress(`注销进度：${operation.state}`)
          if (operation.state === "succeeded" || operation.state === "cancelled") break
          await new Promise((resolve) => window.setTimeout(resolve, 1000))
        }
        await loadSession()
      } else {
        await loadTenants(accountId)
      }
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setActing(false)
    }
  }

  async function rotateKey() {
    if (!accessToken || !accountId || !detail) return
    setError("")
    try {
      const issued = await issueConsoleKey(accessToken, accountId, detail.tenant_id)
      setIssuedKey(issued)
      if (issued.api_key) setHeldKey(issued.api_key)
      setKeys(await fetchConsoleKeys(accessToken, accountId, detail.tenant_id))
    } catch (caught) {
      setError(messageOf(caught))
    }
  }

  async function revokeKey(keyId: string) {
    if (!accessToken || !accountId || !detail) return
    setError("")
    try {
      await revokeConsoleKey(accessToken, accountId, detail.tenant_id, keyId)
      setKeys(await fetchConsoleKeys(accessToken, accountId, detail.tenant_id))
    } catch (caught) {
      setError(messageOf(caught))
    }
  }

  async function checkDataPlane() {
    if (!detail || !heldKey) return
    setError("")
    try {
      const listed = await listTenantObjects(detail.tenant_id, heldKey)
      setProgress(`数据面可访问，对象 ${listed.objects.length} 个`)
    } catch (caught) {
      setError(messageOf(caught))
    }
  }

  if (window.location.protocol !== "https:") {
    const httpsUrl = `https://${window.location.hostname}:18443/data/basic/tenants`
    return (
      <div className="mx-auto max-w-3xl px-4 py-8" data-testid="tenant-http-gate">
        <h1 className="text-2xl font-semibold">租户管理</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">当前入口是 HTTP。租户管理和一次性凭证只在 HTTPS 控制台里操作，这里不提供第二套登录。</p>
        <Button className="mt-5" type="button" data-testid="tenant-https-link" onClick={() => { window.location.href = httpsUrl }}>前往 HTTPS 控制台</Button>
        <p className="mt-3 break-all font-mono text-xs text-muted-foreground">{httpsUrl}</p>
      </div>
    )
  }

  const selectedOccupiedObjects = selectedAccount ? accountOccupiedObjects(selectedAccount) : 0

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col text-foreground" data-testid="tenant-https-page">
      {progress ? <p className="mb-2 text-sm text-muted-foreground" data-testid="tenant-progress">{progress}</p> : null}
      {error ? <div className="mb-2 flex items-start gap-2 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive" data-testid="tenant-error"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div> : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-muted/40">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/70 bg-background/70 px-3 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <Database className="h-3.5 w-3.5 text-primary" aria-hidden />
            虚拟账号租户列表
          </span>
          <span className="text-muted-foreground">
            {selectedAccount ? (selectedAccount.display_name || selectedAccount.app_name) : "未选择账号"}
            {" · "}
            <span data-testid="vs-role">{roleLabel}</span>
            {" · "}
            {visible.length.toLocaleString("zh-CN")} 个租户
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            {isAdmin && selectedAccount ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 rounded-md px-2.5"
                data-testid="vs-adjust-account-quota"
                onClick={() => setAccountQuotaOpen(true)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                调整账号配额
              </Button>
            ) : null}
            {canCreate ? (
              <Button type="button" size="sm" className="h-7 rounded-md px-2.5" data-testid="vs-create-tenant" disabled={!accountId} onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                创建租户
              </Button>
            ) : null}
          </div>
        </div>

        {selectedAccount ? (
          <div
            className="grid grid-cols-1 gap-3 border-b border-border/70 bg-background/50 px-3 py-2 text-[11px] sm:grid-cols-2"
            data-testid="vs-account-quota"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">空间量</span>
                <span className="font-mono text-muted-foreground">
                  已占 {formatQuotaBytes(selectedAccount.occupied_bytes)} · 已分配 {formatQuotaBytes(selectedAccount.quota_bytes_allocated)} / {formatQuotaBytes(selectedAccount.quota_bytes_total)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary/80"
                  style={{ width: `${quotaPercent(selectedAccount.quota_bytes_allocated, selectedAccount.quota_bytes_total)}%` }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">对象数</span>
                <span className="font-mono text-muted-foreground">
                  已占 {formatObjectCount(selectedOccupiedObjects)} · 已分配 {formatObjectCount(selectedAccount.quota_objects_allocated)} / {formatObjectCount(selectedAccount.quota_objects_total)} 个
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary/80"
                  style={{ width: `${quotaPercent(selectedAccount.quota_objects_allocated, selectedAccount.quota_objects_total)}%` }}
                />
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-b border-border/70 bg-background/40 px-3 py-2">
          <select
            id="vs-account"
            data-testid="vs-account"
            aria-label="选择虚拟账号"
            value={accountId}
            disabled={loadingSession || !session?.accounts.length}
            onChange={(event) => setAccountId(event.target.value)}
            className="h-8 min-w-36 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {!session?.accounts.length ? <option value="">{loadingSession ? "正在读取授权账号..." : "没有可用的虚拟账号"}</option> : null}
            {session?.accounts.map((account) => (
              <option key={account.account_id} value={account.account_id}>{account.display_name || account.app_name}</option>
            ))}
          </select>
          <div className="relative min-w-[220px] flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={filter}
              data-testid="tenant-filter"
              onChange={(event) => { setFilter(event.target.value); setPage(1) }}
              placeholder={selectedAccount ? `搜索 ${selectedAccount.display_name || selectedAccount.app_name}` : "搜索租户"}
              className="h-8 rounded-md pl-8"
              aria-label="搜索租户"
            />
          </div>
          <span className="text-[11px] text-muted-foreground">{visible.length.toLocaleString("zh-CN")} 个租户</span>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden bg-background/20 [&_[data-slot=table-container]]:h-full [&_[data-slot=table-container]]:overflow-auto">
          {session?.role === "none" ? (
            <div className="flex h-full min-h-72 items-center justify-center text-xs text-muted-foreground" data-testid="tenant-empty-role">虚拟账号才可使用租户功能</div>
          ) : loadingTenants ? (
            <div className="flex h-full min-h-72 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在读取租户
            </div>
          ) : pageRows.length === 0 ? (
            <div className="flex h-full min-h-72 items-center justify-center text-xs text-muted-foreground">{filter ? "没有匹配的租户" : "当前范围内没有租户"}</div>
          ) : (
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="min-w-[190px] pl-3">租户名</TableHead>
                  <TableHead className="min-w-[200px]">外部 ID</TableHead>
                  <TableHead className="min-w-[90px]">状态</TableHead>
                  <TableHead className="w-40 text-right">空间占用</TableHead>
                  <TableHead className="w-40 text-right">对象占用</TableHead>
                  <TableHead className="w-20 pr-3 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((tenant) => {
                  const usedBytes = occupiedBytes(tenant)
                  const usedObjects = occupiedObjects(tenant)
                  return (
                    <TableRow key={tenant.tenant_id}>
                      <TableCell className="max-w-[260px] pl-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <File className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                          <div className="min-w-0">
                            <div className="truncate font-medium">{tenant.logical_name}</div>
                            <div className="text-[11px] text-muted-foreground">第 {tenant.generation} 代</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[280px]"><span className="block truncate font-mono text-[11px] text-muted-foreground">{tenant.external_tenant_id}</span></TableCell>
                      <TableCell>{STATE_LABEL[tenant.state] ?? tenant.state}</TableCell>
                      <TableCell className="text-right font-mono text-[11px]">
                        <div className="flex flex-col items-end gap-1">
                          <span>{formatQuotaBytes(usedBytes)} / {formatQuotaBytes(tenant.quota_bytes_total)}</span>
                          <span className="h-1 w-20 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-primary/80" style={{ width: `${quotaPercent(usedBytes, tenant.quota_bytes_total)}%` }} />
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-[11px]">
                        <div className="flex flex-col items-end gap-1">
                          <span>{formatObjectCount(usedObjects)} / {formatObjectCount(tenant.quota_objects_total)} 个</span>
                          <span className="h-1 w-20 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-primary/80" style={{ width: `${quotaPercent(usedObjects, tenant.quota_objects_total)}%` }} />
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="pr-3">
                        <div className="flex justify-end">
                          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-md" data-testid="tenant-open" aria-label={`查看 ${tenant.logical_name}`} onClick={() => void openDetail(tenant)}>
                            <Eye className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-background/60 px-3 py-2 text-[11px] text-muted-foreground">
          <span>显示 {firstRow.toLocaleString("zh-CN")}-{lastRow.toLocaleString("zh-CN")}，共 {visible.length.toLocaleString("zh-CN")} 个租户</span>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              每页
              <select
                value={pageSize}
                aria-label="每页租户数"
                onChange={(event) => { setPageSize(Number(event.target.value) as (typeof PAGE_SIZES)[number]); setPage(1) }}
                className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <Button type="button" variant="outline" size="icon" className="h-7 w-7 rounded-md" disabled={safePage <= 1} aria-label="上一页" onClick={() => setPage((value) => Math.max(1, value - 1))}>
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            </Button>
            <span className="min-w-16 text-center text-foreground">{safePage} / {pageCount}</span>
            <Button type="button" variant="outline" size="icon" className="h-7 w-7 rounded-md" disabled={safePage >= pageCount} aria-label="下一页" onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      </div>

      {createOpen ? (
        <CreateTenantModal
          account={selectedAccount}
          creating={creating}
          onClose={() => !creating && setCreateOpen(false)}
          onSubmit={submitCreate}
        />
      ) : null}
      {accountQuotaOpen && selectedAccount ? (
        <AccountQuotaModal
          account={selectedAccount}
          submitting={adjustingAccountQuota}
          onClose={() => setAccountQuotaOpen(false)}
          onSubmit={submitAccountQuota}
        />
      ) : null}
      {issuedKey ? (
        <Modal title="租户凭证只显示这一次" onClose={() => setIssuedKey(null)}>
          <div className="space-y-3 text-sm">
            <p>关闭后不能再从列表或详情里查询明文。</p>
            {issuedKey.plaintext_available && issuedKey.api_key ? <div className="rounded-xl bg-muted px-3 py-2 font-mono text-xs break-all" data-testid="vs-issued-key">{issuedKey.api_key}</div> : <p>交付窗口已结束，响应里没有明文。</p>}
            <Button data-testid="vs-key-dismiss" onClick={() => setIssuedKey(null)}>我已保存，关闭明文</Button>
          </div>
        </Modal>
      ) : null}
      {detail ? (() => {
        const detailUsedBytes = occupiedBytes(detail)
        const detailUsedObjects = occupiedObjects(detail)
        const draftBytes = composeBytes(quotaAmount, quotaUnit)
        const draftObjects = parseQuotaObjects(quotaObjects)
        const quotaInvalid = draftBytes === null
          || draftObjects === null
          || draftBytes < detailUsedBytes
          || draftObjects < detailUsedObjects
        const isActive = detail.state === "active"
        const isFrozen = detail.state === "frozen"
        const stateTone = isActive
          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200"
          : isFrozen
            ? "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-200"
            : "border-border bg-muted text-muted-foreground"
        return (
          <Modal
            title={detail.logical_name}
            contentClassName="max-w-xl"
            onClose={() => setDetail(null)}
          >
            <div className="space-y-4 text-sm" data-testid="tenant-detail">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${stateTone}`}>
                  {STATE_LABEL[detail.state] ?? detail.state}
                </span>
                <span className="font-mono">{detail.external_tenant_id}</span>
                <span>·</span>
                <span>第 {detail.generation} 代</span>
                <span>·</span>
                <span>版本 {detail.revision}</span>
              </div>

              <div className="inline-flex w-full rounded-xl border border-border bg-muted/40 p-1" role="tablist" aria-label="租户详情分栏">
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "quota"}
                  data-testid="tenant-tab-quota"
                  onClick={() => setDetailTab("quota")}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${detailTab === "quota" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  配额与占用
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "access"}
                  data-testid="tenant-tab-access"
                  onClick={() => setDetailTab("access")}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${detailTab === "access" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden />
                  Key 与生命周期
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                    {keys.filter((item) => item.enabled).length}
                  </span>
                </button>
              </div>

              {detailTab === "quota" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">空间占用</span>
                        <span className="font-mono font-medium text-foreground">
                          {formatQuotaBytes(detailUsedBytes)} / {formatQuotaBytes(detail.quota_bytes_total)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary/80"
                          style={{ width: `${quotaPercent(detailUsedBytes, detail.quota_bytes_total)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        已用 {formatQuotaBytes(detail.quota_bytes_used)} · 预留 {formatQuotaBytes(detail.quota_bytes_reserved)} · 回收站 {formatQuotaBytes(detail.quota_bytes_trashed)}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">对象占用</span>
                        <span className="font-mono font-medium text-foreground">
                          {formatObjectCount(detailUsedObjects)} / {formatObjectCount(detail.quota_objects_total)} 个
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary/80"
                          style={{ width: `${quotaPercent(detailUsedObjects, detail.quota_objects_total)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        已用 {formatObjectCount(detail.quota_objects_used)} · 预留 {formatObjectCount(detail.quota_objects_reserved)} · 回收站 {formatObjectCount(detail.quota_objects_trashed)}
                      </div>
                    </div>
                  </div>

                  <DualQuotaInputs
                    idPrefix="tenant-detail-quota"
                    spaceAmount={quotaAmount}
                    spaceUnit={quotaUnit}
                    objectsValue={quotaObjects}
                    autoObjects={quotaAutoObjects}
                    onSpaceAmountChange={setQuotaAmount}
                    onSpaceUnitChange={setQuotaUnit}
                    onObjectsChange={setQuotaObjects}
                    onAutoObjectsChange={setQuotaAutoObjects}
                    spaceLabel="空间配额"
                    objectsLabel="对象配额"
                    spaceTestId="field-空间配额"
                    unitTestId="field-空间配额单位"
                    objectsTestId="field-对象数配额"
                    minBytes={detailUsedBytes}
                    minObjects={detailUsedObjects}
                  />

                  <div className="flex justify-end gap-2 border-t border-border/70 pt-3">
                    <Button type="button" variant="outline" size="sm" onClick={() => setDetail(null)}>关闭</Button>
                    <Button size="sm" data-testid="vs-save-quota" disabled={savingQuota || quotaInvalid} onClick={() => void saveQuota()}>
                      {savingQuota ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                      保存配额
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                      <div>
                        <div className="text-xs font-medium text-foreground">API Key 凭证</div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">吊销仅作废对应 Key，租户数据与配额不受影响。</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {heldKey ? (
                          <Button size="sm" variant="outline" className="h-7 rounded-lg px-2.5" data-testid="vs-data-plane" onClick={() => void checkDataPlane()}>
                            检查数据面
                          </Button>
                        ) : null}
                        <Button size="sm" className="h-7 rounded-lg px-2.5" data-testid="vs-rotate-key" onClick={() => void rotateKey()}>
                          <Plus className="mr-1 h-3 w-3" />
                          签发新 Key
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2.5 space-y-2">
                      {keys.length === 0 ? (
                        <p className="py-3 text-center text-xs text-muted-foreground">还没有 API Key 记录</p>
                      ) : keys.map((item) => (
                        <div key={item.key_id} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/70 px-3 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-foreground">{item.key_hint}</span>
                              <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${item.enabled ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200" : "border-border bg-muted text-muted-foreground"}`}>
                                {item.enabled ? "有效" : "已吊销"}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              过期时间：{item.expires_at ? formatDateTime(item.expires_at) : "—"}
                            </div>
                          </div>
                          {item.enabled ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 shrink-0 rounded-lg border-destructive/40 px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => void revokeKey(item.key_id)}
                            >
                              吊销 Key
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-3.5">
                    <div className="text-xs font-medium text-foreground">租户生命周期</div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">与「吊销 Key」不同，以下操作直接作用于整个租户。</p>
                    <div className="mt-3 divide-y divide-border/60">
                      {(detail.state === "active" || detail.state === "frozen") ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-foreground">{detail.state === "active" ? "冻结租户" : "解冻租户"}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {detail.state === "active" ? "暂停新数据写入，保留已有数据，可随时解冻。" : "恢复租户的正常写入权限。"}
                            </div>
                          </div>
                          {detail.state === "active" ? (
                            <Button size="sm" variant="outline" className="h-7 shrink-0 rounded-lg px-2.5" data-testid="vs-freeze" onClick={() => setConfirmAction("freeze")}>
                              <Snowflake className="mr-1 h-3 w-3" />
                              冻结租户
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-7 shrink-0 rounded-lg px-2.5" data-testid="vs-unfreeze" onClick={() => void runAction("unfreeze")}>
                              解冻租户
                            </Button>
                          )}
                        </div>
                      ) : null}

                      {(detail.state === "active" || detail.state === "frozen") ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 last:pb-0">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-destructive">注销租户</div>
                            <div className="text-[11px] text-muted-foreground">进入清除流程并回收配额；清除开始后不可撤销。</div>
                          </div>
                          <Button size="sm" variant="destructive" className="h-7 shrink-0 rounded-lg px-2.5" data-testid="vs-retire" onClick={() => setConfirmAction("retire")}>
                            <Trash2 className="mr-1 h-3 w-3" />
                            注销租户
                          </Button>
                        </div>
                      ) : null}

                      {detail.state === "retiring" && !detail.purge_started ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 last:pb-0">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-foreground">撤销注销</div>
                            <div className="text-[11px] text-muted-foreground">清除尚未开始，可立即取消注销并恢复租户。</div>
                          </div>
                          <Button size="sm" variant="outline" className="h-7 shrink-0 rounded-lg px-2.5" data-testid="vs-cancel-retire" onClick={() => void runAction("cancel-retire")}>
                            撤销注销
                          </Button>
                        </div>
                      ) : null}

                      {detail.state === "retired" || detail.state === "purge_pending" || (detail.state === "retiring" && detail.purge_started) ? (
                        <p className="py-2 text-xs text-muted-foreground">当前租户处于「{STATE_LABEL[detail.state] ?? detail.state}」状态，暂无可执行生命周期操作。</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Modal>
        )
      })() : null}
      {confirmAction && detail ? (
        <Modal title={confirmAction === "freeze" ? "确认冻结" : "确认注销"} onClose={() => !acting && setConfirmAction(null)}>
          <div className="space-y-4 text-sm">
            <p>{confirmAction === "freeze" ? `冻结后 ${detail.logical_name} 不能继续写入。` : `注销会进入清除流程。清除开始后不能撤销。`}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" data-testid="vs-confirm-cancel" disabled={acting} onClick={() => setConfirmAction(null)}>取消</Button>
              <Button variant={confirmAction === "retire" ? "destructive" : "default"} data-testid="vs-confirm-accept" disabled={acting} onClick={() => void runAction(confirmAction)}>{acting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}确认</Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

function CreateTenantModal({ account, creating, onClose, onSubmit }: {
  account: ConsoleAccount | null
  creating: boolean
  onClose: () => void
  onSubmit: (form: {
    logical_name: string
    tenant_credential: string
    quota_bytes: number
    quota_objects: number
  }) => Promise<void>
}) {
  const remainingBytes = account ? Math.max(0, account.quota_bytes_total - account.quota_bytes_allocated) : undefined
  const remainingObjects = account ? Math.max(0, account.quota_objects_total - account.quota_objects_allocated) : undefined
  const useSmallDefault = remainingBytes !== undefined && remainingBytes < QUOTA_UNIT_BYTES.GB
  const defaultUnit: QuotaUnit = useSmallDefault ? "MB" : "GB"
  const defaultAmount = useSmallDefault ? "100" : "1"
  const defaultBytes = Number(defaultAmount) * QUOTA_UNIT_BYTES[defaultUnit]

  const [logicalName, setLogicalName] = useState("")
  const [tenantCredential, setTenantCredential] = useState("")
  const [spaceAmount, setSpaceAmount] = useState(defaultAmount)
  const [spaceUnit, setSpaceUnit] = useState<QuotaUnit>(defaultUnit)
  const [objectsValue, setObjectsValue] = useState(String(suggestQuotaObjects(defaultBytes)))
  const [autoObjects, setAutoObjects] = useState(true)
  const [localError, setLocalError] = useState("")

  const targetBytes = composeBytes(spaceAmount, spaceUnit)
  const targetObjects = parseQuotaObjects(objectsValue)
  const overLimit = (remainingBytes !== undefined && targetBytes !== null && targetBytes > remainingBytes)
    || (remainingObjects !== undefined && targetObjects !== null && targetObjects > remainingObjects)

  function handleSubmit() {
    setLocalError("")
    if (targetBytes === null || targetBytes <= 0) {
      setLocalError("请输入大于 0 的有效空间配额")
      return
    }
    if (targetObjects === null) {
      setLocalError("请输入有效的非负整数对象配额")
      return
    }
    if (overLimit) {
      setLocalError("所填配额超过虚拟账号剩余可分配额度")
      return
    }
    void onSubmit({
      logical_name: logicalName,
      tenant_credential: tenantCredential,
      quota_bytes: targetBytes,
      quota_objects: targetObjects,
    })
  }

  return (
    <Modal title="创建租户" onClose={onClose}>
      <div className="grid gap-3">
        {account ? (
          <div className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
            账号剩余可分配：<span className="font-mono text-foreground">{formatQuotaBytes(remainingBytes ?? 0)}</span> / <span className="font-mono text-foreground">{formatObjectCount(remainingObjects ?? 0)} 个对象</span>
          </div>
        ) : null}
        <Field label="租户名" testId="field-租户名" value={logicalName} onChange={setLogicalName} />
        <Field label="租户凭证" testId="field-租户凭证" value={tenantCredential} onChange={setTenantCredential} />
        <p className="text-xs text-muted-foreground">留空则由服务端生成。明文只在创建成功时显示一次，列表和详情不会返回。</p>
        <DualQuotaInputs
          idPrefix="create-tenant-quota"
          spaceAmount={spaceAmount}
          spaceUnit={spaceUnit}
          objectsValue={objectsValue}
          autoObjects={autoObjects}
          onSpaceAmountChange={setSpaceAmount}
          onSpaceUnitChange={setSpaceUnit}
          onObjectsChange={setObjectsValue}
          onAutoObjectsChange={setAutoObjects}
          spaceLabel="空间配额"
          objectsLabel="对象配额"
          spaceTestId="field-字节配额"
          unitTestId="field-空间配额单位"
          objectsTestId="field-对象数配额"
          maxBytes={remainingBytes}
          maxObjects={remainingObjects}
        />
        {localError ? <p className="text-xs text-destructive">{localError}</p> : null}
        <Button data-testid="vs-create-submit" disabled={creating || !logicalName.trim() || overLimit} onClick={handleSubmit}>
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}创建
        </Button>
      </div>
    </Modal>
  )
}

function Field({ label, value, onChange, testId }: { label: string; value: string; onChange: (value: string) => void; testId?: string }) {
  return (
    <div>
      <Label>{label}</Label>
      <Input data-testid={testId ?? `field-${label}`} value={value} onChange={(event) => onChange(event.target.value)} className="mt-1" />
    </div>
  )
}
