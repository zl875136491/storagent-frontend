// 「租户功能引导」内容源：面向虚拟账号下游的租户使用方（使用 X-API-Key 对接数据面）。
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

export const TENANT_GUIDE_MODULES: readonly VsGuideModule[] = [
  {
    id: "tenant-health",
    title: "健康检查",
    description: "不携带租户 Key 验证虚拟存储服务可达性与所在区域。",
  },
  {
    id: "tenant-uploads",
    title: "对象上传与分片会话",
    description: "初始化上传、直传原始分片字节、查询已确认分片、异步提交完成以及中止会话。",
  },
  {
    id: "tenant-objects",
    title: "对象列表与下载",
    description: "按前缀列举活跃对象、整对象流式下载以及单一字节 Range 分段读取。",
  },
  {
    id: "tenant-recycle",
    title: "软删除与恢复",
    description: "逻辑删除活跃对象并在 7 天保留期内按 object_id 恢复。",
  },
]

export const TENANT_GUIDE_ENDPOINTS: readonly VsGuideEndpoint[] = [
  {
    id: "tenant-ready",
    module: "tenant-health",
    method: "GET",
    path: "/api/virtual-storage/v1/ready",
    summary: "检查数据面服务就绪状态",
    description: "无需 X-API-Key，用于接入前探测虚拟存储服务是否在线。测试机 8443 独立服务也暴露 /ready。",
    authBadge: "公共接口 · 无需 X-API-Key",
    params: [],
    examples: {
      http: "GET /api/virtual-storage/v1/ready HTTP/1.1",
      curl: `curl -sS --show-error "\${VS_BASE_URL}/api/virtual-storage/v1/ready"`,
      python: `status, ready, _, _ = call("GET", "/api/virtual-storage/v1/ready")`,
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
    id: "tenant-upload-init",
    module: "tenant-uploads",
    method: "POST",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/uploads",
    summary: "初始化上传会话（含零字节快速路径）",
    description: "声明对象名称与完整大小并预留租户配额。非空对象返回 state=uploading 与 upload_id；若 size_bytes 为 0，服务端直接写入并返回 state=completed。",
    authBadge: "X-API-Key（必须与 {tenant_id} 匹配）",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID（tn_...）" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户专属数据面密钥（vst_...）。" },
          { name: "Content-Type", type: "string", required: true, description: "application/json" },
        ],
      },
      {
        title: "Body",
        rows: [
          { name: "object_key", type: "string", required: true, description: "租户内唯一对象逻辑路径，例如 docs/demo.txt。" },
          { name: "size_bytes", type: "integer", required: true, description: "完整文件字节数（>= 0）。为 0 时直接完成并立即生效。" },
          { name: "content_type", type: "string", description: "可选 MIME 类型，默认 application/octet-stream。" },
        ],
      },
    ],
    notes: [
      "若同 tenant_id 下已存在未关闭的同名上传会话，接口会幂等返回原会话。",
      "若同 tenant_id 下已有同名 active / soft_deleted / purge_pending 对象，返回 409 OBJECT_ALREADY_EXISTS。",
      "若租户配额不足（含软删除对象占用）返回 409 QUOTA_EXCEEDED；若租户被冻结返回 403 TENANT_FROZEN。",
      "当 size_bytes 为 0 时，返回体中的 state 直接为 completed 且 reservation_held 为 false，无需上传分片或调用 complete，可直接按 object_id 下载。",
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/tenants/tn_.../uploads HTTP/1.1
X-API-Key: <TENANT_API_KEY>
Content-Type: application/json

{"object_key": "docs/demo.txt", "size_bytes": 15, "content_type": "text/plain"}`,
      curl: `curl -sS --show-error -X POST \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{"object_key":"docs/demo.txt","size_bytes":15,"content_type":"text/plain"}' \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/uploads"`,
      python: `status, upload, _, _ = call("POST", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/uploads", {
    "object_key": "docs/demo.txt",
    "size_bytes": len(blob),
    "content_type": "text/plain",
})`,
    },
    response: `{
  "upload_id": "up_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "object_id": "obj_...",
  "state": "uploading",
  "size_bytes": 15,
  "reservation_held": true,
  "result_uncertain": false,
  "fence_epoch": 1,
  "confirmed_parts": []
}`,
  },
  {
    id: "tenant-upload-part",
    module: "tenant-uploads",
    method: "PUT",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/uploads/{upload_id}/parts/{part_number}",
    summary: "上传分片（原始二进制字节）",
    description: "直接把分片二进制流作为 HTTP 请求体上传。分片序号 part_number 从 1 开始。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "upload_id", type: "string", required: true, description: "初始化返回的 upload_id" },
          { name: "part_number", type: "integer", required: true, description: "分片序号，从 1 开始" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
          { name: "X-Content-SHA256", type: "string", description: "可选；当前分片字节的小写十六进制 SHA-256 摘要，强烈建议传入以校验传输完整性。" },
        ],
      },
      {
        title: "Body",
        rows: [
          { name: "<raw bytes>", type: "binary", required: true, description: "分片原始二进制字节，切勿包装为 multipart/form-data。" },
        ],
      },
    ],
    notes: [
      "若传入 X-Content-SHA256 且与服务端计算摘要不一致，返回 409 CHECKSUM_MISMATCH。",
      "单片字节长度超过初始化声明的 size_bytes 时返回 409 PART_TOO_LARGE。",
      "如果刚初始化时底层存储尚未绑定完成，可能返回 409 NOT_READY，沿同一个 upload_id 重试即可。",
    ],
    examples: {
      http: `PUT /api/virtual-storage/v1/tenants/tn_.../uploads/up_.../parts/1 HTTP/1.1
X-API-Key: <TENANT_API_KEY>
X-Content-SHA256: <lowercase-sha256-hex>

<raw-binary-bytes>`,
      curl: `curl -sS --show-error -X PUT \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  -H "X-Content-SHA256: \${PART_SHA256}" \\
  --data-binary @part1.bin \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/uploads/\${UPLOAD_ID}/parts/1"`,
      python: `digest = hashlib.sha256(chunk).hexdigest()
status, part, _, _ = call(
    "PUT",
    f"/api/virtual-storage/v1/tenants/{TENANT_ID}/uploads/{upload_id}/parts/{part_number}",
    raw=chunk,
    extra={"X-Content-SHA256": digest},
)`,
    },
    response: `{
  "part_number": 1,
  "etag": "d41d8cd98f00b204e9800998ecf8427e",
  "size": 15
}`,
  },
  {
    id: "tenant-upload-get",
    module: "tenant-uploads",
    method: "GET",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/uploads/{upload_id}",
    summary: "查询上传会话进度与已确认分片",
    description: "用于断点续传核对已确认分片（confirmed_parts），或在提交 complete 后轮询会话状态直至变为 completed。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "upload_id", type: "string", required: true, description: "上传会话 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
        ],
      },
    ],
    notes: [
      "会话状态可能是 initializing / uploading / completing / reconciling / completed / aborting / aborted / failed。",
      "若确认分片缺失或客户端断线重连，以服务端返回的 confirmed_parts 为准补传缺失分片，不要自己伪造 ETag。",
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/tenants/tn_.../uploads/up_... HTTP/1.1
X-API-Key: <TENANT_API_KEY>`,
      curl: `curl -sS --show-error \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/uploads/\${UPLOAD_ID}"`,
      python: `status, session, _, _ = call("GET", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/uploads/{upload_id}")`,
    },
    response: `{
  "upload_id": "up_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "object_id": "obj_...",
  "state": "completed",
  "size_bytes": 15,
  "reservation_held": false,
  "result_uncertain": false,
  "fence_epoch": 1,
  "confirmed_parts": [
    {"part_number": 1, "etag": "...", "size": 15}
  ]
}`,
  },
  {
    id: "tenant-upload-complete",
    module: "tenant-uploads",
    method: "POST",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/uploads/{upload_id}/complete",
    summary: "提交完成上传（异步 202 收尾）",
    description: "通知服务端按已确认分片清单合并对象。接口返回 HTTP 202，后台 Worker 完成合并并将预留配额转为已用配额后，会话状态变为 completed。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "upload_id", type: "string", required: true, description: "上传会话 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
          { name: "Content-Type", type: "string", required: true, description: "application/json" },
        ],
      },
      {
        title: "Body",
        rows: [
          { name: "{}", type: "object", description: "传空 JSON 对象即可；服务端直接以对象存储已确认分片列表为准。" },
        ],
      },
    ],
    notes: [
      "返回 202 后若立刻下载会返回 404 OBJECT_NOT_FOUND；请先隔约 1 秒轮询 GET .../uploads/{upload_id}，等待 state 变为 completed。",
      "若各分片大小之和与声明的 size_bytes 不符，后台会把会话退回 uploading 状态等待补传。",
    ],
    examples: {
      http: `POST /api/virtual-storage/v1/tenants/tn_.../uploads/up_.../complete HTTP/1.1
X-API-Key: <TENANT_API_KEY>
Content-Type: application/json

{}`,
      curl: `curl -sS --show-error -X POST \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{}' \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/uploads/\${UPLOAD_ID}/complete"`,
      python: `status, done, _, _ = call("POST", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/uploads/{upload_id}/complete", {})
# 返回 202 后轮询会话状态直至 state == "completed"`,
    },
    responseTitle: "Response 202",
    response: `{
  "upload_id": "up_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "object_id": "obj_...",
  "state": "completing",
  "size_bytes": 15,
  "reservation_held": true,
  "result_uncertain": false,
  "fence_epoch": 1,
  "confirmed_parts": [
    {"part_number": 1, "etag": "...", "size": 15}
  ]
}`,
  },
  {
    id: "tenant-upload-abort",
    module: "tenant-uploads",
    method: "DELETE",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/uploads/{upload_id}",
    summary: "中止上传会话并释放预留配额",
    description: "取消未完成的上传会话（置为 aborting），由后台清理已传分片并释放上传预留额度。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "upload_id", type: "string", required: true, description: "上传会话 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
        ],
      },
    ],
    notes: [
      "仅适用于尚未完成（initializing / uploading / aborting 等开放态）的会话；若已 completed 则保持完成态并返回当前会话。",
    ],
    examples: {
      http: `DELETE /api/virtual-storage/v1/tenants/tn_.../uploads/up_... HTTP/1.1
X-API-Key: <TENANT_API_KEY>`,
      curl: `curl -sS --show-error -X DELETE \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/uploads/\${UPLOAD_ID}"`,
      python: `status, aborted, _, _ = call("DELETE", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/uploads/{upload_id}")`,
    },
    response: `{
  "upload_id": "up_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "object_id": "obj_...",
  "state": "aborting",
  "size_bytes": 15,
  "reservation_held": true,
  "result_uncertain": false,
  "fence_epoch": 1,
  "confirmed_parts": []
}`,
  },
  {
    id: "tenant-object-list",
    module: "tenant-objects",
    method: "GET",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/objects",
    summary: "按前缀列举活跃对象",
    description: "返回租户下 state=active 的对象清单（按 object_key 排序，单次最多返回 50 条）。不包含软删除对象，也不存在单独的回收站查询参数。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
        ],
      },
      {
        title: "Query",
        rows: [
          { name: "prefix", type: "string", description: "可选前缀过滤条件，例如 docs/（需做 URL 编码）。" },
        ],
      },
    ],
    notes: ["没有回收站列表接口，不要传递 state=trash 等未定义参数。请业务侧保存 object_id 以便后续恢复。"],
    examples: {
      http: `GET /api/virtual-storage/v1/tenants/tn_.../objects?prefix=docs/ HTTP/1.1
X-API-Key: <TENANT_API_KEY>`,
      curl: `curl -sS --show-error \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects?prefix=docs/"`,
      python: `status, listed, _, _ = call("GET", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/objects?prefix=" + urllib.parse.quote("docs/"))`,
    },
    response: `{
  "objects": [
    {
      "object_id": "obj_...",
      "tenant_id": "tn_...",
      "object_key": "docs/demo.txt",
      "size_bytes": 15,
      "etag": "...",
      "content_type": "text/plain",
      "state": "active",
      "created_at": "2026-12-04T06:00:00+00:00"
    }
  ]
}`,
  },
  {
    id: "tenant-object-download",
    module: "tenant-objects",
    method: "GET",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/objects/{object_id}/content",
    summary: "下载对象或单一 Range 字节范围",
    description: "读取 active 状态的完整对象（HTTP 200），或通过单一 Range 头读取部分字节区间（HTTP 206 + Content-Range）。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "object_id", type: "string", required: true, description: "对象 ID（obj_...），来自上传初始化或列表接口" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
          { name: "Range", type: "string", description: "可选；仅支持单一范围格式 bytes=start-end 或 bytes=start-。后缀范围 bytes=-N 或多段范围会返回 416 RANGE_NOT_SATISFIABLE。" },
        ],
      },
    ],
    notes: [
      "空对象（0 字节）在不带 Range 请求时返回 HTTP 200 与空正文；对 0 字节对象携带 Range 会返回 416。",
      "软删除或不存在的对象下载返回 404 OBJECT_NOT_FOUND。",
      "响应头固定包含 Accept-Ranges: bytes、ETag 与 Content-Type；带 Range 成功（HTTP 206）时额外返回 Content-Range: bytes start-end/size。",
    ],
    examples: {
      http: `GET /api/virtual-storage/v1/tenants/tn_.../objects/obj_.../content HTTP/1.1
X-API-Key: <TENANT_API_KEY>
Range: bytes=0-4`,
      curl: `# 整对象下载
curl -sS --show-error \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  -o /tmp/tenant-object.bin \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects/\${OBJECT_ID}/content"

# 范围读取前 5 个字节（返回 206）
curl -i -sS --show-error \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  -H "Range: bytes=0-4" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects/\${OBJECT_ID}/content"`,
      python: `status, _, body, headers = call("GET", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/objects/{object_id}/content")
status_206, _, partial, headers_206 = call(
    "GET",
    f"/api/virtual-storage/v1/tenants/{TENANT_ID}/objects/{object_id}/content",
    extra={"Range": "bytes=0-4"},
)`,
    },
  },
  {
    id: "tenant-object-delete",
    module: "tenant-recycle",
    method: "DELETE",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/objects/{object_id}",
    summary: "软删除对象",
    description: "将对象置为 soft_deleted（默认保留 7 天后由后台物理清除）。软删除后对象从活跃列表隐藏且不可直接下载，但仍占用租户配额直至物理清除。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "object_id", type: "string", required: true, description: "对象 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
        ],
      },
    ],
    notes: ["软删除期间同名 object_key 仍视为被占用，不能重新上传相同 object_key。"],
    examples: {
      http: `DELETE /api/virtual-storage/v1/tenants/tn_.../objects/obj_... HTTP/1.1
X-API-Key: <TENANT_API_KEY>`,
      curl: `curl -sS --show-error -X DELETE \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects/\${OBJECT_ID}"`,
      python: `status, deleted, _, _ = call("DELETE", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/objects/{object_id}")`,
    },
    response: `{
  "object_id": "obj_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "size_bytes": 15,
  "etag": "...",
  "content_type": "text/plain",
  "state": "soft_deleted",
  "created_at": "2026-12-04T06:00:00+00:00"
}`,
  },
  {
    id: "tenant-object-restore",
    module: "tenant-recycle",
    method: "POST",
    path: "/api/virtual-storage/v1/tenants/{tenant_id}/objects/{object_id}/restore",
    summary: "恢复软删除对象",
    description: "在物理清除开始前将 soft_deleted 对象恢复为 active，对象立即可被列举和下载。",
    authBadge: "X-API-Key",
    params: [
      {
        title: "Path",
        rows: [
          { name: "tenant_id", type: "string", required: true, description: "租户 ID" },
          { name: "object_id", type: "string", required: true, description: "对象 ID" },
        ],
      },
      {
        title: "Headers",
        rows: [
          { name: "X-API-Key", type: "string", required: true, description: "租户密钥" },
        ],
      },
    ],
    notes: ["如果对象已进入不可逆清除（purge_pending / purged），恢复会返回 409 CONFLICT 或 404 OBJECT_NOT_FOUND。"],
    examples: {
      http: `POST /api/virtual-storage/v1/tenants/tn_.../objects/obj_.../restore HTTP/1.1
X-API-Key: <TENANT_API_KEY>`,
      curl: `curl -sS --show-error -X POST \\
  -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects/\${OBJECT_ID}/restore"`,
      python: `status, restored, _, _ = call("POST", f"/api/virtual-storage/v1/tenants/{TENANT_ID}/objects/{object_id}/restore", {})`,
    },
    response: `{
  "object_id": "obj_...",
  "tenant_id": "tn_...",
  "object_key": "docs/demo.txt",
  "size_bytes": 15,
  "etag": "...",
  "content_type": "text/plain",
  "state": "active",
  "created_at": "2026-12-04T06:00:00+00:00"
}`,
  },
]

