// 虚拟账号与租户功能引导共用的结构化类型与 Markdown 导出辅助函数。

export type VsHttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH"

export type VsGuideParam = {
  name: string
  type?: string
  required?: boolean
  description: string
}

export type VsGuideParamSection = {
  title: string
  rows: VsGuideParam[]
}

export type VsGuideExampleVariant = "http" | "curl" | "python"

export type VsGuideEndpoint = {
  id: string
  module: string
  method: VsHttpMethod
  path: string
  summary: string
  description: string
  authBadge: string
  params: VsGuideParamSection[]
  notes?: string[]
  examples: Partial<Record<VsGuideExampleVariant, string>>
  response?: string
  responseTitle?: string
}

export type VsGuideModule = {
  id: string
  title: string
  description: string
}

export type VsGuideModuleGroup = VsGuideModule & {
  endpoints: VsGuideEndpoint[]
}

export type VsGuideAccountOption = {
  value: string
  label: string
}

export type VsErrorRow = readonly [code: string, status: string, meaning: string, action: string]

export const VS_EXAMPLE_META: Record<
  VsGuideExampleVariant,
  { label: string; language: string }
> = {
  http: { label: "HTTP", language: "http" },
  curl: { label: "cURL", language: "bash" },
  python: { label: "Python", language: "python" },
}

export const VS_ENV_ROWS: ReadonlyArray<{
  env: string
  baseUrl: string
  healthPath: string
  tlsNote: string
}> = [
  {
    env: "生产环境",
    baseUrl: "https://stor.1oa.com.cn",
    healthPath: "/api/virtual-storage/v1/ready",
    tlsNote: "根路径直接暴露 /oauth2/* 与 /api/virtual-storage/v1/*，无需 /server/{region} 前缀；非归属区域自动转发到归属区域。",
  },
  {
    env: "测试环境（A 节点）",
    baseUrl: "https://10.32.12.110:8443",
    healthPath: "/ready",
    tlsNote: "仅接受 HTTPS，使用自签证书；联调可加 -k（仅限测试机，生产禁止跳过证书校验）。控制台位于 https://10.32.12.110:18443。",
  },
  {
    env: "测试环境（B 节点转发）",
    baseUrl: "https://10.32.12.111:8443",
    healthPath: "/ready",
    tlsNote: "业务路径转发至 A 节点，/ready 返回 B 节点自身状态；建议联调固定直连 A 节点。",
  },
]

export function groupVsEndpoints(
  modules: readonly VsGuideModule[],
  endpoints: readonly VsGuideEndpoint[],
): VsGuideModuleGroup[] {
  return modules.reduce<VsGuideModuleGroup[]>((groups, module) => {
    const moduleEndpoints = endpoints.filter((endpoint) => endpoint.module === module.id)
    if (moduleEndpoints.length > 0) {
      groups.push({ ...module, endpoints: moduleEndpoints })
    }
    return groups
  }, [])
}

export function markdownTable(headers: string[], rows: string[][]): string {
  const escape = (value: string) => value.replace(/\|/g, "\\|").replace(/\n/g, " ")
  return [
    `| ${headers.map(escape).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(escape).join(" | ")} |`),
  ].join("\n")
}

export function codeFence(language: string, code: string): string {
  return `\`\`\`${language}\n${code.trim()}\n\`\`\``
}

export function appendVsEnvMarkdown(lines: string[]): void {
  lines.push(
    "## 服务入口与环境说明",
    "",
    "虚拟存储 API 独立挂载在网关根路径 `/oauth2/*` 与 `/api/virtual-storage/v1/*` 下，**不加** `/server/{region}` 前缀，且不接受旧版 `/api/v1/*` 或 `/api/v2/*` 凭据。控制台 HTTP/HTTPS（如 `18088` / `18443`）是给人打开的管理界面，不要当作机器 API 根地址。",
    "",
    markdownTable(
      ["环境", "VS_BASE_URL", "健康检查路径", "说明"],
      VS_ENV_ROWS.map((row) => [row.env, `\`${row.baseUrl}\``, `\`${row.healthPath}\``, row.tlsNote]),
    ),
    "",
  )
}

export function appendVsModulesSummaryMarkdown(
  lines: string[],
  modules: readonly VsGuideModule[],
  endpoints: readonly VsGuideEndpoint[],
): void {
  lines.push(
    markdownTable(
      ["模块", "能力范围", "包含接口"],
      groupVsEndpoints(modules, endpoints).map((module) => [
        module.title,
        module.description,
        module.endpoints.map((endpoint) => `\`${endpoint.method} ${endpoint.path}\``).join("<br>"),
      ]),
    ),
    "",
  )
}

export function appendVsEndpointModulesMarkdown(
  lines: string[],
  modules: readonly VsGuideModule[],
  endpoints: readonly VsGuideEndpoint[],
): void {
  const variantOrder: VsGuideExampleVariant[] = ["http", "curl", "python"]
  for (const module of groupVsEndpoints(modules, endpoints)) {
    lines.push(`## ${module.title}`, "", module.description, "")
    for (const endpoint of module.endpoints) {
      lines.push(
        `### ${endpoint.method} ${endpoint.path} - ${endpoint.summary}`,
        "",
        endpoint.description,
        "",
        `鉴权：${endpoint.authBadge}`,
        "",
      )
      for (const section of endpoint.params) {
        lines.push(
          `#### ${section.title}`,
          "",
          markdownTable(
            ["字段", "类型", "必填", "说明"],
            section.rows.map((row) => [
              `\`${row.name}\``,
              row.type ? `\`${row.type}\`` : "-",
              row.required ? "是" : "否",
              row.description,
            ]),
          ),
          "",
        )
      }
      if (endpoint.notes?.length) {
        lines.push("#### 注意事项", "", ...endpoint.notes.map((note) => `- ${note}`), "")
      }
      for (const variant of variantOrder) {
        const code = endpoint.examples[variant]
        if (!code) continue
        const meta = VS_EXAMPLE_META[variant]
        lines.push(`#### ${meta.label} 示例`, "", codeFence(meta.language, code), "")
      }
      if (endpoint.response) {
        lines.push(
          `#### ${endpoint.responseTitle || "成功响应示例"}`,
          "",
          codeFence("json", endpoint.response),
          "",
        )
      }
    }
  }
}
