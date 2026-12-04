// 「虚拟账号功能引导」内容源：面向虚拟账号使用者（申请人、管理员与外部业务系统集成方）。
// 页面展示与右上角导出的 Markdown 文档共用同一份结构化数据，避免两端内容漂移。

import {
  appendVsEndpointModulesMarkdown,
  appendVsEnvMarkdown,
  appendVsModulesSummaryMarkdown,
  codeFence,
  markdownTable,
  type VsErrorRow,
  type VsGuideEndpoint,
  type VsGuideModule,
} from "./virtual-guide-shared"

export const VIRTUAL_ACCOUNT_GUIDE_MODULES: readonly VsGuideModule[] = [
  {
    id: "oauth-and-account",
    title: "OAuth2 换票与账号查询",
    description: "通过 client_id 与 client_secret 换取和轮换访问令牌，并查询虚拟账号归属区域与配额总账。",
  },
  {
    id: "tenant-lifecycle",
    title: "租户创建与生命周期治理",
    description: "幂等创建二级租户、查询列表与版本、使用 If-Match 调整配额，以及执行冻结、解冻、注销与撤销注销。",
  },
  {
    id: "tenant-keys",
    title: "租户 API Key 签发与吊销",
    description: "为活跃租户签发新的数据面 X-API-Key 凭据、查询密钥元数据列表或立即吊销已泄露密钥。",
  },
]

