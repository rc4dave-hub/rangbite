import { createFileRoute } from "@tanstack/react-router";
import { handleBeacons } from "@/lib/multiplayer/beacons.server";

const handle = ({ request }: { request: Request }) => handleBeacons(request);

export const Route = createFileRoute("/api/beacons")({
  server: { handlers: { GET: handle, POST: handle } },
});
