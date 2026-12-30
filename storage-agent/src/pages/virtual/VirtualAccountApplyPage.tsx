import { useCallback, useEffect, useState } from "react"
import { Gauge, KeyRound, Loader2, RefreshCw, Settings2 } from "lucide-react"
import { useAuth, useReloadOnBackendChange } from "../../auth/AuthContext"
import {
  advanceAccountApplication,
  approveAccountApplication,
  createAccountApplication,
  deliverAccountSecret,
  fetchConsoleSession,
  listAccountApplications,
  rejectAccountApplication,
  retryAccountInit,
  rotateAccountSecret,
  updateConsoleAccountQuota,
  withdrawAccountApplication,
  VirtualStorageApiError,
  type AccountApplication,
  type ConsoleAccount,
} from "../../api/virtualStorage"
import { showErrorToast, showSuccessToast } from "../../api/toast"
import { BrandLoading } from "../../components/BrandLoading"
import { ListErrorState } from "../../components/ListErrorState"
import { Modal } from "../../components/Modal"
import { hasPermission, PERMISSIONS } from "../../auth/permissions"
import { DualQuotaInputs } from "../../components/virtual/VirtualQuotaComponents"
import { Button } from "../../components/ui/button"
import { Card, CardContent } from "../../components/ui/card"
import { DialogFooter } from "../../components/ui/dialog"
import { Input } from "../../components/ui/input"
import { Label } from "../../components/ui/label"
import { Progress } from "../../components/ui/progress"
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

const STATUS_LABEL: Record<string, string> = {
  submitted: "待审核",
  withdrawn: "已撤回",
  rejected: "已拒绝",
  approved: "已批准",
}

const INIT_LABEL: Record<string, string> = {
  pending: "等待初始化",
  initializing: "初始化中",
  active: "已生效",
  failed: "初始化失败",
}

const DEFAULT_APPLY_AMOUNT = "10"
const DEFAULT_APPLY_UNIT: QuotaUnit = "GB"
const DEFAULT_APPLY_OBJECTS = String(suggestQuotaObjects(Number(DEFAULT_APPLY_AMOUNT) * QUOTA_UNIT_BYTES[DEFAULT_APPLY_UNIT]))

function messageOf(error: unknown) {
  if (error instanceof VirtualStorageApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return "请求失败"
}

function matchAccount(accounts: ConsoleAccount[], item: AccountApplication): ConsoleAccount | undefined {
  return accounts.find((account) => {
    const publicId = account.public_account_id || account.app_name
    return (Boolean(item.public_account_id) && publicId === item.public_account_id)
      || (Boolean(item.account_id) && account.account_id === item.account_id)
  })
}

function revisionOf(accounts: ConsoleAccount[], item: AccountApplication): number | undefined {
  const match = matchAccount(accounts, item)
  if (!match || !Number.isInteger(match.revision) || match.revision < 0) return undefined
  return match.revision
}

function deliveryBadge(state: AccountApplication["client_secret_delivery"]) {
  if (state === "open") {
    return {
      label: "可领取（仅显示一次）",
      className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200",
      note: "交付窗口仍开启，请尽快领取并妥善保存。该密钥仅用于 OAuth2 换取 token。",
    }
  }
  if (state === "expired") {
    return {
      label: "交付窗口已结束",
      className: "border-border bg-muted text-muted-foreground",
      note: "初始管理密钥交付窗口已结束。如需获取新密钥，请使用下方「重新生成密钥」。",
    }
  }
  if (state === "missing") {
    return {
      label: "无可用交付密钥",
      className: "border-border bg-muted text-muted-foreground",
      note: "当前没有可领取的管理密钥记录。如需使用，请通过下方「重新生成密钥」签发。",
    }
  }
  return {
    label: "状态待确认",
    className: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-200",
    note: "当前无法确认交付窗口状态，请勿重复领取，如有需要请重新生成密钥。",
  }
}

function statusPillClass(item: AccountApplication): string {
  if (item.init_status === "active") return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
  if (item.init_status === "failed" || item.status === "rejected") return "bg-destructive/10 text-destructive"
  if (item.status === "submitted" || item.init_status === "pending" || item.init_status === "initializing") {
    return "bg-amber-500/10 text-amber-700 dark:text-amber-300"
  }
  return "bg-muted text-muted-foreground"
}

function statusPillText(item: AccountApplication): string {
  if (item.status === "approved" && item.init_status) {
    return INIT_LABEL[item.init_status] || item.init_status
  }
  return STATUS_LABEL[item.status] || item.status
}

function quotaBarColor(percent: number): string {
  if (percent >= 90) return "bg-destructive"
  if (percent >= 75) return "bg-amber-500"
  return "bg-primary"
}

function rawPercent(used: number, total: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(total) || used <= 0 || total <= 0) return 0
  return Math.min(100, (used / total) * 100)
}