export const VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS: readonly VsGuideEndpoint[] = [
  {
    id: "vs-ready",
    module: "oauth-and-account",
    method: "GET",
    path: "/api/virtual-storage/v1/ready",
    summary: "检查虚拟存储服务就绪状态",
    description: "公共健康检查接口，确认当前节点数据库事务模式、节点区域与虚拟账号归属区域。测试机独立服务端口 8443 也提供 /ready。",
    authBadge: "公共接口 · 无需凭据",
    params: [],
    notes: [
      "/ready 与 /api/virtual-storage/v1/ready 不跨节点转发，返回的是当前接入节点自身的进程状态与配置的 home_region。",
    ],
    examples: {
      http: "GET /api/virtual-storage/v1/ready HTTP/1.1",
      curl: `curl -sS --show-error "\${VS_BASE_URL}/api/virtual-storage/v1/ready"`,
      python: `status, body = call_json("GET", "/api/virtual-storage/v1/ready")`,
    },
    response: `{
  "status": "ok",
  "region": "tianjin",
  "home_region": "tianjin",
  "transactions": true,
  "mode": "replica_set",
  "service": "virtual-storage"
}`,
  },
  {
    id: "oauth2-token",
    module: "oauth-and-account",
    method: "POST",
    path: "/oauth2/token",
    summary: "以 client_secret 换取 access_token 与 refresh_token",
    description: "使用 HTTP Basic 携带 client_id（即公开 account_id）与 client_secret 换取机器访问令牌。非归属区域会自动转发到归属区域签发。",
    authBadge: "HTTP Basic · base64(urlencode(client_id):urlencode(client_secret))",
    params: [
      {
        title: "Headers",
        rows: [
          {
            name: "Authorization",
            type: "string",
            required: true,
            description: "Basic base64(urlencode(client_id):urlencode(client_secret))。",
          },
          {
            name: "Content-Type",
            type: "string",
            required: true,
            description: "application/x-www-form-urlencoded",
          },
        ],
      },
      {
        title: "Form Body",
        rows: [
          {
            name: "grant_type",
            type: "string",
            required: true,
            description: "固定填写 client_credentials。",
          },
          {
            name: "scope",
            type: "string",
            description: "可选；若传入则仅允许 vs.account.manage，超出范围会返回 invalid_scope。",
          },
        ],
      },
    ],
    notes: [
      "严禁把 client_id 或 client_secret 放进表单请求体（否则返回 HTTP 400 invalid_request）。",
      "client_secret 只在换票和刷新时使用，不能直接作为 Bearer 调用管理接口。",
      "若虚拟账号尚未完成初始化（init_status != active），换票会失败。",
    ],
    examples: {
      http: `POST /oauth2/token HTTP/1.1
Authorization: Basic <base64(urlencode(client_id):urlencode(client_secret))>
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials`,
      curl: `curl -sS --show-error -X POST \\
  -u "\${VS_CLIENT_ID}:\${VS_CLIENT_SECRET}" \\
  -d "grant_type=client_credentials" \\
  "\${VS_BASE_URL}/oauth2/token"`,
      python: `status, token_resp = oauth_post("/oauth2/token", {"grant_type": "client_credentials"})
access_token = token_resp["access_token"]
refresh_token = token_resp["refresh_token"]`,
    },
    response: `{
  "access_token": "<JWT>",
  "refresh_token": "<opaque-refresh-token>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "vs.account.manage"
}`,
  },
  {
    id: "oauth2-refresh",
    module: "oauth-and-account",
    method: "POST",
    path: "/oauth2/refresh",
    summary: "轮换刷新 access_token 与 refresh_token",
    description: "在 access_token 到期（默认 3600 秒）前刷新令牌。refresh_token 有效期 7 天，每次刷新都会签发新的 refresh_token 并立即作废旧 refresh_token。",
    authBadge: "HTTP Basic + refresh_token",
    params: [
      {
        title: "Headers",
        rows: [
          {
            name: "Authorization",
            type: "string",
            required: true,
            description: "仍然必须携带与换票相同的 HTTP Basic 客户端认证头。",
          },
          {
            name: "Content-Type",
            type: "string",
            required: true,
            description: "application/x-www-form-urlencoded",
          },
        ],
      },
      {
        title: "Form Body",
        rows: [
          {
            name: "grant_type",
            type: "string",
            required: true,
            description: "固定填写 refresh_token。",
          },
          {
            name: "refresh_token",
            type: "string",
            required: true,
            description: "上一次换票或刷新返回的 refresh_token。",
          },
        ],
      },
    ],
    notes: [
      "重放已经被使用过的旧 refresh_token 会返回 HTTP 400 invalid_grant。",
      "在 Stor 控制台重新生成 client_secret 后，所有已签发的 access_token 与 refresh_token 均会立即失效。",
    ],
    examples: {
      http: `POST /oauth2/refresh HTTP/1.1
Authorization: Basic <base64(urlencode(client_id):urlencode(client_secret))>
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&refresh_token=<refresh_token>`,
      curl: `curl -sS --show-error -X POST \\
  -u "\${VS_CLIENT_ID}:\${VS_CLIENT_SECRET}" \\
  -d "grant_type=refresh_token&refresh_token=\${VS_REFRESH_TOKEN}" \\
  "\${VS_BASE_URL}/oauth2/refresh"`,
      python: `status, refreshed = oauth_post(
    "/oauth2/refresh",
    {"grant_type": "refresh_token", "refresh_token": refresh_token},
)
access_token = refreshed["access_token"]
refresh_token = refreshed["refresh_token"]`,
    },
    response: `{
  "access_token": "<new-JWT>",
  "refresh_token": "<new-opaque-refresh-token>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "vs.account.manage"
}`,
  },
  {
    id: "account-read",
    module: "oauth-and-account",
    method: "GET",
    path: "/api/virtual-storage/v1/accounts/{account_id}",
    summary: "查询虚拟账号信息与配额账本",
    description: "返回虚拟账号的归属区域、存储池、总量配额、已分配给租户配额以及各状态占用明细。",
    authBadge: "OAuth2 Bearer · sub 必须等于 {account_id}",
    params: [
      {
        title: "Path",
        rows: [
          {
            name: "account_id",
            type: "string",
            required: true,
            description: "公开 account_id（与 client_id 一致）。token 的 sub 不匹配时返回 403 ACCOUNT_SCOPE_MISMATCH。",
          },
        ],
      },
      {
        title: "Headers",
        rows: [
          {
            name: "Authorization",
            type: "string",
            required: true,
            description: "Bearer <access_token>（仅接受 OAuth2 签发的机器 access_token）。",
          },
        ],
      },
    ],
    notes: [
      "响应中的 management_credential_hint 仅是脱敏尾号提示，不是可用凭据。",
      "quota_bytes_allocated 表示已划拨给未注销租户的配额总和；新建租户或扩容从 quota_bytes_total - quota_bytes_allocated 中扣除。",
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/accounts/apps HTTP/1.1
Authorization: Bearer <access_token>`,
      curl: `curl -sS --show-error \\
  -H "Authorization: Bearer \${ACCESS_TOKEN}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/accounts/\${VS_CLIENT_ID}"`,
      python: `status, account = mgmt_call("GET", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}")`,
    },
    response: `{
  "account_id": "acct_...",
  "app_name": "apps",
  "public_account_id": "apps",
  "credential_version": 1,
  "display_name": "apps",
  "home_region": "tianjin",
  "pool_id": "vs-pool-tianjin",
  "enabled": true,
  "management_credential_hint": "…a1b2",
  "quota_bytes_total": 10737418240,
  "quota_bytes_allocated": 1048576,
  "quota_bytes_used": 0,
  "quota_bytes_reserved": 0,
  "quota_bytes_trashed": 0,
  "quota_objects_total": 100000,
  "quota_objects_allocated": 20,
  "quota_objects_used": 0,
  "quota_objects_reserved": 0,
  "quota_objects_trashed": 0,
  "revision": 1
}`,
  },
  {
    id: "tenant-create",
    module: "tenant-lifecycle",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants",
    summary: "幂等创建租户并领取初始 X-API-Key",
    description: "从虚拟账号剩余可分配配额中划出额度创建二级租户，并生成（或写入自填的）租户数据面 api_key。",
    authBadge: "OAuth2 Bearer + Idempotency-Key",
    params: [
      {
        title: "Headers",
        rows: [
          {
            name: "Authorization",
            type: "string",
            required: true,
            description: "Bearer <access_token>",
          },
          {
            name: "Idempotency-Key",
            type: "string",
            required: true,
            description: "必填。每次新建租户请使用唯一随机键；缺省返回 400 IDEMPOTENCY_REQUIRED。",
          },
          {
            name: "Content-Type",
            type: "string",
            required: true,
            description: "application/json",
          },
        ],
      },
      {
        title: "Body",
        rows: [
          {
            name: "external_tenant_id",
            type: "string",
            required: true,
            description: "业务侧租户标识。同账号下未注销租户不可重复（冲突返回 409 TENANT_ACTIVE）。",
          },
          {
            name: "logical_name",
            type: "string",
            required: true,
            description: "租户展示名称。同账号下未注销租户不可重复。",
          },
          {
            name: "quota_bytes",
            type: "integer",
            required: true,
            description: "字节配额（单位为 Byte，如 1 MiB = 1048576）。",
          },
          {
            name: "quota_objects",
            type: "integer",
            required: true,
            description: "对象数量上限。",
          },
          {
            name: "key_ttl_seconds",
            type: "integer",
            description: "可选；初始租户 Key 有效期（秒），默认 2592000（30 天）。",
          },
          {
            name: "tenant_credential",
            type: "string",
            description: "可选；自填租户凭证（20–128 位且不含空白）。留空则由服务端生成 vst_ 开头密钥。",
          },
        ],
      },
    ],
    notes: [
      "使用同一 Idempotency-Key 且请求参数完全一致重放：交付窗口内（默认 600 秒）返回相同 api_key 与 plaintext_available=true；超时后仅返回 key_id/key_hint 与 plaintext_available=false。",
      "使用同一 Idempotency-Key 但更改参数（如 logical_name 或配额），返回 409 IDEMPOTENCY_MISMATCH。",
      "租户完全注销并清除后，原 external_tenant_id 与 logical_name 可再次创建，新记录的 generation 会递增。",
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants HTTP/1.1
Authorization: Bearer <access_token>
Idempotency-Key: idem-tenant-001
Content-Type: application/json

{
  "external_tenant_id": "ext-org-1001",
  "logical_name": "财务归档租户",
  "quota_bytes": 104857600,
  "quota_objects": 1000
}`,
      curl: `curl -sS --show-error -X POST \\
  -H "Authorization: Bearer \${ACCESS_TOKEN}" \\
  -H "Idempotency-Key: idem-$(uuidgen)" \\
  -H "Content-Type: application/json" \\
  -d '{"external_tenant_id":"ext-demo-01","logical_name":"demo-01","quota_bytes":1048576,"quota_objects":20}' \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/accounts/\${VS_CLIENT_ID}/tenants"`,
      python: `status, created = mgmt_call(
    "POST",
    f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants",
    body={
        "external_tenant_id": "ext-demo-01",
        "logical_name": "demo-01",
        "quota_bytes": 1048576,
        "quota_objects": 20,
    },
    extra_headers={"Idempotency-Key": f"idem-{uuid.uuid4().hex}"},
)`,
    },
    response: `{
  "tenant_id": "tn_...",
  "generation": 1,
  "key_id": "key_...",
  "key_hint": "…9f2a",
  "key_expires_at": "2027-01-03T06:00:00+00:00",
  "delivery_expires_at": "2026-12-04T06:10:00+00:00",
  "logical_name": "demo-01",
  "external_tenant_id": "ext-demo-01",
  "api_key": "vst_...",
  "plaintext_available": true,
  "delivery_expired": false
}`,
  },
  {
    id: "tenant-list",
    module: "tenant-lifecycle",
    method: "GET",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants",
    summary: "列出虚拟账号下全部租户",
    description: "返回 JSON 数组（不是 {\"data\": [...]} 包装），包含租户状态、代际、revision 与配额占用。列表中永不返回 api_key 明文。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
        ],
      },
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/accounts/apps/tenants HTTP/1.1
Authorization: Bearer <access_token>`,
      curl: `curl -sS --show-error \\
  -H "Authorization: Bearer \${ACCESS_TOKEN}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/accounts/\${VS_CLIENT_ID}/tenants"`,
      python: `status, tenants = mgmt_call("GET", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants")`,
    },
    response: `[
  {
    "tenant_id": "tn_...",
    "account_id": "acct_...",
    "external_tenant_id": "ext-demo-01",
    "logical_name": "demo-01",
    "generation": 1,
    "state": "active",
    "purge_started": false,
    "quota_bytes_total": 1048576,
    "quota_bytes_used": 0,
    "quota_bytes_reserved": 0,
    "quota_bytes_trashed": 0,
    "quota_objects_total": 20,
    "quota_objects_used": 0,
    "quota_objects_reserved": 0,
    "quota_objects_trashed": 0,
    "revision": 0
  }
]`,
  },
  {
    id: "tenant-get",
    module: "tenant-lifecycle",
    method: "GET",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}",
    summary: "查询单个租户详情与当前 revision",
    description: "获取单个租户的实时状态（active / frozen / retiring / purge_pending / retired）、配额明细和用于并发控制的 revision。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID（tn_...）" },
        ],
      },
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/accounts/apps/tenants/tn_... HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, detail = mgmt_call("GET", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}")`,
    },
    response: `{
  "tenant_id": "tn_...",
  "account_id": "acct_...",
  "external_tenant_id": "ext-demo-01",
  "logical_name": "demo-01",
  "generation": 1,
  "state": "active",
  "purge_started": false,
  "quota_bytes_total": 1048576,
  "quota_bytes_used": 0,
  "quota_bytes_reserved": 0,
  "quota_bytes_trashed": 0,
  "quota_objects_total": 20,
  "quota_objects_used": 0,
  "quota_objects_reserved": 0,
  "quota_objects_trashed": 0,
  "revision": 0
}`,
  },
  {
    id: "tenant-patch-quota",
    module: "tenant-lifecycle",
    method: "PATCH",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}",
    summary: "带 If-Match 乐观锁调整租户配额",
    description: "修改活跃租户的字节与对象上限。请求头必须携带当前 revision，服务端校验成功并修改后 revision 会加 1。",
    authBadge: "OAuth2 Bearer + If-Match",
    params: [
      {
        title: "Headers",
        rows: [
          { name: "Authorization", type: "string", required: true, description: "Bearer <access_token>" },
          {
            name: "If-Match",
            type: "string",
            required: true,
            description: "当前租户的十进制整数 revision；版本不匹配返回 412 PRECONDITION_FAILED。",
          },
        ],
      },
      {
        title: "Body",
        rows: [
          { name: "quota_bytes", type: "integer", required: true, description: "新的字节总额，不能小于 used + reserved + trashed。" },
          { name: "quota_objects", type: "integer", required: true, description: "新的对象上限，不能小于 used + reserved + trashed。" },
        ],
      },
    ],
    notes: [
      "只有 state=active 的租户允许调整配额。",
      "软删除（trashed）对象仍然占用配额，调低配额时不能压到已占用额度以下（否则返回 409 QUOTA_EXCEEDED）。",
      "调高配额不能超出所属虚拟账号剩余可分配额度。",
    ],
    examples: {
      http: `PATCH /api/virtual-storage/v1/accounts/apps/tenants/tn_... HTTP/1.1
Authorization: Bearer <access_token>
If-Match: 0
Content-Type: application/json

{
  "quota_bytes": 2097152,
  "quota_objects": 50
}`,
      python: `status, updated = mgmt_call(
    "PATCH",
    f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}",
    body={"quota_bytes": 2097152, "quota_objects": 50},
    extra_headers={"If-Match": str(detail["revision"])},
)`,
    },
  },
  {
    id: "tenant-freeze",
    module: "tenant-lifecycle",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/freeze",
    summary: "冻结租户（阻断数据面写入与访问）",
    description: "将 active 租户置为 frozen。冻结后租户侧持有原 X-API-Key 访问数据面会收到 403 TENANT_FROZEN。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants/tn_.../freeze HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, frozen = mgmt_call("POST", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/freeze")`,
    },
  },
  {
    id: "tenant-unfreeze",
    module: "tenant-lifecycle",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/unfreeze",
    summary: "解冻租户（恢复活跃状态）",
    description: "将尚未开始清除（purge_started=false）的 frozen 租户恢复为 active。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants/tn_.../unfreeze HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, active = mgmt_call("POST", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/unfreeze")`,
    },
  },
  {
    id: "tenant-retire",
    module: "tenant-lifecycle",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/retire",
    summary: "注销租户（异步清除并释放配额）",
    description: "将 active 或 frozen 租户置为 retiring 并生成异步 operation_id。后台 Worker 会中止进行中的上传、物理删除全部对象，并把租户配额归还给虚拟账号。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
    ],
    notes: [
      "注销清除由后台 Worker 异步推进。仅在不可逆清除开始前（purge_started=false）支持调用 cancel-retire 撤销。",
      "清除完成后状态进入 retired，外部 ID 与逻辑名释放。",
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants/tn_.../retire HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, retiring = mgmt_call("POST", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/retire")
op_id = retiring["operation_id"]`,
    },
    response: `{
  "operation_id": "op_...",
  "state": "retiring"
}`,
  },
  {
    id: "tenant-cancel-retire",
    module: "tenant-lifecycle",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/cancel-retire",
    summary: "撤销注销（仅限不可逆清除开始前）",
    description: "在 Worker 将租户置为 purge_pending 之前撤销注销。撤销后租户回到 frozen 状态（需额外调用 unfreeze 才恢复写入）。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
    ],
    notes: ["若不可逆清除已开始（purge_started=true 或存在 purge_pending 对象），接口返回 409 CONFLICT。"],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants/tn_.../cancel-retire HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, cancelled = mgmt_call("POST", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/cancel-retire")`,
    },
  },
  {
    id: "operation-read",
    module: "tenant-lifecycle",
    method: "GET",
    path: "/api/virtual-storage/v1/accounts/{account_id}/operations/{operation_id}",
    summary: "查询异步注销任务状态",
    description: "根据 retire 返回的 operation_id 轮询后台清除任务状态（running / succeeded / cancelled）。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "operation_id", type: "string", required: true, description: "操作 ID（op_...）" },
        ],
      },
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/accounts/apps/operations/op_... HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, op = mgmt_call("GET", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/operations/{op_id}")`,
    },
    response: `{
  "operation_id": "op_...",
  "tenant_id": "tn_...",
  "op_type": "retire",
  "state": "succeeded"
}`,
  },
  {
    id: "tenant-key-list",
    module: "tenant-keys",
    method: "GET",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/api-keys",
    summary: "查看租户 API Key 元数据列表",
    description: "列出租户下全部 Key 的标识、掩码提示、用途、启用状态与过期时间。永远不返回明文。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/accounts/apps/tenants/tn_.../api-keys HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, keys = mgmt_call("GET", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/api-keys")`,
    },
    response: `[
  {
    "key_id": "key_...",
    "key_hint": "…9f2a",
    "purpose": "tenant_data",
    "enabled": true,
    "expires_at": "2027-01-03T06:00:00+00:00"
  }
]`,
  },
  {
    id: "tenant-key-issue",
    module: "tenant-keys",
    method: "POST",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/api-keys",
    summary: "为活跃租户签发新 API Key（轮换）",
    description: "为 state=active 的租户新增一把可用的 X-API-Key。新 Key 签发后，旧 Key 在吊销或过期前依然可用，便于业务侧平滑切换。",
    authBadge: "OAuth2 Bearer + Idempotency-Key",
    params: [
      {
        title: "Headers",
        rows: [
          { name: "Authorization", type: "string", required: true, description: "Bearer <access_token>" },
          { name: "Idempotency-Key", type: "string", required: true, description: "必填；缺省返回 400 IDEMPOTENCY_REQUIRED。" },
          { name: "Content-Type", type: "string", required: true, description: "application/json" },
        ],
      },
      {
        title: "Body",
        rows: [
          { name: "key_ttl_seconds", type: "integer", description: "可选；自定义有效期（秒），默认 30 天。" },
        ],
      },
    ],
    notes: [
      "即使不需要可选参数，仍需传入合法 JSON 对象（例如 {}）。",
      "明文 api_key 同样只在本次响应及交付窗口重放内返回，拿到后请安全交付给租户方。",
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/accounts/apps/tenants/tn_.../api-keys HTTP/1.1
Authorization: Bearer <access_token>
Idempotency-Key: idem-key-002
Content-Type: application/json

{}`,
      python: `status, issued = mgmt_call(
    "POST",
    f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/api-keys",
    body={},
    extra_headers={"Idempotency-Key": f"key-{uuid.uuid4().hex}"},
)`,
    },
  },
  {
    id: "tenant-key-revoke",
    module: "tenant-keys",
    method: "DELETE",
    path: "/api/virtual-storage/v1/accounts/{account_id}/tenants/{tenant_id}/api-keys/{key_id}",
    summary: "吊销指定租户 API Key",
    description: "立即停用指定 key_id。被吊销后，该密钥再访问租户数据面接口会立即返回 401 INVALID_CREDENTIAL。",
    authBadge: "OAuth2 Bearer",
    params: [
      {
        title: "Path",
        rows: [
          { name: "account_id", type: "string", required: true, description: "公开 account_id" },
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "key_id", type: "string", required: true, description: "密钥 ID（key_...）" },
        ],
      },
    ],
    examples: {
      http: `DELETE /api/virtual-storage/v1/accounts/apps/tenants/tn_.../api-keys/key_... HTTP/1.1
Authorization: Bearer <access_token>`,
      python: `status, revoked = mgmt_call("DELETE", f"/api/virtual-storage/v1/accounts/{CLIENT_ID}/tenants/{tenant_id}/api-keys/{key_id}")`,
    },
    response: `{
  "key_id": "key_...",
  "enabled": false
}`,
  },
]

