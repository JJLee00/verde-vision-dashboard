export type Plant = {
  id: string; name: string; state: string; brief?: string; version?: number; image?: string;
};
type Board = { waiting: Plant[]; ready: Plant[]; active: Plant[]; paused: boolean };
export type Queue = {
  online: boolean; seen: string | null; version: string; board: Board | null;
  inbox: { id: string; action: string; name?: string; result: string | null }[];
};
export type Command = { id: string } & (
  { op: "draft"; name: string; brief: string } |
  { op: "first" | "remove" | "start"; target: string; version: string }
);

export async function readQueue(known = "", command?: Command): Promise<Queue> {
  const res = await fetch("/api/terra/queue?known=" + encodeURIComponent(known), {
    cache: "no-store", signal: AbortSignal.timeout(12000),
    ...(command ? { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command) } : {}),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
