import { redirect } from "next/navigation";
import { getOwner } from "@/lib/auth";
import { getTillSession } from "@/lib/session";

export default async function Home() {
  if (await getTillSession()) redirect("/pos");
  if (await getOwner()) redirect("/dashboard");
  redirect("/login");
}
