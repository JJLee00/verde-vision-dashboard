import { notFound } from "next/navigation";
import { canUseTerra } from "@/lib/terra-admin";
import { Greenhouse } from "./greenhouse";

export const metadata = { title: "Greenhouse · Terra", robots: { index: false } };

export default async function QueuePage() {
  if (!(await canUseTerra())) notFound();
  return <Greenhouse />;
}
