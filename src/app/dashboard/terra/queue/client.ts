export type Plant = {
  editable?: boolean; photos?: string[]; id: string; name: string; state: string; brief?: string; version?: number; image?: string;
};
type Board = { waiting: Plant[]; ready: Plant[]; active: Plant[]; paused: boolean };
export type Queue = {
  online: boolean; seen: string | null; version: string; board: Board | null;
  inbox: { id: string; action: string; count?: number; name?: string; result: string | null }[];
};
export type Command = { id: string } & (
  { op: "draft" | "edit"; name: string; brief: string; front: boolean; photos: (number | string)[]; target?: string; version?: string } |
  { op: "first" | "remove" | "start"; target: string; version: string }
);

export async function readQueue(known = "", command?: Command): Promise<Queue> {
  const res = await fetch("/api/terra/queue?known=" + encodeURIComponent(known), {
    cache: "no-store", signal: AbortSignal.timeout(35000),
    ...(command ? { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command) } : {}),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
