import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";

/**
 * Honest landing page for modules that are reachable from navigation but have
 * no implementation in the contest build. Rendering this instead of calling
 * the endpoints keeps the user out of a 501 error screen, and no data is
 * invented to fill the page.
 */
export function ModuleUnavailable({
  title,
  description,
  endpoints,
  backHref = "/w",
  backLabel = "返回工作台",
}: {
  title: string;
  description: string;
  endpoints?: string[];
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 md:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="amber" dot>
          比赛版暂未开放
        </Badge>
        <span className="text-caption text-faint">本页不会请求会返回 501 的接口</span>
      </div>
      <h1 className="mt-4 text-h2 font-semibold text-ink">{title}</h1>
      <p className="mt-3 text-small leading-6 text-muted">{description}</p>

      <Card className="mt-6">
        <CardContent className="space-y-3 text-small text-muted">
          <p>
            该模块的数据模型已经存在，但当前部署没有对应的接口实现，因此页面不展示占位数据，也不模拟成功状态。
            后续版本接入接口后，这里会替换为真实页面。
          </p>
          {endpoints && endpoints.length > 0 ? (
            <ul className="space-y-1">
              {endpoints.map((endpoint) => (
                <li key={endpoint} className="mono break-words text-caption text-faint">
                  {endpoint}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Link href={backHref} className={`${buttonClass("secondary", "md")} mt-6`}>
        <Icon name="layout" size={16} />
        {backLabel}
      </Link>
    </div>
  );
}
