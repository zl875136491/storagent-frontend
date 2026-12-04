import { useMemo } from "react"
import { Link } from "react-router-dom"
import { KeyRound, ShieldCheck, Users } from "lucide-react"
import { DocCodeBlock } from "@/components/docs/code"
import {
  FeatureWalkthrough,
  MockConsole,
  MockMain,
  MockRows,
  MockSidebar,
  MockToolbar,
} from "@/components/docs/mock-console"
import { useGoDoc } from "@/components/docs/nav-context"
import { DocHeading, DocNote, DocSteps, useRegisterToc } from "@/components/docs/primitives"
import {
  VsEndpointModules,
  VsEnvironmentTable,
  VsErrorTable,
  VsGuideHeader,
} from "@/components/docs/virtual-guide-view"
import {
  generateVirtualAccountGuideMarkdown,
  VIRTUAL_ACCOUNT_CHECKLIST,
  VIRTUAL_ACCOUNT_ERROR_ROWS,
  VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS,
  VIRTUAL_ACCOUNT_GUIDE_MODULES,
  VIRTUAL_ACCOUNT_PYTHON_DEMO,
} from "@/pages/docs/virtual-account-guide-content"

const CONSOLE_NAV = ["区域管理", "应用管理", "虚拟账号申请", "租户管理", "APIKey 管理"]