export default function VirtualAccountApplyPage() {
  const { accessToken: token, user } = useAuth()
  const canReview = hasPermission(user, PERMISSIONS.virtualAccountReview)
  const isAdmin = user?.is_admin === true
  const [queue, setQueue] = useState(false)
  const [rows, setRows] = useState<AccountApplication[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [applyOpen, setApplyOpen] = useState(false)
  const [publicId, setPublicId] = useState("")
  const [purpose, setPurpose] = useState("")
  const [applyAmount, setApplyAmount] = useState(DEFAULT_APPLY_AMOUNT)
  const [applyUnit, setApplyUnit] = useState<QuotaUnit>(DEFAULT_APPLY_UNIT)
  const [applyObjects, setApplyObjects] = useState(DEFAULT_APPLY_OBJECTS)
  const [applyAutoObjects, setApplyAutoObjects] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [secret, setSecret] = useState("")
  const [rejectTarget, setRejectTarget] = useState<AccountApplication | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [rejecting, setRejecting] = useState(false)
  const [withdrawTarget, setWithdrawTarget] = useState<AccountApplication | null>(null)
  const [approveTarget, setApproveTarget] = useState<AccountApplication | null>(null)
  const [approveAmount, setApproveAmount] = useState("")
  const [approveUnit, setApproveUnit] = useState<QuotaUnit>("GB")
  const [approveObjects, setApproveObjects] = useState("")
  const [approveAutoObjects, setApproveAutoObjects] = useState(false)
  const [rotateTarget, setRotateTarget] = useState<AccountApplication | null>(null)
  const [detailItem, setDetailItem] = useState<AccountApplication | null>(null)
  const [detailTab, setDetailTab] = useState<"quota" | "secret">("quota")
  const [detailAccount, setDetailAccount] = useState<ConsoleAccount | null>(null)
  const [loadingDetailAccount, setLoadingDetailAccount] = useState(false)
  const [quotaAmount, setQuotaAmount] = useState("")
  const [quotaUnit, setQuotaUnit] = useState<QuotaUnit>("GB")
  const [quotaObjects, setQuotaObjects] = useState("")
  const [quotaAutoObjects, setQuotaAutoObjects] = useState(false)
  const [quotaReason, setQuotaReason] = useState("")
  const [adjustingQuota, setAdjustingQuota] = useState(false)
  const [busyId, setBusyId] = useState("")
  useDocumentTitle("虚拟账号申请")

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setLoadError(false)
    try {
      const page = await listAccountApplications(token, !queue || !canReview)
      setRows(page.items)
      setDetailItem((current) => current ? page.items.find((row) => row.application_id === current.application_id) ?? null : null)
    } catch (caught) {
      setLoadError(true)
      showErrorToast(messageOf(caught))
    } finally {
      setLoading(false)
    }
  }, [token, queue, canReview])

  useEffect(() => { void load() }, [load])
  useReloadOnBackendChange(load)

  function syncQuotaDraft(bytesTotal: number, objectsTotal: number) {
    const space = decomposeBytes(bytesTotal, "GB")
    setQuotaAmount(space.amount)
    setQuotaUnit(space.unit)
    setQuotaObjects(String(objectsTotal))
    setQuotaAutoObjects(objectsTotal === suggestQuotaObjects(bytesTotal))
    setQuotaReason("")
  }

  async function openDetail(item: AccountApplication, tab: "quota" | "secret") {
    setDetailItem(item)
    setDetailTab(tab)
    setDetailAccount(null)
    const fallbackBytes = item.current_quota_bytes ?? item.approved_quota_bytes ?? item.requested_quota_bytes
    const fallbackObjects = item.current_quota_objects ?? item.approved_quota_objects ?? item.requested_quota_objects
    syncQuotaDraft(fallbackBytes, fallbackObjects)

    if (!token || item.init_status !== "active") return
    setLoadingDetailAccount(true)
    try {
      const session = await fetchConsoleSession(token)
      const matched = matchAccount(session.accounts, item)
      if (matched) {
        setDetailAccount(matched)
        syncQuotaDraft(matched.quota_bytes_total, matched.quota_objects_total)
      }
    } catch (caught) {
      showErrorToast(messageOf(caught))
    } finally {
      setLoadingDetailAccount(false)
    }
  }

  function openApprove(item: AccountApplication) {
    const space = decomposeBytes(item.requested_quota_bytes, "GB")
    setApproveAmount(space.amount)
    setApproveUnit(space.unit)
    setApproveObjects(String(item.requested_quota_objects))
    setApproveAutoObjects(item.requested_quota_objects === suggestQuotaObjects(item.requested_quota_bytes))
    setApproveTarget(item)
  }

  async function submitApplication() {
    if (!token || submitting) return
    const normalized = publicId.trim().toLowerCase()
    if (!/^[a-z0-9-]{4,32}$/.test(normalized)) {
      showErrorToast("account id 需要 4 到 32 位小写字母、数字或连字符")
      return
    }
    const bytes = composeBytes(applyAmount, applyUnit)
    const objects = parseQuotaObjects(applyObjects)
    if (bytes === null || bytes <= 0) {
      showErrorToast("请输入大于 0 的有效空间配额")
      return
    }
    if (objects === null) {
      showErrorToast("请输入有效的非负整数对象配额")
      return
    }
    setSubmitting(true)
    try {
      await createAccountApplication(token, {
        public_account_id: normalized,
        purpose,
        requested_quota_bytes: bytes,
        requested_quota_objects: objects,
        idempotency_key: crypto.randomUUID(),
      })
      showSuccessToast("申请已提交")
      setApplyOpen(false)
      setPublicId("")
      setPurpose("")
      setApplyAmount(DEFAULT_APPLY_AMOUNT)
      setApplyUnit(DEFAULT_APPLY_UNIT)
      setApplyObjects(DEFAULT_APPLY_OBJECTS)
      setApplyAutoObjects(true)
      await load()
    } catch (caught) {
      showErrorToast(messageOf(caught))
    } finally {
      setSubmitting(false)
    }
  }

  async function runRowAction(id: string, work: () => Promise<void>, success: string) {
    if (busyId) return
    setBusyId(id)
    try {
      await work()
      showSuccessToast(success)
      await load()
    } catch (caught) {
      showErrorToast(messageOf(caught))
      await load()
    } finally {
      setBusyId("")
    }
  }

  async function readAccountRevision(item: AccountApplication) {
    if (!token) return undefined
    const session = await fetchConsoleSession(token)
    return revisionOf(session.accounts, item)
  }

  async function prepareRotate(item: AccountApplication) {
    if (!token || busyId) return
    setBusyId(item.application_id)
    try {
      const revision = await readAccountRevision(item)
      if (revision === undefined) {
        showErrorToast("没有读到这个账号的版本，不能重新生成")
        await load()
        return
      }
      setRotateTarget(item)
    } catch (caught) {
      showErrorToast(messageOf(caught))
      await load()
    } finally {
      setBusyId("")
    }
  }

  async function submitAccountQuota() {
    if (!token || !detailAccount || adjustingQuota) return
    const targetBytes = composeBytes(quotaAmount, quotaUnit)
    const targetObjects = parseQuotaObjects(quotaObjects)
    if (targetBytes === null || targetObjects === null) {
      showErrorToast("请输入有效的空间配额和非负整数对象配额")
      return
    }
    const minBytes = Math.max(detailAccount.quota_bytes_allocated, detailAccount.occupied_bytes)
    const minObjects = Math.max(detailAccount.quota_objects_allocated, accountOccupiedObjects(detailAccount))
    if (targetBytes < minBytes || targetObjects < minObjects) {
      showErrorToast("新配额不能低于当前已分配或已占用额度")
      return
    }
    setAdjustingQuota(true)
    try {
      await updateConsoleAccountQuota(token, detailAccount.account_id, {
        quota_bytes: targetBytes,
        quota_objects: targetObjects,
        revision: detailAccount.revision,
        reason: quotaReason.trim(),
      })
      setDetailItem(null)
      setDetailAccount(null)
      showSuccessToast("虚拟账号配额已更新")
      await load()
    } catch (caught) {
      showErrorToast(messageOf(caught))
    } finally {
      setAdjustingQuota(false)
    }
  }

  return (
    <div className="mx-auto max-w-8xl" data-testid="virtual-account-apply-page">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-foreground">虚拟账号申请</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            这是机器账号，不能当作 Stor 用户登录。
            {canReview ? " 审核人可以切换到待审核队列。" : ""}
          </p>
        </div>
        <div className="sticky top-3 flex items-center gap-2">
          {canReview ? (
            <Button type="button" size="sm" variant={queue ? "default" : "outline"} onClick={() => setQueue((value) => !value)}>
              {queue ? "查看我的申请" : "查看待审核"}
            </Button>
          ) : null}
          <Button type="button" size="md" onClick={() => setApplyOpen(true)}>
            申请虚拟账号
          </Button>
        </div>
      </div>

      {loading ? (
        <BrandLoading label="正在读取申请" />
      ) : loadError ? (
        <ListErrorState message="申请列表加载失败" onRetry={() => void load()} retrying={loading} />
      ) : rows.length === 0 ? (
        <Card className="flex min-h-[160px] flex-col items-center justify-center border-dashed bg-muted/40">
          <CardContent className="flex flex-col items-center gap-2 pt-0">
            <div className="text-sm font-medium text-foreground">没有申请</div>
            <div className="text-xs text-muted-foreground">
              {queue ? "当前没有待审核的申请。" : "点击右上角「申请虚拟账号」提交第一张申请。"}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((item) => {
            const busy = busyId === item.application_id
            const isActive = item.init_status === "active"
            const isApproved = item.status === "approved"
            const effectiveBytes = isApproved
              ? (item.current_quota_bytes ?? item.approved_quota_bytes)
              : item.requested_quota_bytes
            const effectiveObjects = isApproved
              ? (item.current_quota_objects ?? item.approved_quota_objects)
              : item.requested_quota_objects
            const allocatedBytes = item.quota_bytes_allocated ?? 0
            const allocatedObjects = item.quota_objects_allocated ?? 0
            const bytesPct = rawPercent(allocatedBytes, effectiveBytes)
            const objectsPct = rawPercent(allocatedObjects, effectiveObjects)
            const badge = deliveryBadge(item.client_secret_delivery)
            return (
              <Card key={item.application_id} className="flex flex-col">
                <CardContent className="pt-4 text-[11px] text-muted-foreground">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="mb-1 flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-[11px] font-semibold text-primary">
                          {item.public_account_id.charAt(0).toUpperCase()}
                        </div>
                        <div className="truncate font-mono text-sm font-semibold text-foreground">
                          {item.public_account_id}
                        </div>
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {item.purpose || "未填写用途"}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="inline-flex max-w-[160px] items-center justify-center truncate rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                        {item.application_id}
                      </span>
                      <span className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-medium ${statusPillClass(item)}`}>
                        {statusPillText(item)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-3 border-t border-dashed border-border/70 pt-3">
                    <div>
                      <div className="text-muted-foreground/70">申请人</div>
                      <div className="mt-0.5 truncate text-xs text-foreground/80">{item.owner_username || "—"}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground/70">申请时间</div>
                      <div className="mt-0.5 truncate text-xs text-foreground/80">{formatDateTime(item.created_at)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground/70">审核状态</div>
                      <div className="mt-0.5 text-xs text-foreground/80">{STATUS_LABEL[item.status] || item.status}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground/70">期望配额</div>
                      <div className="mt-0.5 truncate text-xs text-foreground/80">
                        {formatQuotaBytes(item.requested_quota_bytes)} / {formatObjectCount(item.requested_quota_objects)}
                      </div>
                    </div>
                    {item.reject_reason ? (
                      <div className="col-span-2">
                        <div className="text-muted-foreground/70">说明</div>
                        <div className="mt-0.5 break-words text-xs text-foreground/80">{item.reject_reason}</div>
                      </div>
                    ) : null}
                    {item.init_error ? (
                      <div className="col-span-2">
                        <div className="text-muted-foreground/70">初始化错误</div>
                        <div className="mt-0.5 break-words text-xs text-destructive">{item.init_error}</div>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3 border-t border-dashed border-border/70 pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground/90">
                        <Gauge className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        {isApproved ? "生效配额" : "期望配额"}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {isActive
                            ? `${formatQuotaBytes(allocatedBytes)} / ${formatQuotaBytes(effectiveBytes)}`
                            : formatQuotaBytes(effectiveBytes)}
                        </span>
                        {isActive ? (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            data-testid="va-adjust-quota"
                            title={isAdmin ? "调整配额" : "查看配额与占用"}
                            aria-label={`管理 ${item.public_account_id} 的配额`}
                            onClick={() => void openDetail(item, "quota")}
                          >
                            <Settings2 className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <Progress
                      value={isActive ? bytesPct : 0}
                      indicatorClassName={quotaBarColor(bytesPct)}
                      className="mt-2 h-2"
                      aria-label={`${item.public_account_id} 空间配额分配率`}
                    />
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>{isActive ? `空间已分配 ${bytesPct.toFixed(1)}%` : "待生效"}</span>
                      <span className="tabular-nums">
                        {isActive
                          ? `对象 ${formatObjectCount(allocatedObjects)} / ${formatObjectCount(effectiveObjects)}（${objectsPct.toFixed(1)}%）`
                          : `对象 ${formatObjectCount(effectiveObjects)} 个`}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 border-t border-dashed border-border/70 pt-3">
                    {isActive ? (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground/90">
                          <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="truncate">密钥与账号维护</span>
                          <span className={`inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-normal ${badge.className}`}>
                            {item.client_secret_delivery === "open" ? "可领取" : "已归档"}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          data-testid="va-open-detail"
                          title="维护配额与密钥"
                          aria-label={`维护 ${item.public_account_id} 的密钥与配额`}
                          onClick={() => void openDetail(item, "secret")}
                        >
                          <Settings2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <span className="truncate text-[11px] text-muted-foreground">
                          {item.status === "submitted" && !queue
                            ? "等待管理员审核"
                            : item.status === "approved"
                              ? (INIT_LABEL[item.init_status] || "等待初始化")
                              : "申请已结束"}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.status === "submitted" && !queue ? (
                            <Button type="button" size="sm" variant="outline" className="h-7 px-2.5" disabled={busy} onClick={() => setWithdrawTarget(item)}>
                              撤回
                            </Button>
                          ) : null}
                          {queue && item.status === "submitted" ? (
                            <>
                              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5" disabled={busy} onClick={() => { setRejectTarget(item); setRejectReason("") }}>
                                拒绝
                              </Button>
                              <Button type="button" size="sm" className="h-7 px-2.5" disabled={busy} onClick={() => openApprove(item)}>
                                批准
                              </Button>
                            </>
                          ) : null}
                          {item.status === "approved" && item.init_status !== "active" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5"
                              disabled={busy}
                              onClick={() => void runRowAction(
                                item.application_id,
                                () => (item.init_status === "failed"
                                  ? retryAccountInit(token || "", item.application_id)
                                  : advanceAccountApplication(token || "", item.application_id)
                                ).then(() => undefined),
                                item.init_status === "failed" ? "已重新开始初始化" : "已继续初始化",
                              )}
                            >
                              {item.init_status === "failed" ? "重试初始化" : "继续初始化"}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {detailItem ? (() => {
        const currentBytesTotal = detailAccount?.quota_bytes_total ?? detailItem.current_quota_bytes ?? detailItem.approved_quota_bytes
        const currentObjectsTotal = detailAccount?.quota_objects_total ?? detailItem.current_quota_objects ?? detailItem.approved_quota_objects
        const allocatedBytes = detailAccount?.quota_bytes_allocated ?? detailItem.quota_bytes_allocated ?? 0
        const allocatedObjects = detailAccount?.quota_objects_allocated ?? detailItem.quota_objects_allocated ?? 0
        const occupiedBytesVal = detailAccount?.occupied_bytes ?? detailItem.occupied_bytes ?? 0
        const occupiedObjectsVal = detailAccount ? accountOccupiedObjects(detailAccount) : (detailItem.occupied_objects ?? 0)
        const minBytes = Math.max(allocatedBytes, occupiedBytesVal)
        const minObjects = Math.max(allocatedObjects, occupiedObjectsVal)
        const draftBytes = composeBytes(quotaAmount, quotaUnit)
        const draftObjects = parseQuotaObjects(quotaObjects)
        const quotaInvalid = !detailAccount
          || draftBytes === null
          || draftObjects === null
          || draftBytes < minBytes
          || draftObjects < minObjects
        const badge = deliveryBadge(detailItem.client_secret_delivery)
        const busy = busyId === detailItem.application_id

        return (
          <Modal
            title={detailItem.public_account_id}
            contentClassName="max-w-xl"
            onClose={() => { if (!adjustingQuota) setDetailItem(null) }}
            disableClose={adjustingQuota}
          >
            <div className="space-y-4 text-sm" data-testid="virtual-account-detail">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${statusPillClass(detailItem)}`}>
                  {statusPillText(detailItem)}
                </span>
                <span className="font-mono">{detailItem.application_id}</span>
                {detailAccount ? (
                  <>
                    <span>·</span>
                    <span>版本 {detailAccount.revision}</span>
                  </>
                ) : null}
                <span>·</span>
                <span>申请人 {detailItem.owner_username || "—"}</span>
              </div>

              <div className="inline-flex w-full rounded-xl border border-border bg-muted/40 p-1" role="tablist" aria-label="虚拟账号维护分栏">
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "quota"}
                  data-testid="va-tab-quota"
                  onClick={() => setDetailTab("quota")}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${detailTab === "quota" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  配额与占用
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "secret"}
                  data-testid="va-tab-secret"
                  onClick={() => setDetailTab("secret")}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${detailTab === "secret" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden />
                  密钥与管理
                </button>
              </div>

              {detailTab === "quota" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">空间配额</span>
                        <span className="font-mono font-medium text-foreground">
                          {formatQuotaBytes(allocatedBytes)} / {formatQuotaBytes(currentBytesTotal)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary/80"
                          style={{ width: `${quotaPercent(allocatedBytes, currentBytesTotal)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        已占 {formatQuotaBytes(occupiedBytesVal)} · 可调下限 {formatQuotaBytes(minBytes)}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">对象配额</span>
                        <span className="font-mono font-medium text-foreground">
                          {formatObjectCount(allocatedObjects)} / {formatObjectCount(currentObjectsTotal)} 个
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary/80"
                          style={{ width: `${quotaPercent(allocatedObjects, currentObjectsTotal)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        已占 {formatObjectCount(occupiedObjectsVal)} · 可调下限 {formatObjectCount(minObjects)} 个
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border/60 bg-background/50 px-3 py-2 text-[11px] text-muted-foreground">
                    初始期望配额：<span className="font-mono text-foreground">{formatQuotaBytes(detailItem.requested_quota_bytes)} / {formatObjectCount(detailItem.requested_quota_objects)} 个对象</span>
                  </div>

                  {loadingDetailAccount ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      正在读取最新配额信息
                    </div>
                  ) : isAdmin && detailAccount ? (
                    <>
                      <DualQuotaInputs
                        idPrefix="va-detail-quota"
                        spaceAmount={quotaAmount}
                        spaceUnit={quotaUnit}
                        objectsValue={quotaObjects}
                        autoObjects={quotaAutoObjects}
                        onSpaceAmountChange={setQuotaAmount}
                        onSpaceUnitChange={setQuotaUnit}
                        onObjectsChange={setQuotaObjects}
                        onAutoObjectsChange={setQuotaAutoObjects}
                        spaceLabel="新空间配额"
                        objectsLabel="新对象配额"
                        spaceTestId="account-quota-space"
                        unitTestId="account-quota-unit"
                        objectsTestId="account-quota-objects"
                        minBytes={minBytes}
                        minObjects={minObjects}
                      />
                      <div>
                        <Label htmlFor="va-detail-quota-reason">调整说明（可选，用于审计留痕）</Label>
                        <Input
                          id="va-detail-quota-reason"
                          data-testid="account-quota-reason"
                          value={quotaReason}
                          onChange={(event) => setQuotaReason(event.target.value)}
                          placeholder="例如：配合新业务开通扩容对象数配额"
                          className="mt-1.5"
                        />
                      </div>
                      <div className="flex justify-end gap-2 border-t border-border/70 pt-3">
                        <Button type="button" variant="outline" size="sm" disabled={adjustingQuota} onClick={() => setDetailItem(null)}>
                          关闭
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          data-testid="account-quota-submit"
                          disabled={adjustingQuota || quotaInvalid}
                          onClick={() => void submitAccountQuota()}
                        >
                          {adjustingQuota ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          {adjustingQuota ? "保存中" : "保存配额"}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <p className="text-xs text-muted-foreground">
                        {isAdmin ? "未获取到最新账号版本，暂不可调整配额。" : "只有管理员可以调整虚拟账号总配额。"}
                      </p>
                      <Button type="button" variant="outline" size="sm" onClick={() => setDetailItem(null)}>
                        关闭
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                          <span>管理密钥交付状态</span>
                          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">{badge.note}</p>
                      </div>
                      {detailItem.client_secret_delivery === "open" ? (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 shrink-0 rounded-lg px-2.5"
                          disabled={busy}
                          onClick={() => void runRowAction(
                            detailItem.application_id,
                            async () => {
                              const result = await deliverAccountSecret(token || "", detailItem.public_account_id)
                              setSecret(result.client_secret)
                            },
                            "密钥已准备好，只显示这一次",
                          )}
                        >
                          领取密钥
                        </Button>
                      ) : null}
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
                      <div>
                        <span className="text-muted-foreground/70">client_id：</span>
                        <span className="font-mono text-foreground">{detailItem.public_account_id}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground/70">account_id：</span>
                        <span className="font-mono text-foreground">{detailItem.account_id || "—"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-3.5">
                    <div className="text-xs font-medium text-foreground">密钥轮换（危险操作）</div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      以下操作只影响机器账号的 OAuth2 管理密钥，不会影响下属二级租户及其 API Key。
                    </p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-destructive">重新生成密钥</div>
                        <div className="text-[11px] text-muted-foreground">旧密钥与已发出的刷新令牌会立即失效，新密钥只显示一次。</div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-7 shrink-0 rounded-lg px-2.5"
                        disabled={busy}
                        onClick={() => void prepareRotate(detailItem)}
                      >
                        <RefreshCw className="mr-1 h-3 w-3" />
                        重新生成密钥
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Modal>
        )
      })() : null}

      {applyOpen ? (
        <Modal title="申请虚拟账号" onClose={() => { if (!submitting) setApplyOpen(false) }} disableClose={submitting}>
          <div className="space-y-4 p-1 text-sm">
            <div>
              <Label htmlFor="public-account-id">account id</Label>
              <Input id="public-account-id" value={publicId} onChange={(event) => setPublicId(event.target.value)} placeholder="4 到 32 位小写字母、数字或连字符" autoComplete="off" className="mt-1.5" />
            </div>
            <div>
              <Label htmlFor="purpose">用途</Label>
              <Input id="purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} className="mt-1.5" />
            </div>
            <DualQuotaInputs
              idPrefix="apply-quota"
              spaceAmount={applyAmount}
              spaceUnit={applyUnit}
              objectsValue={applyObjects}
              autoObjects={applyAutoObjects}
              onSpaceAmountChange={setApplyAmount}
              onSpaceUnitChange={setApplyUnit}
              onObjectsChange={setApplyObjects}
              onAutoObjectsChange={setApplyAutoObjects}
              spaceLabel="期望空间配额"
              objectsLabel="期望对象配额"
              spaceTestId="apply-quota-space"
              unitTestId="apply-quota-unit"
              objectsTestId="apply-quota-objects"
            />
            <p className="text-[11px] text-muted-foreground">这里不创建登录用户。密钥由系统在审核通过并初始化完成后生成，并且只展示一次。</p>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={() => setApplyOpen(false)}>取消</Button>
              <Button type="button" size="sm" disabled={submitting} onClick={() => void submitApplication()}>
                {submitting ? "提交中" : "提交申请"}
              </Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}

      {withdrawTarget ? (
        <Modal title="确认撤回申请" onClose={() => setWithdrawTarget(null)}>
          <div className="space-y-4 text-sm">
            <p className="text-[13px] text-muted-foreground">撤回后 account id「{withdrawTarget.public_account_id}」会立即释放。</p>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setWithdrawTarget(null)}>取消</Button>
              <Button type="button" size="sm" onClick={() => {
                const target = withdrawTarget
                setWithdrawTarget(null)
                void runRowAction(target.application_id, () => withdrawAccountApplication(token || "", target).then(() => undefined), "申请已撤回")
              }}>确认撤回</Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}

      {approveTarget ? (
        <Modal title="确认批准申请" onClose={() => setApproveTarget(null)}>
          <div className="space-y-4 text-sm">
            <p className="text-[13px] text-muted-foreground">
              批准「{approveTarget.public_account_id}」，申请人期望配额 {formatQuotaBytes(approveTarget.requested_quota_bytes)} / {formatObjectCount(approveTarget.requested_quota_objects)} 个对象。
            </p>
            <DualQuotaInputs
              idPrefix="approve-quota"
              spaceAmount={approveAmount}
              spaceUnit={approveUnit}
              objectsValue={approveObjects}
              autoObjects={approveAutoObjects}
              onSpaceAmountChange={setApproveAmount}
              onSpaceUnitChange={setApproveUnit}
              onObjectsChange={setApproveObjects}
              onAutoObjectsChange={setApproveAutoObjects}
              spaceLabel="核准空间配额"
              objectsLabel="核准对象配额"
              spaceTestId="approve-quota-space"
              unitTestId="approve-quota-unit"
              objectsTestId="approve-quota-objects"
            />
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setApproveTarget(null)}>取消</Button>
              <Button type="button" size="sm" onClick={() => {
                const target = approveTarget
                const bytes = composeBytes(approveAmount, approveUnit)
                const objects = parseQuotaObjects(approveObjects)
                if (bytes === null || bytes <= 0) {
                  showErrorToast("请输入大于 0 的有效核准空间配额")
                  return
                }
                if (objects === null) {
                  showErrorToast("请输入有效的非负整数核准对象配额")
                  return
                }
                setApproveTarget(null)
                void runRowAction(
                  target.application_id,
                  () => approveAccountApplication(token || "", target, bytes, objects).then(() => undefined),
                  "申请已批准",
                )
              }}>确认批准</Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}

      {rejectTarget ? (
        <Modal title="拒绝申请" onClose={() => { if (!rejecting) setRejectTarget(null) }} disableClose={rejecting}>
          <div className="space-y-4 text-sm">
            <div>
              <Label htmlFor="reject-reason">原因</Label>
              <Input id="reject-reason" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="mt-1.5" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" disabled={rejecting} onClick={() => setRejectTarget(null)}>取消</Button>
              <Button type="button" size="sm" disabled={rejecting || !token} onClick={() => {
                if (!token || !rejectTarget) return
                const target = rejectTarget
                setRejecting(true)
                void rejectAccountApplication(token, target, rejectReason).then(async () => {
                  setRejectTarget(null)
                  showSuccessToast("申请已拒绝")
                  await load()
                }).catch((caught) => showErrorToast(messageOf(caught))).finally(() => setRejecting(false))
              }}>{rejecting ? "提交中" : "确认拒绝"}</Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}

      {rotateTarget ? (
        <Modal title="确认重新生成密钥" onClose={() => setRotateTarget(null)}>
          <div className="space-y-4 text-sm">
            <p className="text-[13px] text-muted-foreground">重新生成后，旧的账号管理密钥和已发出的刷新令牌会立即失效。租户 API 密钥不受影响。新的管理密钥只显示一次。</p>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setRotateTarget(null)}>取消</Button>
              <Button type="button" variant="destructive" size="sm" onClick={() => {
                const target = rotateTarget
                setRotateTarget(null)
                void runRowAction(target.application_id, async () => {
                  const revision = await readAccountRevision(target)
                  if (revision === undefined) {
                    throw new Error("没有读到这个账号的版本，不能重新生成")
                  }
                  const result = await rotateAccountSecret(token || "", target.public_account_id, revision)
                  setSecret(result.client_secret)
                }, "新密钥已生成")
              }}>确认重新生成</Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}

      {secret ? (
        <Modal title="client_secret 只显示这一次" onClose={() => setSecret("")}>
          <div className="space-y-4 text-sm">
            <p className="text-[13px] text-muted-foreground">
              请妥善保存以下密钥，<span className="text-red-500">该值只会展示一次</span>。它用来换取有时效的 token，不能用来登录 Stor。
            </p>
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <div className="text-[11px] text-muted-foreground/70">client_secret</div>
              <p className="mt-1 break-all font-mono text-sm text-foreground" data-testid="client-secret-once">{secret}</p>
            </div>
            <DialogFooter>
              <Button type="button" size="sm" onClick={() => setSecret("")}>我已保存</Button>
            </DialogFooter>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
