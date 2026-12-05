import { createFileRoute } from "@tanstack/react-router";
import { MidadApp } from "@/components/midad-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <MidadApp />;
}