export default function VirtualAccountGuidePage() {
  const goDoc = useGoDoc()
  const markdown = useMemo(() => generateVirtualAccountGuideMarkdown(), [])

  const toc = useMemo(
    () => [
      { id: "overview", title: "定位与凭据边界", level: 2 as const },
      { id: "entrypoints", title: "服务入口与环境说明", level: 2 as const },
      { id: "console-flow", title: "控制台开通与密钥管理", level: 2 as const },
      ...VIRTUAL_ACCOUNT_GUIDE_MODULES.flatMap((module) => [
        { id: `module-${module.id}`, title: module.title, level: 2 as const },
        ...VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS.filter((ep) => ep.module === module.id).map((ep) => ({
          id: ep.id,
          title: ep.summary,
          level: 3 as const,
        })),
      ]),
      { id: "python-demo", title: "完整 Python 客户端示例", level: 2 as const },
      { id: "errors", title: "错误码与验收清单", level: 2 as const },
    ],
    [],
  )
  useRegisterToc(toc)

  return (
    <div className="pb-10">
      <VsGuideHeader
        title="虚拟账号功能引导"
        lead={
          <>
            面向虚拟账号使用者（业务平台接入方 / APPS 集成方）的完整使用文档，覆盖控制台申请审批、
            OAuth2 换票与刷新、二级租户管理、配额调整及租户 Key 交付。若你的下游租户只需读写对象，请参考
            <button
              type="button"
              onClick={() => goDoc("tenant-guide")}
              className="mx-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              租户功能引导
            </button>
            。
          </>
        }
        markdown={markdown}
        downloadFilename="storagent-virtual-account-guide-v1.md"
      />

      <section id="overview" className="mt-8 scroll-m-24">
        <DocHeading id="overview-heading" level={2} className="mt-0">
          定位与凭据边界
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          虚拟账号是专门用于「多租户配额分配与生命周期治理」的机器账号，不是 Storagent 普通用户，不能登录控制台。
          请严格隔离三套凭据的使用范围：
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border/70 p-3">
            <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">控制台人用 JWT</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              操作员登录 Stor 后在「虚拟账号申请」「租户管理」执行申请、审批、领取或重新生成密钥。不能代替 OAuth2 Token。
            </p>
          </div>
          <div className="rounded-lg border border-border/70 p-3">
            <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">OAuth2 机器凭据</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              client_id + client_secret 仅用于 /oauth2/token 与 /oauth2/refresh 换票；管理接口只接受 Bearer access_token。
            </p>
          </div>
          <div className="rounded-lg border border-border/70 p-3">
            <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-300" aria-hidden />
            <div className="mt-2 text-xs font-semibold text-foreground">租户 X-API-Key</div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              创建租户或轮换 Key 时一次性生成（vst_...），通过安全通道转交给租户程序访问文件数据面；不可用于管理面。
            </p>
          </div>
        </div>

        <DocNote>
          <strong className="text-foreground">单归属区域约定：</strong>
          每个虚拟账号数据单归属在一个 <code className="font-mono text-[11px]">home_region</code>（绑定专用池{" "}
          <code className="font-mono text-[11px]">vs-pool-{"{home_region}"}</code>，正式环境默认天津节点），不做跨区域多副本写入。
          从其他区域接入点发起请求时，服务端会自动将业务流量转发至归属区域处理。
        </DocNote>
      </section>

      <section id="entrypoints" className="mt-10 scroll-m-24">
        <DocHeading id="entrypoints-heading" level={2} className="mt-0">
          服务入口与环境说明
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          虚拟存储接口直接挂载在网关根路径 <code className="rounded bg-muted px-1 font-mono text-[11px]">/oauth2/*</code> 与{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">/api/virtual-storage/v1/*</code> 下，不需要附加{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">/server/{"{region}"}</code> 前缀。
        </p>
        <VsEnvironmentTable />
      </section>

      <section id="console-flow" className="mt-10 scroll-m-24">
        <DocHeading id="console-flow-heading" level={2} className="mt-0">
          控制台开通与密钥管理
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          首次接入前需在 Storagent 控制台完成账号申请、审批初始化并领取{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">client_secret</code>。
        </p>

        <DocSteps
          items={[
            {
              title: "提交虚拟账号申请",
              body: (
                <>
                  进入控制台{" "}
                  <Link className="text-primary underline-offset-4 hover:underline" to="/data/basic/virtual-accounts">
                    虚拟账号申请
                  </Link>
                  ，填写 <code className="font-mono text-[11px]">account id</code>（4–32 位小写字母、数字或连字符，不能以{" "}
                  <code className="font-mono text-[11px]">-</code> 开头/结尾，不能占用{" "}
                  <code className="font-mono text-[11px]">healthz / ready / oauth2 / internal / console / api</code>）、用途及期望字节/对象配额。
                  若提交后想改名，可先「撤回」释放名称再新建申请。
                </>
              ),
            },
            {
              title: "等待管理员审批与异步初始化",
              body: "审核人批准并核定最终配额后，申请状态变为「已批准」，初始化经历 pending → initializing → active。未变为 active 前无法领取密钥或换票；若失败可点击「重试初始化」。",
            },
            {
              title: "交付窗口内领取 client_secret（仅展示一次）",
              body: "初始化完成后，在默认 600 秒交付窗口内点击「领取密钥」获取 client_secret，并存入服务端环境变量 VS_CLIENT_SECRET。超出窗口或密钥泄露时，由账号所有者或管理员在控制台点击「重新生成密钥」（不提供外部 API），旧密钥及已签发令牌将立即失效。",
            },
            {
              title: "在租户管理页或通过 API 管理二级租户",
              body: (
                <>
                  已授权用户可在 HTTPS 下打开{" "}
                  <Link className="text-primary underline-offset-4 hover:underline" to="/data/basic/tenants">
                    租户管理
                  </Link>{" "}
                  可视化创建/冻结/注销租户与签发 Key，或由业务后端使用 OAuth2 Token 自动化调用下文管理接口。
                </>
              ),
            },
          ]}
        />

        <FeatureWalkthrough
          title="虚拟账号申请与密钥交付"
          description="申请人跟踪审批与初始化进度，并在 active 交付窗口内一次性领取 client_secret；审核人可切换至待审核队列核定最终配额。"
          to="/data/basic/virtual-accounts"
          cta="打开虚拟账号申请"
          mock={
            <MockConsole title="虚拟账号申请">
              <MockSidebar items={CONSOLE_NAV} active="虚拟账号申请" />
              <MockMain>
                <MockToolbar title="我的申请" action="申请虚拟账号" />
                <MockRows
                  rows={[
                    { primary: "apps", secondary: "10 GiB / 100,000 对象", badge: "已生效" },
                    { primary: "billing-archive", secondary: "50 GiB / 500,000 对象", badge: "待审核" },
                  ]}
                />
              </MockMain>
            </MockConsole>
          }
        />

        <FeatureWalkthrough
          title="HTTPS 租户管理控制台"
          description="查看账号已占用与总配额，筛选租户、调整配额、冻结/解冻/注销租户，或在安全弹窗内一次性领取租户 X-API-Key。"
          to="/data/basic/tenants"
          cta="打开租户管理"
          mock={
            <MockConsole title="租户管理（HTTPS）">
              <MockSidebar items={CONSOLE_NAV} active="租户管理" />
              <MockMain>
                <MockToolbar title="虚拟账号租户列表 · apps" action="创建租户" />
                <MockRows
                  rows={[
                    { primary: "org-finance · 第 1 代", secondary: "ext-org-1001", badge: "活跃" },
                    { primary: "org-sandbox · 第 1 代", secondary: "ext-org-1002", badge: "冻结" },
                  ]}
                />
              </MockMain>
            </MockConsole>
          }
        />
      </section>

      <VsEndpointModules
        modules={VIRTUAL_ACCOUNT_GUIDE_MODULES}
        endpoints={VIRTUAL_ACCOUNT_GUIDE_ENDPOINTS}
      />

      <section id="python-demo" className="mt-12 scroll-m-24">
        <DocHeading id="python-demo-heading" level={2} className="mt-0">
          完整 Python 客户端示例
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          仅依赖 Python 3 标准库，完整串联 OAuth2 换票、刷新轮换、查询账号、幂等创建租户、
          <code className="mx-1 rounded bg-muted px-1 font-mono text-[11px]">If-Match</code> 调整配额以及冻结/解冻/注销流程。
          切勿将真实 <code className="mx-1 rounded bg-muted px-1 font-mono text-[11px]">VS_CLIENT_SECRET</code> 或租户{" "}
          <code className="mx-1 rounded bg-muted px-1 font-mono text-[11px]">api_key</code> 写入代码仓库或日志。
        </p>
        <DocCodeBlock
          className="mt-4"
          language="python"
          title="virtual_account_demo.py"
          code={VIRTUAL_ACCOUNT_PYTHON_DEMO}
        />
      </section>

      <section id="errors" className="mt-12 scroll-m-24">
        <DocHeading id="errors-heading" level={2} className="mt-0">
          错误码与验收清单
        </DocHeading>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          OAuth2 接口（<code className="rounded bg-muted px-1 font-mono text-[11px]">/oauth2/*</code>）返回{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">{"{\"error\", \"error_description\"}"}</code>；管理面业务接口返回{" "}
          <code className="rounded bg-muted px-1 font-mono text-[11px]">{"{\"error_code\", \"message\"}"}</code>。
        </p>
        <VsErrorTable rows={VIRTUAL_ACCOUNT_ERROR_ROWS} />

        <div className="mt-6 rounded-lg border border-border/70 bg-muted/20 p-4">
          <h3 className="text-sm font-semibold text-foreground">上线前验收清单</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            {VIRTUAL_ACCOUNT_CHECKLIST.map((item) => (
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