export const TENANT_PYTHON_DEMO = `# 租户数据面最小可运行示例（Python 3 标准库，无需 pip 安装）
# 环境变量：
#   VS_BASE_URL=https://stor.1oa.com.cn       # 测试机可用 https://10.32.12.110:8443
#   TENANT_ID=tn_...                         # 向所属虚拟账号业务方领取
#   TENANT_API_KEY=vst_...                   # 向所属虚拟账号业务方领取，勿写入代码库
#   VS_INSECURE_TLS=1                        # 仅测试机自签证书联调时开启，生产禁止设置
import hashlib
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("VS_BASE_URL", "https://stor.1oa.com.cn").rstrip("/")
TENANT_ID = os.environ["TENANT_ID"].strip()
API_KEY = os.environ["TENANT_API_KEY"].strip()
CTX = ssl._create_unverified_context() if os.getenv("VS_INSECURE_TLS") == "1" else None


def call(method: str, path: str, body=None, raw: bytes | None = None, extra=None):
    headers = {"X-API-Key": API_KEY}
    data = raw
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    if extra:
        headers.update(extra)
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=40) as res:
            payload = res.read()
            parsed = None
            if "application/json" in res.headers.get("Content-Type", ""):
                parsed = json.loads(payload.decode("utf-8") or "{}")
            return res.status, parsed, payload, res.headers
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        try:
            parsed = json.loads(payload.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            parsed = {"message": payload[:200].decode("utf-8", "replace")}
        return exc.code, parsed, payload, exc.headers


def main() -> None:
    run_id = uuid.uuid4().hex[:10]
    root = f"/api/virtual-storage/v1/tenants/{urllib.parse.quote(TENANT_ID, safe='')}"

    # 1. 健康检查
    status, ready, _, _ = call("GET", "/api/virtual-storage/v1/ready")
    print("ready:", status, ready)

    # 2. 初始化上传 -> 上传分片（带 SHA-256 校验）-> 提交 202 完成 -> 轮询直至 completed
    blob = f"tenant-demo-{run_id}".encode("utf-8")
    digest = hashlib.sha256(blob).hexdigest()
    status, upload, _, _ = call(
        "POST",
        f"{root}/uploads",
        {"object_key": f"docs/demo-{run_id}.txt", "size_bytes": len(blob), "content_type": "text/plain"},
    )
    assert status == 200, upload
    upload_id = upload["upload_id"]
    object_id = upload["object_id"]

    status, part, _, _ = call(
        "PUT",
        f"{root}/uploads/{upload_id}/parts/1",
        raw=blob,
        extra={"X-Content-SHA256": digest},
    )
    assert status == 200, part

    status, done, _, _ = call("POST", f"{root}/uploads/{upload_id}/complete", {})
    assert status in (200, 202), done

    for _ in range(30):
        status, session, _, _ = call("GET", f"{root}/uploads/{upload_id}")
        if session.get("state") == "completed":
            break
        if session.get("state") in {"aborted", "failed"}:
            raise RuntimeError(f"upload failed: {session}")
        time.sleep(1)
    else:
        raise TimeoutError("upload did not complete in time")

    # 3. 整对象下载、Range 206 下载与前缀列表
    status, _, body, _ = call("GET", f"{root}/objects/{object_id}/content")
    assert status == 200 and body == blob
    status, _, partial, headers = call("GET", f"{root}/objects/{object_id}/content", extra={"Range": "bytes=0-5"})
    assert status == 206 and partial == blob[:6]
    print("download ok, Content-Range=", headers.get("Content-Range"))

    status, listed, _, _ = call("GET", f"{root}/objects?prefix=" + urllib.parse.quote("docs/"))
    print("listed count=", len(listed.get("objects", [])))

    # 4. 软删除与恢复
    status, deleted, _, _ = call("DELETE", f"{root}/objects/{object_id}")
    print("soft_delete:", status, deleted.get("state"))
    status, restored, _, _ = call("POST", f"{root}/objects/{object_id}/restore", {})
    print("restore:", status, restored.get("state"))


if __name__ == "__main__":
    main()`

