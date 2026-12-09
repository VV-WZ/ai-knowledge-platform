import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState } from "@/components/ui/States";
import type { Channel, ChannelScopes } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

const SCOPE_LABELS: Record<keyof ChannelScopes, string> = {
  qa_read: "读取问答",
  qa_write: "写入问答",
  notebook_read: "读取笔记",
  notebook_write: "写入笔记",
  research_trigger: "触发研究",
};

export default async function ChannelsPage() {
  const result = await serverApi<Channel[]>("/api/v1/channels");
  const channels = result.ok ? result.data : [];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              E 连接与管理
            </span>
            <span className="text-line">/</span>
            <span>官方开放平台</span>
          </>
        }
        title="渠道"
        description="把学习带到你已经在用的 IM，但不破坏权限。渠道消息沿用同一套用户身份、工作区权限与记忆隔离。"
        actions={
          <Link href="/settings#readiness" className={buttonClass("secondary", "md")}>
            <Icon name="activity" size={16} />
            渠道凭据设置
          </Link>
        }
      />

      {!result.ok ? (
        <ErrorState className="mt-6" title="渠道列表加载失败" message={result.error} />
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => (
            <Card key={channel.channel} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle>{channel.display_name}</CardTitle>
                    <p className="mono mt-0.5 text-[10px] text-faint">{channel.channel}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge status={channel.available ? "ok" : "unavailable"} />
                    <StatusBadge status={channel.configured ? "configured" : "not_configured"} />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col">
                <div className="flex items-center justify-between text-small">
                  <span className="text-muted">已绑定</span>
                  <span className="mono text-ink">{channel.binding_count}</span>
                </div>
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-caption font-medium text-ink">默认权限范围</p>
                  <ul className="mt-1.5 grid grid-cols-2 gap-1 text-caption">
                    {(Object.keys(SCOPE_LABELS) as (keyof ChannelScopes)[]).map((scope) => (
                      <li key={scope} className="flex items-center gap-1.5 text-muted">
                        <span
                          className={
                            channel.scopes_schema[scope]
                              ? "h-1.5 w-1.5 rounded-full bg-signal"
                              : "h-1.5 w-1.5 rounded-full bg-line-strong"
                          }
                        />
                        {SCOPE_LABELS[scope]}
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="mt-3 border-t border-line pt-3 text-caption text-faint">
                  {channel.configured
                    ? "渠道凭据已配置，可创建绑定。"
                    : "凭据未配置；绑定表单需要真实渠道凭据，本页不模拟绑定成功。"}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <GapNotice
        className="mt-6"
        title="渠道绑定表单尚未实现"
        description="后端已提供创建绑定端点，但前端需要渠道凭据与回调配置。为避免伪造连接状态，本页只展示真实渠道清单与默认权限范围。"
        endpoints={[
          "POST /api/v1/channels/{channel}/bindings",
          "PATCH /api/v1/channel-bindings/{binding_id}",
          "POST /api/v1/channel-bindings/{binding_id}/test",
          "GET /api/v1/channel-bindings/{binding_id}/logs",
        ]}
        note="个人微信不在支持范围；只支持官方开放平台。"
      />
    </div>
  );
}
