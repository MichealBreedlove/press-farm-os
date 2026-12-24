export default function Loading() {
  return <main className="mx-auto max-w-4xl space-y-4 p-5" aria-busy>
    <h1 className="font-serif text-4xl">Daily briefing</h1>
    <p role="status">Checking orders, deliveries and field work…</p>
    {[1,2,3].map(i => <div key={i} className="h-24 rounded-xl bg-white motion-safe:animate-pulse" />)}
  </main>;
}