export const TENANT_ERROR_ROWS: readonly VsErrorRow[] = [
  ["INVALID_CREDENTIAL", "401", "X-API-Key 缺失、错误、已吊销、已过期，或与路径 {tenant_id} 不一致", "检查 TENANT_ID 与 TENANT_API_KEY 是否配对有效；切勿把虚拟账号 OAuth2 token/secret 当租户 Key"],
  ["TENANT_FROZEN", "403", "所属租户已被虚拟账号方冻结", "停止写入重试，联系所属虚拟账号管理员解冻后恢复"],
  ["TENANT_RETIRED", "410", "租户已注销", "确认是否已迁移至新一代租户并更换新的 TENANT_ID 与密钥"],
  ["UPLOAD_SESSION_NOT_FOUND", "404", "upload_id 不存在或不属于当前租户", "检查 upload_id 与 TENANT_ID 是否一致"],
  ["OBJECT_NOT_FOUND", "404", "object_id 不存在、不属于当前租户或已被软删除/清除", "先确认上传会话已 completed，或对软删除对象先执行 restore"],
  ["OBJECT_ALREADY_EXISTS", "409", "当前租户下已有同名活跃或软删除对象", "更换 object_key；如旧对象不需要可等待清除或使用新路径版本"],
  ["QUOTA_EXCEEDED", "409", "租户字节或对象配额不足（包含进行中上传预留与软删除占用）", "清理不需要的对象，或向虚拟账号方申请调高配额"],
  ["CHECKSUM_MISMATCH", "409", "分片上传的 X-Content-SHA256 与实际请求体字节不匹配", "核对原始二进制读取与小写十六进制摘要计算后重新 PUT 该分片"],
  ["PART_TOO_LARGE", "409", "当前分片长度超过初始化声明的 size_bytes", "核对初始化时填写的文件总大小与实际分片切分大小"],
  ["NOT_READY", "409", "上传会话底层对象存储尚未绑定完成或仍在收敛", "沿同一个 upload_id 退避重试，勿新建同名会话"],
  ["RANGE_NOT_SATISFIABLE", "416", "Range 头不是单一 bytes=start-end / bytes=start- 格式或越界", "改为单个字节区间请求，勿使用后缀范围或多段范围"],
]

