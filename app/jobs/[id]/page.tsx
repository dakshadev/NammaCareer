export default function JobDetailPage({
  params,
}: {
  params: { id: string };
}) {
  return (
    <div className="px-10 py-12">
      <h1 className="font-display text-3xl text-ink">Job Detail</h1>
      <p className="mt-3 text-ink-muted">Job ID: {params.id}</p>
      <p className="mt-8 text-sm text-ink-muted">
        Overview, Apply Helper, and Chat tabs arrive in Phases 4–5. Use Review to approve or decline.
      </p>
    </div>
  );
}
