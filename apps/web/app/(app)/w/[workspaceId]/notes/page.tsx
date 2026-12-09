import { NotebookWorkbench } from "@/components/notebook/NotebookWorkbench";
import { ErrorState } from "@/components/ui/States";
import type { Notebook, NotebookDetail } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function NotesLensPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ notebook?: string }>;
}) {
  const { workspaceId } = await params;
  const { notebook: notebookParam } = await searchParams;
  const notebooksResponse = await serverApi<Notebook[]>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/notebooks`,
  );

  if (!notebooksResponse.ok) {
    return <ErrorState title="笔记本加载失败" message={notebooksResponse.error} />;
  }

  const notebooks = notebooksResponse.data;
  const selected =
    (notebookParam && notebooks.find((item) => item.id === notebookParam)) ||
    notebooks[0] ||
    null;

  let detail: NotebookDetail | null = null;
  if (selected) {
    const detailResponse = await serverApi<NotebookDetail>(
      `/api/v1/notebooks/${encodeURIComponent(selected.id)}`,
    );
    if (detailResponse.ok) detail = detailResponse.data;
  }

  return (
    <NotebookWorkbench
      workspaceId={workspaceId}
      initialNotebooks={notebooks}
      initialNotebookId={selected?.id ?? null}
      initialDetail={detail}
    />
  );
}