export const TENANT_CHECKLIST: readonly string[] = [
  "已通过安全通道从所属虚拟账号方获得 TENANT_ID（tn_...）与 TENANT_API_KEY（vst_...），并注入服务端环境变量，未写入前端包或仓库。",
  "所有数据面请求仅使用 X-API-Key，且路径中的 {tenant_id} 与密钥归属完全一致。",
  "分片上传使用 PUT 发送原始二进制请求体（非 multipart/form-data），并附带 X-Content-SHA256 校验摘要。",
  "提交 complete 返回 HTTP 202 后轮询 GET .../uploads/{upload_id}，等待 state 变为 completed 后再提供下载。",
  "已正确处理 0 字节对象（初始化即 completed，直接可下载），以及失败/取消时调用 DELETE .../uploads/{upload_id} 释放预留配额。",
  "已理解软删除对象在 7 天清除前仍占用配额且从活跃列表隐藏；没有单独回收站列表 API，恢复需业务侧保存 object_id。",
  "已覆盖 401（无效/跨租户 Key）、403（冻结）、409（校验和/配额/同名冲突）、206（单段 Range）与 416（非法 Range）场景。",
]

export const DEFAULT_TENANT_GUIDE_ACCOUNT = "default"
export const TENANT_GUIDE_ACCOUNT_PLACEHOLDER = "__VIRTUAL_ACCOUNT_NAME__"
export const BUILTIN_TENANT_GUIDE_ACCOUNTS: ReadonlyArray<{ slug: string; label: string }> = [
  { slug: "apps", label: "APPS" },
]

