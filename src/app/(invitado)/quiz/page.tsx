import { redirect } from "next/navigation";
import { Quiz } from "@/components/quiz";
import { cfg } from "@/lib/event";

export default function Page() {
  // Quiz sacado del programa (config: quiz.enabled = false) → al inicio.
  if (!cfg.quiz.enabled) redirect("/hub");
  return <Quiz />;
}
