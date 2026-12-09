import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/icons";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import type { GapSpec } from "@/lib/gaps";

export function LensPlaceholder({
  title,
  description,
  gap,
  expectations,
  children,
  workspaceId,
}: {
  title: string;
  description: string;
  gap: GapSpec;
  expectations?: string[];
  children?: ReactNode;
  workspaceId: string;
}) {
  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              工作区镜头
            </span>
            <span className="text-line">/</span>
            <span>{title}</span>
          </>
        }
        title={title}
        description={description}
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

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <GapNotice
          title={gap.title}
          description={gap.description}
          endpoints={gap.endpoints}
          fields={gap.fields}
          note={gap.note}
        />
        {expectations && expectations.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>接口接通后这里会显示</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-small text-muted">
                {expectations.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-line pt-3 text-caption text-faint">
                在端点与字段就绪前，本页不使用假数据占位。
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  );
}