const TENANT_GUIDE_ACCOUNT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export function normalizeTenantGuideAccountSlug(raw?: string | null): string {
  const value = (raw ?? "").trim()
  if (!value) return ""
  const lower = value.toLowerCase()
  if (lower === "default" || lower === "generic") return ""
  if (lower === "apps") return "apps"
  return TENANT_GUIDE_ACCOUNT_SLUG_RE.test(value) ? value : ""
}

export function buildTenantGuideDownloadPath(account?: string | null): string {
  const slug = normalizeTenantGuideAccountSlug(account)
  if (!slug) return "/docs/tenant-guide/get-markdown-latest"
  return `/docs/tenant-guide/get-markdown-latest?account=${encodeURIComponent(slug)}`
}

export function buildTenantGuideDownloadFilename(account?: string | null): string {
  const slug = normalizeTenantGuideAccountSlug(account)
  if (!slug) return "storagent-tenant-guide-v1.md"
  return `storagent-tenant-guide-${slug}-v1.md`
}

const APPS_TENANT_CHECKLIST: readonly string[] = [
  "已明确当前应用运行形态：APPS 托管应用直接读取平台自动注入的存储配置/凭据；非 APPS 托管应用已前往「工作台 -> 服务办理」领取 TENANT_ID 与 TENANT_API_KEY 并写入服务端环境变量。",
  "未将任何 TENANT_API_KEY 或平台注入凭据硬编码进源码、提交至 Git 仓库或暴露到浏览器前端页面/JS。",
  "所有数据面请求仅在 Header 携带 X-API-Key（非健康检查接口必填），且路径 {tenant_id} 与密钥归属完全一致，未混用 Authorization: Bearer。",
  "服务根地址配置正确（生产 https://stor.1oa.com.cn；测试机 https://10.32.12.110:8443），未将控制台端口（18443 / 18088）当成 API 地址；生产环境未关闭 TLS 证书校验。",
  "分片上传使用 PUT 发送原始二进制字节（非 multipart/form-data）并计算传递 X-Content-SHA256。",
  "调用 POST .../complete 收到 HTTP 202 后轮询 GET .../uploads/{upload_id}，等待 state == completed 再触发下载；0 字节对象直接读取 completed 状态。",
  "已了解软删除对象在 7 天物理清除期内仍计入配额且 GET .../objects 仅返回 active 对象，需业务侧留存 object_id 供 restore 恢复。",
]

