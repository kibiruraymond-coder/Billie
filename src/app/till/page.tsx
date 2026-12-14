import { redirect } from "next/navigation";

// Short address for cashiers: billie…/till opens the till.
export default function TillShortcut() {
  redirect("/pos");
}
