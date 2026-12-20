import { GuestShell } from "@/components/guest-shell";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <GuestShell>{children}</GuestShell>;
}