function appendTenantSharedBodyMarkdown(
  lines: string[],
  checklist: readonly string[],
  pythonSectionIntro = "仅依赖 Python 3 标准库，覆盖健康检查、上传（含 SHA-256 校验与 202 轮询完成）、整对象下载、Range 206 下载、前缀列表以及软删除与恢复。",
): void {
  appendVsEnvMarkdown(lines)

  lines.push(
    "## 核心机制与注意事项",
    "",
    "- **分片正文为原始字节**：`PUT .../parts/{part_number}` 的请求体是分片原始二进制字节，**不是** `multipart/form-data` 表单；建议带上 `X-Content-SHA256`（小写十六进制 SHA-256）。",
    "- **异步完成（HTTP 202）**：调用 `POST .../complete` 返回 `202`，服务端后台 Worker 按对象存储实际确认的分片清单合并文件。调用方应隔约 1 秒轮询 `GET .../uploads/{upload_id}`，待 `state` 变为 `completed` 后再下载。",
    "- **零字节快速路径**：当 `size_bytes` 为 `0` 时，`POST .../uploads` 直接返回 `200` 且 `state = completed`，无需再传分片或调 `complete`，可直接下载（返回空正文）。",
    "- **配额与软删除计费**：总占用 = `used + reserved + trashed`。未完成上传会预留配额；软删除对象从活跃列表隐藏，但在默认 **7 天物理清除期**内**仍然占用配额**。",
    "- **无回收站列表 API**：`GET .../objects` 只返回 `state = active` 对象（不存在 `state=trash` 参数），业务侧需保存好 `object_id` 以便调用 `restore`。",
    "- **网络重试规则**：网络异常或 `202` 后会话仍处于 `completing` 时，沿用同一个 `upload_id` 查询或续传，不要重复新建同名上传会话；文件面不使用管理面的 `Idempotency-Key`。",
    "",
    "## 接口模块索引",
    "",
  )

  appendVsModulesSummaryMarkdown(lines, TENANT_GUIDE_MODULES, TENANT_GUIDE_ENDPOINTS)

  appendVsEndpointModulesMarkdown(lines, TENANT_GUIDE_MODULES, TENANT_GUIDE_ENDPOINTS)

  lines.push(
    "## 可复制 Python 客户端示例",
    "",
    pythonSectionIntro,
    "",
    codeFence("python", TENANT_PYTHON_DEMO),
    "",
    "## 错误码与重试说明",
    "",
    markdownTable(
      ["错误码", "HTTP", "含义", "建议处理"],
      TENANT_ERROR_ROWS.map((row) => [...row]),
    ),
    "",
    "## 接入验收清单",
    "",
    ...checklist.map((item) => `- [ ] ${item}`),
    "",
  )
}

