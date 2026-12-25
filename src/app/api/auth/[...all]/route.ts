// Better Auth behind an allowlist (src/lib/auth/route.ts): only the endpoints we use answer.
import { authRoute } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

const handle = (request: Request) => authRoute(request);

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
