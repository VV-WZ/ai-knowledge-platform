import { LoadingState } from "@/components/ui/States";

export default function AppLoading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-6 md:py-8">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-subtle md:p-8">
        <div className="shimmer h-3 w-28 rounded-full" />
        <div className="shimmer mt-4 h-9 w-72 max-w-full rounded-md" />
        <div className="shimmer mt-4 h-3 w-[520px] max-w-full rounded-full" />
        <div className="shimmer mt-2 h-3 w-[420px] max-w-full rounded-full" />
        <div className="mt-6 flex gap-2">
          <div className="shimmer h-9 w-28 rounded-sm" />
          <div className="shimmer h-9 w-28 rounded-sm" />
        </div>
      </div>
      <div className="mt-6 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_336px]">
        <div className="min-w-0 space-y-5">
          <LoadingState rows={3} />
          <LoadingState rows={3} />
        </div>
        <div className="hidden min-w-0 space-y-5 xl:block">
          <LoadingState rows={3} />
        </div>
      </div>
    </div>
  );
}