export function generateTenantGuideMarkdown(): string {
  const lines: string[] = [
    "# Storagent 租户功能引导（v1）",
    "",
    "> 本文面向虚拟账号下游的**租户程序 / 接入开发者**，只描述租户文件数据面（`X-API-Key`）。",
    "> 租户程序**不登录 Storagent 控制台**，也**不使用**虚拟账号的 OAuth2 `client_id` / `client_secret`。",
    "",
    "## 身份与凭据获取",
    "",
    "- **获取方式**：向所属虚拟账号业务方（或平台管理员）通过安全通道领取两项参数，写入调用端环境变量：",
    "  - `TENANT_ID`：租户标识（形如 `tn_...`）",
    "  - `TENANT_API_KEY`：租户专属数据面密钥（形如 `vst_...` 或业务指定凭证，仅创建/签发时展示一次）",
    "- **请求头约定**：除健康检查外，所有接口均在请求头携带：",
    "",
    codeFence("http", "X-API-Key: <TENANT_API_KEY>"),
    "",
    "- **严格隔离**：`X-API-Key` 必须与 URL 路径中的 `{tenant_id}` 归属一致（跨租户调用返回 `401`）。虚拟账号的 OAuth2 `access_token` 与 `client_secret` 不能当 `X-API-Key` 使用。",
    "",
  ]

  appendTenantSharedBodyMarkdown(lines, TENANT_CHECKLIST)
  return lines.join("\n")
}

export function generateAppsTenantGuideMarkdown(): string {
  const lines: string[] = [
    "# Storagent 租户存储接入指南（APPS 定制版 / v1）",
    "",
    "> 本文档由 Storagent 面向 **APPS 接入用户及其 AI 编程助手** 提供，完整覆盖**凭据分流获取与配置方式**、**每个租户数据面接口的详细用法**、**常见错误排查**与**完整可运行示例**。",
    "> 租户程序仅调用数据面文件接口（`X-API-Key`），**无需登录 Storagent 控制台**，也**不要使用**虚拟账号 OAuth2 `client_id` / `client_secret`。",
    "",
    "## 给 AI 与开发者的接入约定",
    "",
    "在基于本文档生成或编写接入代码时，请严格遵守以下规则：",
    "",
    "1. **凭据按托管形态分流**：先确认应用是否由 **APPS 平台托管**——托管应用由平台自动注入凭据，禁止在代码里硬编码或引导用户重复申请；非托管应用引导用户前往 **工作台 -> 服务办理** 领取并配置到服务端环境变量。",
    "2. **严禁前端直连密钥**：`TENANT_API_KEY`（`X-API-Key`）仅允许出现在服务端运行环境/后端服务中，严禁写入前端浏览器代码、构建产物或 Git 仓库。",
    "3. **严禁篡改协议契约**：必须按本文给出的 HTTP 方法、URL 路径（`/api/virtual-storage/v1/tenants/{tenant_id}/...`）、原始二进制分片正文（非 `multipart/form-data`）与 `202 complete -> 轮询 completed` 流程实现。",
    "",
    "## 凭据获取与配置（按应用是否托管于 APPS 分流）",
    "",
    "### 情况一：APPS 托管的应用（平台自动注入，用户无需处理）",
    "",
    "- **适用范围**：直接在 APPS 平台创建、托管部署并运行的应用服务。",
    "- **凭据处理方式**：**用户无需手动申请、领取或配置凭据**。APPS 平台会在应用托管绑定存储能力与运行时自动分配租户，并将服务入口、租户 ID（`tn_...`）与租户 API Key（`vst_...`）直接注入到应用运行环境中。",
    "- **编码与 AI 生成要求**：",
    "  - 业务代码直接从运行环境注入的变量/配置中读取服务基址、`TENANT_ID` 与 `TENANT_API_KEY`（若 APPS 运行时已提供特定注入变量名，请按 APPS 应用运行时声明的注入变量读取，并在代码注释中标明依赖平台注入）。",
    "  - **不要**要求用户手动创建租户或硬编码测试密钥；当运行时未检测到平台注入的凭据时，应显式抛出清晰的配置缺失错误，提醒检查 APPS 托管存储绑定状态。",
    "",
    "### 情况二：非 APPS 托管的应用（前往工作台服务办理领取并自行配置）",
    "",
    "- **适用范围**：本地开发联调、自建服务器部署、外部独立进程或非 APPS 托管的脚本/服务。",
    "",
    "#### 第一步：前往工作台服务办理领取凭据",
    "",
    "1. 前往 **工作台 -> 服务办理**，选择并办理虚拟存储租户服务领取租户访问凭据。",
    "2. 办理完成后，妥善记录并保存以下三项接入参数（明文 `api_key` 通常仅在签发窗口显示一次；遗失请回到工作台重新签发或轮换）：",
    "   - **`TENANT_ID`**：租户唯一标识（形如 `tn_...`）",
    "   - **`TENANT_API_KEY`**：租户数据面密钥（形如 `vst_...`）",
    "   - **服务入口基址**：生产环境 `https://stor.1oa.com.cn`，测试环境 `https://10.32.12.110:8443`",
    "",
    "#### 第二步：领取后如何配置凭据",
    "",
    "1. **配置环境变量或部署密钥**（推荐写入部署平台环境变量或仅本地保留且已加入 `.gitignore` 的 `.env` 文件，切勿提交到代码库）：",
    "",
    codeFence(
      "bash",
      `# 生产环境配置
export VS_BASE_URL="https://stor.1oa.com.cn"
export TENANT_ID="tn_<替换为工作台领取的 tenant_id>"
export TENANT_API_KEY="vst_<替换为工作台领取的 api_key>"

# 若在测试环境联调（10.32.12.110:8443 使用自签证书，仅测试环境允许关闭证书校验；生产严禁开启）
# export VS_BASE_URL="https://10.32.12.110:8443"
# export VS_INSECURE_TLS="1"`,
    ),
    "",
    "2. **在 HTTP 请求中绑定认证头与租户路径**：",
    "   - 所有租户数据面接口路径统一以 `/api/virtual-storage/v1/tenants/{tenant_id}/...` 开头（不要把控制台端口 `18443` / `18088` 当作测试环境 API 基址）。",
    "   - 除健康检查 `/api/virtual-storage/v1/ready` 外，每个请求都必须在 HTTP Header 传入：",
    "",
    codeFence("http", "X-API-Key: <TENANT_API_KEY>"),
    "",
    "   - 路径里的 `{tenant_id}` 必须与该 `X-API-Key` 所属租户完全一致，否则服务端会立即返回 `401 INVALID_CREDENTIAL`。",
    "3. **配置自检（验证领取与配置已生效）**：",
    "",
    codeFence(
      "bash",
      `# 1) 验证服务可达性（无需 Key）
curl -sS "\${VS_BASE_URL}/api/virtual-storage/v1/ready"

# 2) 验证 TENANT_ID 与 TENANT_API_KEY 配对有效（返回 {"objects": [...]} 即配置正确）
curl -sS -H "X-API-Key: \${TENANT_API_KEY}" \\
  "\${VS_BASE_URL}/api/virtual-storage/v1/tenants/\${TENANT_ID}/objects"`,
    ),
    "",
  ]

  appendTenantSharedBodyMarkdown(
    lines,
    APPS_TENANT_CHECKLIST,
    "仅依赖 Python 3 标准库，直接从运行环境读取 `VS_BASE_URL` / `TENANT_ID` / `TENANT_API_KEY`（兼容 APPS 托管注入与工作台自配环境变量），覆盖全部核心接口。",
  )
  return lines.join("\n")
}

