import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";

export function GapNotice({
  title,
  description,
  endpoints,
  fields,
  note,
  className,
  compact = false,
}: {
  title: string;
  description: string;
  endpoints: string[];
  fields?: string[];
  note?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-warning/25 bg-warning/5",
        compact ? "px-4 py-3" : "px-5 py-5",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-warning">
          <Icon name="alert" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          <p className="mt-1 text-pretty text-small leading-5 text-muted">
            {description}
          </p>
          {endpoints.length > 0 ? (
            <div className="mt-3">
              <p className="text-caption font-medium text-ink">需要的后端端点</p>
              <ul className="mt-1.5 space-y-1">
                {endpoints.map((endpoint) => (
                  <li key={endpoint}>
                    <code className="mono inline-block rounded-xs border border-line bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                      {endpoint}
                    </code>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {fields && fields.length > 0 ? (
            <div className="mt-3">
              <p className="text-caption font-medium text-ink">缺失字段</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-caption text-muted">
                {fields.map((field) => (
                  <li key={field}>{field}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {note ? <p className="mt-3 text-caption text-faint">{note}</p> : null}
        </div>
      </div>
    </div>
  );
}
