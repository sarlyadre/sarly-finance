export default function NoAccessPage() {
  return (
    <div className="app-tall flex items-center justify-center bg-canvas px-4 pb-[env(safe-area-inset-bottom)] text-center">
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
