import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState } from "@/components/ui/States";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/Table";
import { FeasibilityChecker } from "@/components/workspace/FeasibilityChecker";
import type { SimulationCapability } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function SimLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const capabilities = await serverApi<SimulationCapability[]>(
    "/api/v1/simulation-engine-capabilities",
  );

  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              工作区镜头
            </span>
            <span className="text-line">/</span>
            <span>仿真</span>
          </>
        }
        title="仿真"
        description="先做真实可行性检查，再决定是否运行。沙箱不可用时后端返回 503，前端如实展示，不伪装成功。"
        actions={
          <Link
            href={`/w/${workspaceId}/overview`}
            className={buttonClass("secondary", "sm")}
          >
            <Icon name="layout" size={15} />
            返回总览
          </Link>
        }
      />

      {!capabilities.ok ? (
        <ErrorState
          className="mt-6"
          title="仿真引擎能力加载失败"
          message={capabilities.error}
        />
      ) : (
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,1fr)]">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>可行性检查与快速实验</CardTitle>
                <p className="mt-1 text-small text-muted">
                  真实调用 POST /workspaces/{`{id}`}/simulations/feasibility；创建运行会真实进入 jobs 队列或返回 503。
                </p>
              </div>
            </CardHeader>
            <CardContent>
              <FeasibilityChecker workspaceId={workspaceId} engines={capabilities.data} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>引擎能力</CardTitle>
                <p className="mt-1 text-small text-muted">
                  来自 GET /simulation-engine-capabilities。
                </p>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table className="text-small">
                <THead>
                  <TR>
                    <TH>引擎</TH>
                    <TH>可用</TH>
                    <TH>网络</TH>
                    <TH>文件系统</TH>
                  </TR>
                </THead>
                <TBody>
                  {capabilities.data.map((engine) => (
                    <TR key={engine.engine}>
                      <TD>
                        <div className="font-medium">{engine.display_name}</div>
                        <div className="mono text-[10px] text-faint">{engine.engine}</div>
                      </TD>
                      <TD>
                        <StatusBadge status={engine.available ? "ok" : "unavailable"} />
                      </TD>
                      <TD>
                        <Badge tone={engine.network_allowed ? "amber" : "sage"}>
                          {engine.network_allowed ? "允许" : "关闭"}
                        </Badge>
                      </TD>
                      <TD className="text-caption text-muted">{engine.filesystem_access}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      <GapNotice
        className="mt-6"
        title="仿真运行列表与实时事件尚未提供"
        description="当前只暴露可行性检查与创建运行。没有运行列表、指标/日志 SSE、取消与报告端点，因此不展示任何伪造的 loss / accuracy 曲线。"
        endpoints={[
          "GET /api/v1/workspaces/{workspace_id}/simulations",
          "GET /api/v1/simulations/{run_id}",
          "GET /api/v1/simulations/{run_id}/events (SSE)",
          "POST /api/v1/simulations/{run_id}/cancel",
          "GET /api/v1/simulations/{run_id}/report",
        ]}
        fields={[
          "SimulationRunOut 只有 id/title/engine/status/created_at，没有指标、日志与进度",
          "实时图表需要 run_metrics / run_logs 的 SSE 事件结构",
        ]}
      />
    </div>
  );
}
