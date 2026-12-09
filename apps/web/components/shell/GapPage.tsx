import type { ReactNode } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import type { GapSpec } from "@/lib/gaps";

export function GapPage({
  eyebrow,
  title,
  description,
  gap,
  expectations,
  actions,
}: {
  eyebrow?: ReactNode;
  title: string;
  description: string;
  gap: GapSpec;
  expectations?: string[];
  actions?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={actions}
      />

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <GapNotice
          title={gap.title}
          description={gap.description}
          endpoints={gap.endpoints}
          fields={gap.fields}
          note={gap.note}
        />
        <Card>
          <CardHeader>
            <CardTitle>设计意图</CardTitle>
          </CardHeader>
          <CardContent>
            {expectations && expectations.length > 0 ? (
              <ul className="space-y-2 text-small text-muted">
                {expectations.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-4 border-t border-line pt-3 text-caption text-faint">
              端点和字段补齐前，本页不使用假数据。
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