export function generateTenantGuideAccountTemplateMarkdown(
  accountName = TENANT_GUIDE_ACCOUNT_PLACEHOLDER,
): string {
  const targetAccount = accountName.trim() || TENANT_GUIDE_ACCOUNT_PLACEHOLDER
  const lines: string[] = [
    `# Storagent 租户功能引导（虚拟账号 ${targetAccount} 专属版 / v1）`,
    "",
    `> 本文档针对虚拟账号 **\`${targetAccount}\`** 下游的**租户程序 / 接入开发者**提供数据面（\`X-API-Key\`）接入指引。`,
    `> 租户程序**不登录 Storagent 控制台**，也**不使用**虚拟账号 \`${targetAccount}\` 的 OAuth2 \`client_id\` / \`client_secret\`。`,
    "",
    `## 虚拟账号 \`${targetAccount}\` 的租户凭据获取与配置`,
    "",
    `- **凭据来源**：向虚拟账号 **\`${targetAccount}\`** 所属业务平台/管理员领取（或通过该平台托管运行时自动注入）以下参数：`,
    "  - `TENANT_ID`：租户标识（形如 `tn_...`）",
    "  - `TENANT_API_KEY`：租户专属数据面密钥（形如 `vst_...`，仅签发交付时明文展示一次）",
    "- **配置方式**：将领取到的 `TENANT_ID`、`TENANT_API_KEY` 与服务地址 `VS_BASE_URL` 注入服务端环境变量（不要写入前端代码或仓库），并在非健康检查请求的 Header 中固定携带：",
    "",
    codeFence("http", "X-API-Key: <TENANT_API_KEY>"),
    "",
    "- **严格隔离**：`X-API-Key` 必须与 URL 路径中的 `{tenant_id}` 归属一致（跨租户或混用虚拟账号管理令牌都会返回 `401`）。",
    "",
  ]

  appendTenantSharedBodyMarkdown(lines, TENANT_CHECKLIST)
  return lines.join("\n")
}

export function generateTenantGuideMarkdownForAccount(account?: string | null): string {
  const slug = normalizeTenantGuideAccountSlug(account)
  if (!slug) return generateTenantGuideMarkdown()
  if (slug === "apps") return generateAppsTenantGuideMarkdown()
  return generateTenantGuideAccountTemplateMarkdown(slug)
}