export const VIRTUAL_ACCOUNT_PYTHON_DEMO = `# 虚拟账号管理面最小可运行示例（Python 3 标准库，无需 pip 安装）
# 环境变量：
#   VS_BASE_URL=https://stor.1oa.com.cn       # 测试机可用 https://10.32.12.110:8443
#   VS_CLIENT_ID=<公开 account_id>
#   VS_CLIENT_SECRET=<在控制台交付窗口或重新生成后领取的密钥>
#   VS_INSECURE_TLS=1                        # 仅测试机自签证书联调时开启，生产禁止设置
import base64
import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("VS_BASE_URL", "https://stor.1oa.com.cn").rstrip("/")
CLIENT_ID = os.environ["VS_CLIENT_ID"].strip()
CLIENT_SECRET = os.environ["VS_CLIENT_SECRET"].strip()
CTX = ssl._create_unverified_context() if os.getenv("VS_INSECURE_TLS") == "1" else None


def oauth_post(path: str, form: dict[str, str]):
    raw_basic = (
        f"{urllib.parse.quote(CLIENT_ID, safe='')}:{urllib.parse.quote(CLIENT_SECRET, safe='')}"
    ).encode("utf-8")
    headers = {
        "Authorization": "Basic " + base64.b64encode(raw_basic).decode("ascii"),
        "Content-Type": "application/x-www-form-urlencoded",
    }
    req = urllib.request.Request(
        BASE + path,
        data=urllib.parse.urlencode(form).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, context=CTX, timeout=40) as res:
        return res.status, json.loads(res.read().decode("utf-8") or "{}")


def mgmt_call(method: str, path: str, token: str, body=None, extra_headers=None):
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    if extra_headers:
        headers.update(extra_headers)
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=40) as res:
            raw = res.read()
            return res.status, json.loads(raw.decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        try:
            parsed = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            parsed = {"message": raw[:200].decode("utf-8", "replace")}
        return exc.code, parsed


def main() -> None:
    run_id = uuid.uuid4().hex[:10]

    # 1. 换票与轮换刷新
    tok_status, tok = oauth_post("/oauth2/token", {"grant_type": "client_credentials"})
    print("oauth_token:", tok_status, "expires_in=", tok.get("expires_in"))
    ref_status, ref = oauth_post(
        "/oauth2/refresh",
        {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"]},
    )
    print("oauth_refresh:", ref_status, "rotated=", ref.get("refresh_token") != tok.get("refresh_token"))
    access_token = ref["access_token"]

    # 2. 查询账号配额
    acct_prefix = f"/api/virtual-storage/v1/accounts/{urllib.parse.quote(CLIENT_ID, safe='')}"
    status, account = mgmt_call("GET", acct_prefix, access_token)
    print("account:", status, account.get("home_region"), account.get("quota_bytes_total"))

    # 3. 幂等创建租户（api_key 切勿写入日志或仓库，需通过安全通道转交给租户使用方）
    idem = f"idem-{run_id}"
    payload = {
        "external_tenant_id": f"ext-{run_id}",
        "logical_name": f"name-{run_id}",
        "quota_bytes": 1048576,
        "quota_objects": 20,
    }
    status, created = mgmt_call("POST", f"{acct_prefix}/tenants", access_token, payload, {"Idempotency-Key": idem})
    print("create_tenant:", status, created.get("tenant_id"), "plaintext_available=", created.get("plaintext_available"))
    tenant_id = created["tenant_id"]

    # 4. 读取当前 revision 并用 If-Match 调整配额
    status, detail = mgmt_call("GET", f"{acct_prefix}/tenants/{tenant_id}", access_token)
    status, patched = mgmt_call(
        "PATCH",
        f"{acct_prefix}/tenants/{tenant_id}",
        access_token,
        {"quota_bytes": 2097152, "quota_objects": 30},
        {"If-Match": str(detail["revision"])},
    )
    print("patch_quota:", status, "new_revision=", patched.get("revision"))

    # 5. 冻结 -> 解冻 -> 注销
    status, frozen = mgmt_call("POST", f"{acct_prefix}/tenants/{tenant_id}/freeze", access_token)
    print("freeze:", status, frozen.get("state"))
    status, unfrozen = mgmt_call("POST", f"{acct_prefix}/tenants/{tenant_id}/unfreeze", access_token)
    print("unfreeze:", status, unfrozen.get("state"))
    status, retired = mgmt_call("POST", f"{acct_prefix}/tenants/{tenant_id}/retire", access_token)
    print("retire:", status, retired.get("state"), retired.get("operation_id"))


if __name__ == "__main__":
    main()`

