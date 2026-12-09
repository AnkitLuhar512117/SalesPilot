import { Beam } from "@/components/beam";

export default function Loading() {
  return (
    <div role="status" className="space-y-5" aria-label="Loading">
      <div className="flex items-center gap-3"><span><Beam size={52} /></span><div className="skeleton h-8 w-56 rounded-full" /></div>
      <div className="card skeleton h-40 !bg-surface" />
      <div className="card skeleton h-64 !bg-surface" />
    </div>
  );
}
