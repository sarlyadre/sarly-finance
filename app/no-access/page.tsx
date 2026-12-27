export default function NoAccessPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-center">
      <div>
        <h1 className="text-xl font-bold tracking-tight">This account has no access</h1>
        <p className="mt-1 text-sm text-ink-muted">This dashboard is private to one household.</p>
        <form action="/auth/signout" method="post" className="mt-6">
          <button className="btn-dark">Sign out</button>
        </form>
      </div>
    </div>
  );
}