export const VIRTUAL_ACCOUNT_ERROR_ROWS: readonly VsErrorRow[] = [
  ["invalid_client", "401", "OAuth2 client_id 不存在或 client_secret 错误", "核对 client_id 与 client_secret；若已重新生成密钥请使用最新密钥"],
  ["invalid_request", "400", "请求表单中包含 client_id/client_secret 或缺少 refresh_token", "仅通过 HTTP Basic 头传递客户端凭据，勿将密钥放入表单体"],
  ["invalid_grant", "400", "refresh_token 无效、已过期、已被轮换使用或密钥已重置", "使用最新 refresh_token；若已作废请重新调用 /oauth2/token 换票"],
  ["IDEMPOTENCY_REQUIRED", "400", "POST 创建租户或签发 Key 缺少 Idempotency-Key 头", "每次新建或签发请求都生成新的唯一 Idempotency-Key"],
  ["INVALID_CREDENTIAL", "401", "未携带 Bearer、直接把 client_secret 当 Bearer 或令牌已过期/失效", "先调用 /oauth2/token 换取 access_token 并放入 Authorization: Bearer"],
  ["ACCOUNT_SCOPE_MISMATCH", "403", "access_token 的 sub 与路径中的 {account_id} 不一致", "确保使用对应账号签发的 token 访问所属账号路径"],
  ["TENANT_ACTIVE / CONFLICT", "409", "同账号下存在未注销的同名租户或状态不允许当前操作", "更换 external_tenant_id/logical_name，或等待原租户完成注销清除"],
  ["IDEMPOTENCY_MISMATCH", "409", "同一 Idempotency-Key 提交了不同的参数", "新业务请求请更换新的 Idempotency-Key"],
  ["QUOTA_EXCEEDED", "409", "账号可分配额度不足，或新配额低于租户当前已占用（含软删除）", "释放冗余租户/对象，或向管理员申请扩容虚拟账号总额"],
  ["PRECONDITION_FAILED", "412", "PATCH 调整配额时 If-Match 与租户当前 revision 不一致", "重新 GET 租户详情获取最新 revision 后重试"],
]

