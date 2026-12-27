"use client";

export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card mx-auto mt-16 max-w-sm p-6 text-center">
      <h1 className="text-lg font-bold tracking-tight">Your figures could not be loaded</h1>
      <p className="mt-1 text-sm text-ink-muted">Nothing is lost. Please try again in a minute.</p>
      <button onClick={reset} className="btn-dark mt-5">Try again</button>
    </div>
  );
}
