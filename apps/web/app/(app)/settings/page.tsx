import Link from "next/link";

import { LogoutButton } from "@/components/auth/LogoutButton";
import { Icon } from "@/components/icons";
import { ReadinessMatrix } from "@/components/shell/ReadinessMatrix";
import { ThemePreference } from "@/components/shell/ThemeToggle";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/Table";
import type { ApiToken, Capabilities, Dataset, Ready, User } from "@/lib/contracts";
import { formatDateTime } from "@/lib/format";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [meResult, readyResult, capabilitiesResult, tokensResult, bookmarksResult] =
    await Promise.all([
      serverApi<User>("/api/v1/users/me"),
      serverApi<Ready>("/readyz"),
      serverApi<Capabilities>("/api/v1/capabilities"),
      serverApi<ApiToken[]>("/api/v1/auth/tokens"),
      serverApi<Dataset[]>("/api/v1/datasets?bookmarked=true&limit=100"),
    ]);

  const me = meResult.ok ? meResult.data : null;
  const ready = readyResult.ok ? readyResult.data : null;
  const capabilities = capabilitiesResult.ok ? capabilitiesResult.data : null;
  const tokens = tokensResult.ok ? tokensResult.data : [];
  const bookmarkedDatasets = bookmarksResult.ok ? bookmarksResult.data : [];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              E 连接与管理
            </span>
            <span className="text-line">/</span>
            <span>可搜索的控制平面</span>
          </>
        }
        title="设置"
        description={
          me?.is_admin
            ? "账号、外观与管理员就绪矩阵。设置项均来自真实端点；未提供的设置不会显示为可编辑状态。"
            : "账号与外观偏好。设置项均来自真实端点；未提供的设置不会显示为可编辑状态。"
        }
        actions={
          <>
            <Link href="/workspaces" className={buttonClass("secondary", "md")}>
              <Icon name="layers" size={16} />
              工作区
            </Link>
            <LogoutButton />
          </>
        }
      />

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>账号</CardTitle>
            {me?.is_admin ? <Badge tone="iris">管理员</Badge> : <Badge>普通用户</Badge>}
          </CardHeader>
          <CardContent>
            {me ? (
              <dl className="grid gap-3 text-small sm:grid-cols-2">
                <div>
                  <dt className="text-caption text-faint">显示名称</dt>
                  <dd className="mt-0.5 text-ink">{me.display_name}</dd>
                </div>
                <div>
                  <dt className="text-caption text-faint">邮箱</dt>
                  <dd className="mt-0.5 break-all text-ink">{me.email}</dd>
                </div>
                <div>
                  <dt className="text-caption text-faint">语言 / 时区</dt>
                  <dd className="mt-0.5 text-ink">
                    {me.locale} · {me.timezone}
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-faint">注册时间</dt>
                  <dd className="mt-0.5 text-ink">{formatDateTime(me.created_at)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-caption text-faint">用户 ID</dt>
                  <dd className="mono mt-0.5 break-all text-[11px] text-muted">{me.id}</dd>
                </div>
              </dl>
            ) : (
              <ErrorState title="账号信息加载失败" message={meResult.ok ? "" : meResult.error} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>外观与主题</CardTitle>
            <Badge tone="signal" dot>
              即时生效
            </Badge>
          </CardHeader>
          <CardContent>
            <ThemePreference />
            <p className="mt-3 text-caption text-muted">
              Paper 亮色 / Night Lab 暗色 / 跟随系统。高对比 Focus 主题由{" "}
              <code className="mono text-[11px]">prefers-contrast: more</code> 自动启用，
              并禁用装饰性动画。
            </p>
            <p className="mt-2 text-caption text-faint">
              令牌实现：--ink / --paper / --surface / --signal / --amber / --cinnabar /
              --iris / --sage；Tailwind 通过 rgb 变量支持透明度。
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4" id="dataset-bookmarks">
        <CardHeader>
          <div>
            <CardTitle>数据集收藏</CardTitle>
            <p className="mt-1 text-small text-muted">
              GET /datasets?bookmarked=true 的真实收藏列表；收藏按用户隔离。
            </p>
          </div>
          <Badge>{bookmarkedDatasets.length} 个</Badge>
        </CardHeader>
        <CardContent>
          {!bookmarksResult.ok ? (
            <ErrorState title="收藏列表加载失败" message={bookmarksResult.error} />
          ) : bookmarkedDatasets.length === 0 ? (
            <EmptyState
              icon="database"
              title="还没有收藏数据集"
              description="在数据集目录或详情页点击“收藏”，这里会显示同一账号的收藏结果。"
              action={
                <Link href="/datasets" className={buttonClass("secondary", "sm")}>
                  浏览数据集目录
                </Link>
              }
            />
          ) : (
            <ul className="space-y-2">
              {bookmarkedDatasets.map((dataset) => (
                <li
                  key={dataset.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-line bg-paper/40 px-3 py-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/datasets/${dataset.id}`}
                      className="text-small font-medium text-ink hover:underline"
                    >
                      {dataset.name}
                    </Link>
                    <p className="mt-0.5 text-caption text-faint">
                      {dataset.task ?? "任务未标注"} · 许可 {dataset.license ?? "未标注"} ·{" "}
                      {dataset.access_restriction ?? "访问限制未标注"}
                    </p>
                  </div>
                  <Badge tone="amber">自制索引</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {me?.is_admin ? (
      <Card className="mt-4 scroll-mt-24" id="readiness">
        <CardHeader>
          <div>
            <CardTitle>就绪矩阵</CardTitle>
            <p className="mt-1 text-small text-muted">
              GET /readyz 与 GET /capabilities 的真实状态；未配置项保持未配置。
            </p>
          </div>
          {ready ? <StatusBadge status={ready.status} /> : null}
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <ReadinessMatrix
            ready={ready}
            capabilities={capabilities}
            error={readyResult.ok ? undefined : readyResult.error}
          />
          {capabilities ? (
            <div className="rounded-sm border border-line bg-paper/50 px-3 py-3">
              <p className="text-caption font-medium text-ink">能力明细</p>
              <ul className="mt-2 space-y-1.5">
                {capabilities.items.map((item) => (
                  <li key={item.name} className="flex items-start justify-between gap-2 text-caption">
                    <span className="text-muted">
                      <span className="mono text-[11px] text-ink">{item.name}</span>
                      <span className="block text-faint">{item.detail}</span>
                    </span>
                    <StatusBadge status={item.status} />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-small text-muted">能力明细不可用。</p>
          )}
        </CardContent>
      </Card>
      ) : null}

      <Card className="mt-4">
        <CardHeader>
          <div>
            <CardTitle>API Token</CardTitle>
            <p className="mt-1 text-small text-muted">
              GET /auth/tokens 的真实列表；列表不返回明文，创建时才返回一次。
            </p>
          </div>
          <Badge>{tokens.length} 个</Badge>
        </CardHeader>
        <CardContent className={tokensResult.ok ? "p-0" : undefined}>
          {!tokensResult.ok ? (
            <ErrorState title="Token 列表加载失败" message={tokensResult.error} />
          ) : tokens.length === 0 ? (
            <EmptyState
              icon="shield"
              title="还没有 API Token"
              description="如需程序化访问，可调用 POST /auth/tokens 创建；前端暂未提供 Token 创建表单。"
              hint="Token 明文只在创建响应中出现一次"
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>名称</TH>
                  <TH>作用域</TH>
                  <TH>过期时间</TH>
                  <TH>ID</TH>
                </TR>
              </THead>
              <TBody>
                {tokens.map((token) => (
                  <TR key={token.id}>
                    <TD className="font-medium">{token.name}</TD>
                    <TD>
                      {token.scopes.length > 0 ? (
                        <span className="flex flex-wrap gap-1">
                          {token.scopes.map((scope) => (
                            <Badge key={scope}>{scope}</Badge>
                          ))}
                        </span>
                      ) : (
                        <span className="text-caption text-faint">默认</span>
                      )}
                    </TD>
                    <TD className="text-caption text-muted">
                      {token.expires_at ? formatDateTime(token.expires_at) : "永不过期"}
                    </TD>
                    <TD className="mono text-[11px] text-faint">{token.id}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <GapNotice
        className="mt-4"
        title="设置项端点尚未提供"
        description="用户偏好、通知、审计与管理员控制尚未在当前 OpenAPI 中暴露，因此设置页不渲染可编辑但无法保存的表单。"
        endpoints={[
          "GET /api/v1/users/me/settings",
          "PATCH /api/v1/users/me/settings",
          "GET /api/v1/notifications",
          "GET /api/v1/admin/audit-logs",
          "GET /api/v1/admin/users",
        ]}
        fields={[
          "UserOut 不包含 settings / preferences",
          "缺少通知已读状态与任务日志聚合字段",
        ]}
      />
    </div>
  );
}
