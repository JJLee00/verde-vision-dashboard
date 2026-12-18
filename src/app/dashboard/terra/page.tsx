import { notFound } from "next/navigation";
import { canUseTerra } from "@/lib/terra-admin";
import { Studio } from "./studio";

export const metadata = { title: "Terra · Verde Vision", robots: { index: false } };

export default async function TerraPage() {
  if (!(await canUseTerra())) notFound();
  return <Studio />;
}
