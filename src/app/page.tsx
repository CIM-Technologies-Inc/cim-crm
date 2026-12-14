import { redirect } from "next/navigation";

// "/" opens Home. Once sign-in exists (Slice C), the proxy sends signed-out visitors to /login first.
export default function Page() {
  redirect("/home");
}