export const VIRTUAL_ACCOUNT_CHECKLIST: readonly string[] = [
  "已在控制台「虚拟账号申请」提交并完成审批初始化（init_status = active），且安全保存一次性的 client_secret 到环境变量 VS_CLIENT_SECRET。",
  "client_secret 仅用于 POST /oauth2/token 与 POST /oauth2/refresh 的 HTTP Basic 认证；绝不放入表单体、浏览器前端、日志或 Authorization: Bearer。",
  "换票（3600s）与刷新（7d，每次滚动轮换新 refresh_token）均已联调通过；了解控制台「重新生成密钥」会使旧密钥及全部已发令牌立即失效。",
  "创建租户与签发 Key 均正确传入 Idempotency-Key，且妥善处理 409 IDEMPOTENCY_MISMATCH 与交付窗口外不再返回 api_key 明文的规则。",
  "生成的租户 X-API-Key 仅在创建或签发窗口内获取一次，并通过安全通道交付给租户侧，列表接口不会返回明文。",
  "调整配额通过 GET 获取最新 revision 并附带 If-Match，能正确处理 412 乐观锁冲突与 409 配额不足。",
  "已验证冻结、解冻、注销及清除前撤销流程；了解注销由后台异步推进且仅清除开始前可撤销。",
]

export function generateVirtualAccountGuideMarkdown(): string {
  const lines: string[] = [
    "# Storagent 虚拟账号功能引导（v1）",
    "",
    "> 本文面向虚拟账号使用者（业务系统接入方 / APPS 集成方），覆盖控制台申请开通、OAuth2 机器认证、二级租户管理 API 与凭据安全边界。",
    "> 如果你是下游**租户使用方**（仅使用 `X-API-Key` 上传、下载与管理文件对象），请查看同文档中心的《租户功能引导》。",
    "",
    "## 角色定位与凭据边界",
    "",
    "虚拟账号（Virtual Account）用于为上游平台或业务系统提供**多租户配额切分与生命周期治理能力**。请严格区分三套身份与凭据：",
    "",
    markdownTable(
      ["凭据类型", "持有者", "用途范围", "禁止行为"],
      [
        ["控制台人用 JWT", "已登录 Stor 控制台的人", "在「虚拟账号申请」提交/审核申请、领取或重新生成密钥、在 HTTPS「租户管理」可视化操作", "不能代替机器 OAuth2 Token 调用自动化管理 API"],
        ["client_id + client_secret", "虚拟账号业务后端（仅服务端）", "仅用于调用 `POST /oauth2/token` 与 `POST /oauth2/refresh`（HTTP Basic）", "不能放进表单体、不能直接当 Bearer、不能当租户 `X-API-Key`、不能登录 Stor"],
        ["OAuth2 access_token", "虚拟账号业务后端", "通过 `Authorization: Bearer <token>` 调用 `/api/virtual-storage/v1/accounts/{account_id}/*` 管理租户", "不能用于租户数据面（`/tenants/{tenant_id}/uploads|objects`），不能跨账号访问"],
        ["租户 api_key（`vst_...`）", "下游租户程序", "通过 `X-API-Key` 调用 `/api/virtual-storage/v1/tenants/{tenant_id}/*` 上传下载文件", "不能用于虚拟账号管理面或换取 OAuth2 Token"],
      ],
    ),
    "",
    "- **单归属区域**：每个虚拟账号的数据和专用存储池绑定在单一归属区域（`home_region`，正式环境默认为天津节点），不做跨区域多副本写入；从非归属节点访问时，请求会自动转发至归属区域处理。",
    "- **虚拟账号不是 Stor 登录用户**：申请虚拟账号不会创建可登录 Stor 控制台的用户名与密码。",
    "",
  ]

  appendVsEnvMarkdown(lines)

  lines.push(
    "## 控制台申请、审批与密钥管理",
    "",
    "1. **提交申请**：登录 Stor 控制台进入「基础数据管理 → 虚拟账号申请」，点击「申请虚拟账号」，填写 `account id`（4–32 位小写字母、数字或连字符 `-`，不可首尾为 `-`，不可使用 `healthz`/`ready`/`oauth2`/`internal`/`console`/`api`）、用途及期望字节/对象配额。撤回或被拒绝会立即释放占用名称并进入终态。",
    "2. **审核与初始化**：管理员审批并确定最终配额后，系统在后台异步创建账号并绑定归属区域专用存储池（`pending` → `initializing` → `active`；失败时可点击「重试初始化」）。只有状态变为 `active` 后才可领取密钥及换票。",
    "3. **领取初始密钥**：变为 `active` 后，交付窗口内（默认 600 秒）可在「虚拟账号申请」页点击「领取密钥」，弹窗**只展示一次** `client_secret` 明文，请立即写入服务端环境变量 `VS_CLIENT_SECRET`。",
    "4. **重新生成密钥（轮换）**：密钥丢失、过期未领或需主动轮换时，账号所有者或超级管理员在 Stor 控制台「虚拟账号申请」页点击「重新生成密钥」（**不提供外部 API 接口**）。重新生成后旧 `client_secret`、旧 `refresh_token` 和未到期 `access_token` 立即全部失效，新密钥只展示一次。",
    "5. **控制台可视化管理租户**：已获授权用户或管理员可通过 HTTPS 访问「基础数据管理 → 租户管理」（HTTP 入口会自动引导跳转至 HTTPS 控制台），创建租户、调整配额、冻结/解冻/注销或签发/吊销租户 `X-API-Key`。",
    "",
    "## 可按需加载的 API 模块",
    "",
  )

  appendVsModulesSummaryMarkdown(lines, VIRTUAL_ACCOUNT_GUIDE_MODULES, VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS)

  lines.push(
    "## 推荐接入步骤",
    "",
    "1. 检查服务就绪状态（`GET /api/virtual-storage/v1/ready` 或测试机 `GET /ready`）。",
    "2. 使用 `VS_CLIENT_ID` 与 `VS_CLIENT_SECRET` 调用 `POST /oauth2/token` 换取 `access_token`（3600 秒）与 `refresh_token`（7 天）；到期前通过 `POST /oauth2/refresh` 轮换新令牌。",
    "3. 调用 `GET /api/virtual-storage/v1/accounts/{account_id}` 核对账户总额度与 `quota_bytes_allocated`。",
    "4. 使用唯一 `Idempotency-Key` 调用 `POST .../tenants` 创建租户，提取一次性 `api_key` 并通过安全通道转交给租户程序；配额单位为字节（Byte）与对象数。",
    "5. 运维期通过 `GET .../tenants/{tenant_id}` 获取 `revision` 后附带 `If-Match` 调用 `PATCH` 调整配额，或执行 `freeze` / `unfreeze` / `retire` / `cancel-retire` 与租户 Key 轮换/吊销。",
    "",
  )

  appendVsEndpointModulesMarkdown(lines, VIRTUAL_ACCOUNT_GUIDE_MODULES, VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS)

  lines.push(
    "## 可复制 Python 客户端示例",
    "",
    "仅依赖 Python 3 标准库，无第三方包要求。切勿将 `VS_CLIENT_SECRET` 或租户 `api_key` 明文写入代码仓库或日志。",
    "",
    codeFence("python", VIRTUAL_ACCOUNT_PYTHON_DEMO),
    "",
    "## 错误码与常见处理",
    "",
    "注意区分两种错误响应体：`/oauth2/*` 遵循 OAuth2 标准返回 `{\"error\", \"error_description\"}`；`/api/virtual-storage/v1/*` 返回 `{\"error_code\", \"message\"}`。",
    "",
    markdownTable(
      ["错误码", "HTTP", "含义", "建议处理"],
      VIRTUAL_ACCOUNT_ERROR_ROWS.map((row) => [...row]),
    ),
    "",
    "## 接入验收清单",
    "",
    ...VIRTUAL_ACCOUNT_CHECKLIST.map((item) => `- [ ] ${item}`),
    "",
  )

  return lines.join("\n")
}
